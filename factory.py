"""本地单队列。单件任务占用一条流水线，界面和脚本工位并行。"""
import json
from pathlib import Path
import re
import secrets
import threading
import time
import traceback

import acceptance
from production import KITS, produce, revision_notes


def now():
    return int(time.time()*1000)


def stamp(path):
    try:
        st = path.stat()
        return (st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
    except OSError:
        return None


class Factory:
    def __init__(self, data: Path, *, allow_ai=False):
        self.allow_ai = allow_ai
        self.root = data
        data.mkdir(exist_ok=True, mode=0o700, parents=True)
        self.file = data/'board.json'
        self.cv = threading.Condition()
        self.stop = threading.Event()
        self.cancel = threading.Event()
        self.board = json.loads(self.file.read_text()) if self.file.exists() else {'paused':False,'jobs':[]}
        self.check_queue = {}
        self.watched = {}
        changed = False
        for job in self.board['jobs']:
            if job['state']=='queued' and job.get('kind')=='ai' and not self.allow_ai:
                self.finish(job,'failed','未启用自定义工单，启用后可手动重试')
                changed = True
            if job['state'] in ('running','stopping'):
                self.finish(job, 'failed', '服务中断，请手动重试')
                changed = True
        for job in self.board.get('examples', []) + self.board['jobs']:
            if job['state'] in ('review','done'):
                changed |= self.schedule_check(job, recover=True)
        if changed:
            self.persist()
        self.worker = threading.Thread(target=self.loop, daemon=True)
        self.checker = threading.Thread(target=self.check_loop, daemon=True)

    def suite(self, job):
        if job.get('kind') in KITS and job['kind'] in acceptance.STEPS:
            return job['kind']
        # 只沿真实的追加需求关系继承画板检测，名称相同的自由工单不参与。
        seen = set()
        while job.get('base') and job['id'] not in seen:
            seen.add(job['id'])
            try:
                job = self.lookup(job['base'], include_examples=True)
            except ValueError:
                return None
        if job['id'] == acceptance.PIXEL_EXAMPLE:
            return 'pixel'

    def schedule_check(self, job, *, recover=False, force=False):
        suite = self.suite(job)
        if not suite:
            return False
        jid = job['id']
        old = job.get('check', {})
        path = self.root/jid/'index.html'
        self.watched[jid] = (job, stamp(path), stamp(acceptance.SCRIPT))
        try:
            key = dict(id=jid, suite=suite, hash=acceptance.digest(path.read_bytes()),
                       version=acceptance.digest(acceptance.SCRIPT.read_bytes()))
        except OSError:
            self.check_queue.pop(jid, None)
            job['check'] = dict(id=jid, suite=suite, at=now(), **acceptance.error('作品或检测脚本不可读，请恢复文件后复测'))
            return True
        if not force and all(old.get(k)==v for k,v in key.items()):
            if old.get('status') in ('passed','failed','error') or (
                not recover and old.get('status') in ('queued','running')
            ):
                return False
        job['check'] = dict(**key, status='queued', at=now())
        self.check_queue[jid] = job
        return True

    def refresh_checks(self):
        # stat 只用于发现变化。替换文件、保留原修改时间及只更新检测脚本也要重新比较摘要。
        script = stamp(acceptance.SCRIPT)
        changed = False
        for jid,(job,source,version) in self.watched.items():
            if version != script or source != stamp(self.root/jid/'index.html'):
                changed |= self.schedule_check(job)
        if changed:
            self.persist()
            self.cv.notify_all()

    def check_loop(self):
        # 单独串行测作品，不阻塞生产线程，也不将检测事件写入工位回放。
        while True:
            with self.cv:
                if not self.cv.wait_for(lambda: self.stop.is_set() or self.check_queue, timeout=5):
                    self.refresh_checks()
                    continue
                if self.stop.is_set():
                    return
                jid = next(iter(self.check_queue))
                job = self.check_queue.pop(jid)
                check = job['check']
                check.update(status='running', at=now())
                self.persist()
            try:
                html = (self.root/jid/'index.html').read_bytes()
                result = acceptance.run(check, html, self.stop)
            except Exception:
                traceback.print_exc()
                result = acceptance.error('本机自测异常，请检查服务日志后复测')
            with self.cv:
                if self.stop.is_set():
                    return  # 保留 running，重启后仅恢复离线检测
                if job['check'] is not check:
                    continue
                if not self.schedule_check(job):
                    check.update(**result, at=now())
                self.persist()

    def persist(self):
        tmp = self.file.with_suffix('.tmp')
        tmp.write_text(json.dumps(self.board, ensure_ascii=False))
        tmp.replace(self.file)

    def snapshot(self):
        with self.cv:
            self.refresh_checks()
            return json.dumps(self.board, ensure_ascii=False).encode()

    def lookup(self, jid, *, include_examples=False):
        for job in self.board['jobs']:
            if jid == job['id']:
                return job
        if include_examples:
            for job in self.board.get('examples', []):
                if jid == job['id']:
                    return job
        raise ValueError('找不到任务')

    def artifact(self, jid):
        with self.cv:
            if self.lookup(jid, include_examples=True)['state'] not in ('review','done'):
                raise ValueError('作品尚未就绪')
            try:
                return (self.root/str(jid)/'index.html').read_bytes().decode()
            except (OSError,UnicodeError):
                raise ValueError('无法读取作品') from None

    def add(self, request):
        title, brief, kind, color, base = [request.get(k,'') for k in ('title','brief','kind','color','base')]
        if not all(isinstance(x,str) for x in [title,brief,kind,color,base]):
            raise ValueError('字段格式有误')
        title = title.strip()
        brief = brief.strip()
        if not 1 <= len(title) <= 48:
            raise ValueError('任务名称需为 1 至 48 字')
        if kind in KITS:
            if base or not re.fullmatch('#[0-9a-fA-F]{6}',color):
                raise ValueError('请选择主题色')
            brief = KITS[kind][2]
        elif kind=='ai' and not self.allow_ai:
            raise ValueError('请使用 --enable-ai 启用自定义工单')
        elif kind != 'ai' or not 1 <= len(brief) <= 1500:
            raise ValueError('请填写 1 至 1500 字的开发需求')
        if base:
            self.artifact(base)
        jid = secrets.token_hex(7)
        job = dict(id=jid, number=1+len(self.board['jobs']),title=title,brief=brief,
                   kind=kind,color=color,base=base,created=now(),state='queued',events=[])
        self.board['jobs'].append(job)
        return job

    def finish(self,job,state,message):
        job.update(state=state,ended=now(),message=message)
        job['events'].append(dict(at=now(),role=-1,type=state,text=message))

    def command(self, request):
        with self.cv:
            action = request.get('action')
            jid = request.get('id','')
            if action in ('create','retry') and sum(j['state']=='queued' for j in self.board['jobs']) >= 12:
                raise ValueError('队列已满，请等当前任务完成')
            if action in ('pause','resume'):
                self.board['paused'] = action == 'pause'
            elif action == 'create':
                jid = self.add(request)['id']
            elif action == 'recheck':
                job = self.lookup(jid, include_examples=True)
                if job['state'] not in ('review','done') or job.get('check',{}).get('status') not in ('error','failed'):
                    raise ValueError('仅检测未完成或发现问题的作品可以复测')
                if not self.schedule_check(job, force=True):
                    raise ValueError('该作品暂不支持自测')
            else:
                job = self.lookup(jid)
                state = job['state']
                if action == 'cancel' and state in ('queued','running'):
                    if state == 'running':
                        self.cancel.set()
                        job['state']='stopping'
                    else:
                        self.finish(job, 'cancelled', '任务已取消')
                elif action == 'approve' and state == 'review':
                    if 'check' in job or 'hash' in request:
                        expected = request.get('hash')
                        current = acceptance.digest(self.artifact(jid).encode())
                        if current != expected or current != job.get('check',{}).get('hash',current):
                            raise ValueError('作品版本已变化，请重新打开预览后再验收')
                        job['approvedHash'] = current
                    job.update(state='done', approved=now(), message='人工验收通过，已归档')
                    job['events'].append(dict(at=now(),role=-1,type='done',text='人工验收通过，已归档'))
                elif action == 'retry' and state in ('failed','cancelled'):
                    if job.get('kind')=='ai' and not self.allow_ai:
                        raise ValueError('请使用 --enable-ai 启用自定义工单')
                    job.update(state='queued',created=now(),events=[],message='')
                    job.pop('ended',None)
                    job.pop('started',None)
                else:
                    raise ValueError('任务状态已变化，请刷新后重试')
            self.persist()
            self.cv.notify_all()
            return jid

    def pending(self):
        if not self.board['paused']:
            return min((j for j in self.board['jobs'] if j['state']=='queued'),key=lambda j:j['created'],default=None)

    def loop(self):
        self.checker.start()
        while True:
            with self.cv:
                self.cv.wait_for(lambda: self.stop.is_set() or self.pending())
                if self.stop.is_set():
                    return
                job = self.pending()
                self.cancel.clear()
                job.update(state='running',started=now())
                self.persist()

            def event(role,phase,text,detail=''):
                with self.cv:
                    if self.cancel.is_set():
                        raise RuntimeError('任务取消')
                    job['events'].append(dict(at=now(),role=role,type=phase,text=text,detail=detail[:3000]))
                    self.persist()

            state = 'failed'
            try:
                previous = ''
                work = job
                if job['base']:
                    with self.cv:
                        previous = self.artifact(job['base'])
                        parent = self.lookup(job['base'], include_examples=True)
                        self.refresh_checks()
                        check = parent.get('check')
                        if check and check.get('hash') != acceptance.digest(previous.encode()):
                            check = None
                        work = dict(job, notes=revision_notes(self.suite(job),check))
                content = produce(work,previous,event,self.cancel)
                with self.cv:
                    if self.cancel.is_set():
                        raise RuntimeError('任务取消')
                    folder = self.root/job['id']
                    folder.mkdir(exist_ok=True)
                    (folder/'index.html').write_text(content)
                    self.finish(job,'review','已生成作品，等待人工验收')
                    self.schedule_check(job)
                    self.persist()
                    self.cv.notify_all()
                continue
            except (RuntimeError,ValueError) as exc:
                message = str(exc)[:180]
            except Exception:
                traceback.print_exc()
                message = '本地执行异常，请检查服务日志'
            with self.cv:
                if self.cancel.is_set():
                    state,message = 'cancelled','任务已取消'
                self.finish(job,state,message)
                self.persist()

    def close(self):
        with self.cv:
            self.stop.set()
            self.cancel.set()
            self.cv.notify_all()
        self.worker.join(timeout=10)
        self.checker.join(timeout=5)
