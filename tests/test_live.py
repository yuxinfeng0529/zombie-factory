"""仅用临时 SQLite 数据验证会话看板，禁止依赖本机的 Codex 历史。"""
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import live


NOW = 1_800_000_000
PRIVATE = "不应显示的首条消息及自动生成标题"


class LiveTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name) / ".codex"
        self.workspace = Path(temp.name) / "工作区"
        self.home.mkdir()
        self.workspace.mkdir()
        self.db = sqlite3.connect(self.home / "state_5.sqlite", isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE threads (
                id TEXT PRIMARY KEY, thread_source TEXT, archived INTEGER, name TEXT,
                agent_nickname TEXT, agent_path TEXT, cwd TEXT, updated_at INTEGER,
                title TEXT, first_user_message TEXT
            );
            CREATE TABLE thread_spawn_edges (parent_thread_id TEXT, child_thread_id TEXT);
        """)
        self.history = sqlite3.connect(self.home / "thread_history_1.sqlite", isolation_level=None)
        self.addCleanup(self.history.close)
        self.history.execute("""
            CREATE TABLE thread_turns (
                thread_id TEXT, rollout_ordinal INTEGER, status TEXT,
                started_at INTEGER, completed_at INTEGER
            )
        """)

    def thread(self, tid, name, *, cwd=None, archived=0, updated=NOW, parent=None, nick=None):
        path = cwd or self.workspace
        path.mkdir(parents=True, exist_ok=True)
        self.db.execute("INSERT INTO threads VALUES (?,?,?,?,?,?,?,?,?,?)", (
            tid, "subagent" if parent else "user", archived, name, nick,
            "/root/workshop" if parent else None, str(path), updated, PRIVATE, PRIVATE,
        ))
        if parent:
            self.db.execute("INSERT INTO thread_spawn_edges VALUES (?,?)", (parent, tid))

    def turn(self, tid, ordinal, status, start=NOW - 60):
        self.history.execute("INSERT INTO thread_turns VALUES (?,?,?,?,?)", (
            tid, ordinal, status, start, None if status == "inProgress" else start + 1,
        ))

    def read(self):
        rows = live.snapshot(self.home, self.workspace, NOW)
        self.assertNotIn(PRIVATE, json.dumps(rows, ensure_ascii=False))
        return rows

    def test_workspace_boundary_and_archives(self):
        self.thread("a", "根目录")
        self.thread("b", "子目录", cwd=self.workspace / "项目" / "前端")
        self.thread("c", "同名前缀", cwd=self.workspace.with_name("工作区备份"))
        self.thread("d", "外部", cwd=self.workspace.parent)
        self.thread("e", "已归档", archived=1)
        self.thread("f", "已归档代理", parent="a", nick="旧昵称", archived=1)
        self.thread("g", "工作区外代理", parent="a", cwd=self.workspace.parent)
        self.thread("h", "归档父会话的代理", parent="e")
        rows = self.read()
        self.assertCountEqual([row["name"] for row in rows], ["根目录", "子目录"])
        self.assertTrue(all(row["agents"] == [] for row in rows))

    def test_agent_nickname_path_and_live_rename(self):
        self.thread("a", "第一版")
        self.thread("b", "代理会话内部名", parent="a", nick="工匠")
        self.turn("a", 0, "inProgress")
        self.turn("b", 0, "inProgress")
        root, = self.read()
        self.assertEqual((root["name"], root["state"]), ("第一版", "running"))
        self.assertTrue(root["active"])
        agent, = root["agents"]
        self.assertEqual((agent["name"], agent["path"], agent["state"]),
                         ("工匠", "workshop", "running"))
        self.db.execute("UPDATE threads SET name='第二版' WHERE id='a'")
        self.db.execute("UPDATE threads SET agent_nickname='复核员' WHERE id='b'")
        self.history.execute("UPDATE thread_turns SET status='completed', completed_at=?", (NOW,))
        root, = self.read()
        agent, = root["agents"]
        self.assertEqual((root["name"], root["state"]), ("第二版", "completed"))
        self.assertEqual((agent["name"], agent["state"]), ("复核员", "completed"))
        self.assertFalse(root["active"])

    def test_latest_turn_by_ordinal_and_inactivity(self):
        for tid in ("已完成", "中断", "无轮次", "最近有活动"):
            self.thread(tid, tid)
        self.thread("过期", "过期", updated=NOW - 1801)
        self.turn("已完成", 5, "completed")
        self.turn("已完成", 2, "inProgress", NOW - 90)
        self.turn("中断", 0, "inProgress")
        self.turn("中断", 1, "interrupted")
        self.turn("过期", 0, "inProgress", NOW - 3600)
        self.turn("最近有活动", 0, "inProgress", NOW - 3600)
        rows = self.read()
        self.assertEqual({row["name"]: row["state"] for row in rows}, {
            "已完成": "completed", "中断": "interrupted", "无轮次": "idle",
            "最近有活动": "running", "过期": "unknown",
        })
        self.assertEqual([row["name"] for row in rows if row["active"]], ["最近有活动"])

    def test_unnamed_session_does_not_expose_message(self):
        self.thread("a", None)
        self.thread("b", None, parent="a")
        self.turn("a", 0, "inProgress")
        self.turn("b", 0, "inProgress")
        root, = self.read()
        self.assertTrue(root["name"])
        self.assertTrue(root["agents"][0]["name"])

    def test_recent_turns_are_scoped_and_stale_turns_not_running(self):
        self.thread("a", "主线程")
        self.thread("b", "辅助", parent="a")
        self.turn("a", 0, "completed", NOW - 31 * 86400)
        self.turn("a", 1, "inProgress", NOW - 120)
        self.turn("a", 2, "completed", NOW - 50)
        self.turn("a", 3, "inProgress", NOW - 20)
        self.turn("b", 0, "interrupted", NOW - 19)
        root, = self.read()
        self.assertEqual(root["turns"], [(NOW-20,0,"running"), (NOW-50,NOW-49,"completed"),
                                          (NOW-120,0,"unknown")])
        self.assertEqual(root["agents"][0]["turns"], [(NOW-19,NOW-18,"interrupted")])

    def test_herdr_tab_rename_and_ambiguous_names(self):
        self.thread("a", "旧名 | 测试")
        self.thread("b", "旧名 | 测试", cwd=self.workspace / "另一个目录")
        self.thread("c", "旧名 | 测试", parent="a", nick="子代理")
        tabs = [{"tab_id":"2", "label":"其他标签"}, {"tab_id":"1", "label":"测试组"}]
        agent = {"agent":"codex", "tab_id":"1", "cwd":str(self.workspace),
                 "terminal_title_stripped":"旧名 | 测试 | 工作区"}
        agents = [agent, dict(agent, agent="shell", tab_id="2")]

        def read():
            data = {"result":{"snapshot":{"tabs":tabs, "agents":agents}}}
            with patch("live.subprocess.check_output", return_value=json.dumps(data).encode()):
                labels = live._herdr_labels()
            return {r["key"]:r for r in live.snapshot(self.home, self.workspace, NOW, labels)}

        rows = read()
        self.assertEqual(rows["a"]["name"], "测试组")
        self.assertTrue(rows["a"]["opened"])
        self.assertFalse(rows["b"]["opened"])
        self.assertEqual(rows["a"]["agents"][0]["name"], "子代理")
        self.assertEqual(rows["b"]["name"], "旧名 | 测试")
        agents[0] = dict(agent, agent_status="blocked",
                         terminal_title_stripped="[ ! ] Action Required | 旧名 | 测试 | 工作区")
        self.assertTrue(read()["a"]["opened"])
        agents[0] = agent
        tabs.pop()
        self.assertFalse(read()["a"]["opened"])
        tabs.append({"tab_id":"1","label":""})
        self.assertTrue(read()["a"]["opened"])
        tabs[1]["label"] = "新名字"
        self.assertEqual(read()["a"]["name"], "新名字")
        agents.append(dict(agent, tab_id="2"))
        self.assertEqual(read()["a"]["name"], "旧名 | 测试")
        self.assertFalse(read()["a"]["opened"])
        agents.pop()
        self.thread("d", "旧名 | 测试")
        self.assertEqual(read()["a"]["name"], "旧名 | 测试")
        self.assertFalse(read()["a"]["opened"])

    def test_herdr_unavailable(self):
        with patch("live.subprocess.check_output", side_effect=FileNotFoundError()):
            self.assertIsNone(live._herdr_labels())
        with patch("live.subprocess.check_output", return_value=b"{}"):
            self.assertIsNone(live._herdr_labels())

    def test_live_api_excludes_closed_even_on_older_clients(self):
        for tid in ('a','b'):
            self.thread(tid,tid)
            self.turn(tid,0,'completed')
        for tid,parent in [('old','a'),('new','a'),('other','b')]:
            self.thread(tid,tid,parent=parent)
        self.turn('old',0,'completed',NOW-200)
        self.turn('new',0,'inProgress',NOW-90)
        self.turn('other',0,'inProgress')
        with patch('live.Path.home',return_value=self.home.parent), patch('live.time.time',return_value=NOW), \
             patch('live._herdr_labels') as labels:
            labels.return_value = {(str(self.workspace),'a'):'保留'}
            root, = live.sessions(self.workspace)
            self.assertEqual(root['name'],'保留')
            self.assertTrue(root['active'])
            self.assertEqual([a['name'] for a in root['agents']],['new'])
            self.assertEqual([a['name'] for a in root['pastAgents']],['old'])
            labels.return_value = {}
            self.assertEqual(live.sessions(self.workspace),[])
            labels.return_value = None
            self.assertIsNone(live.sessions(self.workspace))
        self.assertEqual(len(self.read()),2)

    def test_running_descendant_keeps_root_active_until_finished(self):
        self.thread("a", "主任务")
        self.thread("b", "子任务", parent="a")
        self.thread("c", "复查", parent="b")
        self.turn("a", 0, "completed")
        self.turn("b", 0, "completed")
        self.turn("c", 0, "inProgress")
        root, = self.read()
        self.assertTrue(root["active"])
        self.assertCountEqual([a["name"] for a in root["agents"]], ["子任务", "复查"])
        self.turn("c", 1, "interrupted")
        root, = self.read()
        self.assertFalse(root["active"])
