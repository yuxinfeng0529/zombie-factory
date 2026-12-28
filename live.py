"""从本机 Codex 索引读取运行状态，优先显示 Herdr 的会话标签。"""
from collections import Counter
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import shutil
import subprocess
import time


def _readonly(path):
    con = sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=.25)
    con.row_factory = sqlite3.Row
    con.execute('PRAGMA query_only=ON')
    return closing(con)


def _state(turn, updated, now):
    if not turn:
        return 'idle'
    status = turn['status']
    if status == 'inProgress':
        # 进程异常退出时可能留下无结束时间的旧轮次，不把它永久显示为运行中。
        seen = max(updated, turn['started_at'] or 0)
        if turn['completed_at'] is None and now - seen < 1800:
            return 'running'
        return 'unknown'
    return status if status in ('completed', 'interrupted', 'failed') else 'unknown'


HERDR = shutil.which('herdr') or 'herdr'


def _herdr_panes():
    # 看板和群聊共用同一份标签匹配规则。只取当前已打开的 Codex。
    try:
        raw = subprocess.check_output(
            [HERDR, 'api', 'snapshot'],
            stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=.6,
        )
        data = json.loads(raw)['result']['snapshot']
        tabs = {t['tab_id']:t['label'].strip() for t in data['tabs']}
        labels = {}
        for agent in data['agents']:
            if agent.get('agent') != 'codex':
                continue
            cwd = agent.get('cwd')
            title = agent.get('terminal_title_stripped')
            label = tabs.get(agent.get('tab_id'))
            if not (cwd and title) or label is None:
                continue
            if agent.get('agent_status') == 'blocked':
                title = title.removeprefix('[ ! ] Action Required | ')
            # 本机终端标题是「Codex 名称 | 工作目录名」，会话名本身也可能含有竖线。
            key = cwd, title.removesuffix(' | ' + Path(cwd).name)
            labels[key] = dict(agent,label=label) if key not in labels else None
        return labels
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError):
        return None


def _herdr_labels():
    panes = _herdr_panes()
    if panes is not None:
        return {key:agent['label'] if agent else None for key,agent in panes.items()}


def managers(workspace):
    panes = _herdr_panes()
    if panes is None:
        raise OSError('Herdr unavailable')
    result = {}
    with _readonly(Path.home()/'.codex/state_5.sqlite') as db:
        rows = db.execute("""
            SELECT cwd, name, min(id) AS id FROM threads
            WHERE archived=0 AND thread_source='user' AND (cwd=? OR instr(cwd,?)=1)
            GROUP BY cwd,name HAVING count(*)=1
        """, (str(workspace),str(workspace)+'/'))
        for row in rows:
            pane = panes.get((row['cwd'],row['name']))
            if not pane or not pane.get('pane_id') or not pane.get('terminal_id'):
                continue
            status = pane.get('agent_status')
            state = {'idle':'idle','done':'idle','working':'busy','blocked':'blocked'}.get(status,'unknown')
            key = row['id'][-12:]
            result[key] = dict(key=key,name=pane['label'] or row['name'],state=state,
                               thread=row['id'],pane=pane['pane_id'],terminal=pane['terminal_id'])
    return result


def snapshot(home: Path, workspace: Path, now: int, labels=None, *, opened_only=False):
    # Codex 的 name 可与终端标题对照。title 可能是用户首条输入，避免读取。
    with _readonly(home/'state_5.sqlite') as state, _readonly(home/'thread_history_1.sqlite') as history:
        state.execute('BEGIN')
        history.execute('BEGIN')
        rows = state.execute("""
            SELECT t.id, t.name, t.cwd, t.thread_source, t.agent_nickname, t.agent_path, t.updated_at,
                   e.parent_thread_id AS parent
              FROM threads t LEFT JOIN thread_spawn_edges e ON e.child_thread_id = t.id
             WHERE t.archived = 0 AND t.thread_source IN ('user','subagent')
               AND (t.cwd = ? OR instr(t.cwd, ?) = 1)
        """, (str(workspace), str(workspace)+'/')).fetchall()
        roots = {}
        children = []
        names = Counter((r['cwd'],r['name']) for r in rows if r['thread_source']=='user')
        parents = {r['id']:r['parent'] for r in rows if r['parent']}
        opened = {r['id'] for r in rows if r['thread_source']=='user' and labels
                  and names[r['cwd'],r['name']]==1 and labels.get((r['cwd'],r['name'])) is not None}
        for r in rows:
            root = r['id']
            seen = set()
            while root in parents and root not in seen:
                seen.add(root)
                root = parents[root]
            if opened_only and root not in opened:
                continue
            turns = history.execute("""
                SELECT status, started_at, completed_at
                  FROM thread_turns WHERE thread_id=? ORDER BY rollout_ordinal DESC
            """, (r['id'],)).fetchall()
            turn = turns[0] if turns else None
            node = {
                'key':r['id'][-12:],
                'state':_state(turn, r['updated_at'], now),
                'start':(turn['started_at'] or 0) if turn else 0,
                'end':(turn['completed_at'] or 0) if turn else 0,
                # 只发时间和结果。旧轮次缺少结束记录时，不能沿用新轮次的活跃时间。
                'turns': [
                    (t['started_at'], t['completed_at'] or 0,
                     _state(t, r['updated_at'], now) if i == 0 or t['status'] != 'inProgress' else 'unknown')
                    for i,t in enumerate(turns)
                    if t['started_at'] and t['started_at'] >= now - 30 * 86400
                ],
            }
            if r['thread_source'] == 'user':
                key = r['cwd'],r['name']
                label = labels[key] if r['id'] in opened else None
                roots[r['id']] = dict(node, name=label or r['name'] or '未命名会话', agents=[],
                                      opened=None if labels is None else label is not None)
            else:
                path = (r['agent_path'] or '').rstrip('/').split('/')[-1]
                node.update(name=r['agent_nickname'] or r['name'] or path or '子代理', path=path)
                children.append((root,node))

    for parent, agent in children:
        if parent in roots:
            root = roots[parent]
            # 旧工位只供这条会话的历史图表使用，不再累积到实时列表里。
            if opened_only and agent['state']!='running' and max(agent['start'],agent['end']) < root['start']:
                if agent['turns']:
                    root.setdefault('pastAgents',[]).append(agent)
            else:
                root['agents'].append(agent)

    def order(row):
        return (row['state'] == 'running',row['end'] or row['start'])
    for root in roots.values():
        root['agents'].sort(key=order, reverse=True)
        root['active'] = root['state']=='running' or any(c['state']=='running' for c in root['agents'])
    return sorted(roots.values(), key=lambda r:(r['active'],r['end'] or r['start']), reverse=True)


def sessions(workspace):
    try:
        labels = _herdr_labels()
        if labels is None:
            return None
        return snapshot(Path.home()/'.codex',workspace,int(time.time()),labels,opened_only=True)
    except (OSError,sqlite3.Error):
        # 版本不匹配、锁超时都不等于无会话。
        return None
