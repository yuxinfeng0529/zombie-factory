"""临时工单和可控的检测回执。真实浏览器见 check-artifacts.py。"""
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import acceptance
from factory import Factory


class AcceptanceTest(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root = Path(d.name)
        self.jid = acceptance.PIXEL_EXAMPLE
        self.file = self.root/self.jid/'index.html'
        self.file.parent.mkdir()
        self.file.write_bytes(b'original')
        sample = dict(id=self.jid, title='已更名', kind='ai', state='review', events=[])
        self.board = self.root/'board.json'
        self.board.write_text(json.dumps(dict(jobs=[], examples=[sample], paused=False)))
        self.produce = self.enterContext(patch('factory.produce',return_value='new'))
        self.run = self.enterContext(patch('acceptance.run',return_value=dict(status='passed',items=[])))
        self.addCleanup(lambda: self.f.close() if hasattr(self,'f') else None)

    def start(self):
        self.f = Factory(self.root, allow_ai=True)
        self.f.worker.start()

    def wait(self, jid, status):
        limit = time.monotonic()+3
        while time.monotonic()<limit:
            board = json.loads(self.f.snapshot())
            job = next(j for j in board['jobs']+board['examples'] if j['id']==jid)
            if job.get('check',{}).get('status')==status:
                return job
            time.sleep(.01)
        self.fail(str(job))

    def test_lineage_and_restart(self):
        self.start()
        self.wait(self.jid,'passed')
        def add(base):
            return self.f.command(dict(action='create',kind='ai',base=base,title='像素画板',brief='改版'))
        other = add('')
        child = add(self.jid)
        first = self.wait(child,'passed')
        second = self.wait(add(child),'passed')
        self.assertEqual(first['state'],'review')
        self.assertNotIn('check',self.f.lookup(other))
        self.assertNotIn('notes',self.produce.call_args_list[0].args[0])
        self.assertEqual(first['check']['suite'],'pixel')
        self.assertEqual(first['check']['hash'],second['check']['hash'])
        self.assertNotEqual(first['check']['id'],second['check']['id'])
        self.f.command(dict(action='approve',id=child,hash=first['check']['hash']))
        self.f.close()
        self.start()
        self.assertEqual(self.f.lookup(child)['state'],'done')
        self.assertFalse(self.f.check_queue)
        self.assertEqual(self.run.call_count,3)
        self.assertEqual(self.produce.call_count,3)

    def test_recheck_does_not_dispatch_or_approve(self):
        busy = threading.Event()
        resume = threading.Event()
        def blocked(*args):
            busy.set()
            resume.wait(2)
            return dict(status='failed',items=[])
        self.run.return_value = acceptance.error('中断')
        self.start()
        self.wait(self.jid,'error')
        self.run.side_effect = blocked
        self.f.command(dict(action='recheck',id=self.jid))
        self.assertTrue(busy.wait(1))
        try:
            for cmd in ['recheck','approve']:
                with self.assertRaises(ValueError):
                    self.f.command(dict(action=cmd,id=self.jid))
            new = self.f.command(dict(action='create',kind='pairs',title='翻牌',color='#334455'))
            queued = self.wait(new,'queued')
            self.assertEqual(queued['state'],'review')
            self.f.command(dict(action='approve',id=new,hash=queued['check']['hash']))
        finally:
            resume.set()
        self.assertEqual(self.wait(new,'failed')['state'],'done')
        self.assertEqual(self.wait(self.jid,'failed')['events'],[])
        self.produce.assert_called_once()
        self.assertEqual(self.run.call_count,3)

    def test_stale_result_dropped_and_interrupted_check_recovered(self):
        def change(check, html, stop):
            if html==b'original':
                self.file.write_bytes(b'updated')
                return dict(status='passed',items=[])
            stop.wait(3)
            return acceptance.error('超时')
        self.run.side_effect = change
        self.start()
        limit = time.monotonic()+2
        while self.run.call_count<2 and time.monotonic()<limit:
            time.sleep(.01)
        self.assertEqual(self.run.call_count,2)
        self.f.close()
        state = json.loads(self.board.read_text())['examples'][0]['check']
        self.assertEqual(state['status'],'running')
        self.assertEqual(state['hash'],acceptance.digest(b'updated'))
        self.run.side_effect = None
        self.start()
        self.wait(self.jid,'passed')
        self.assertEqual(self.run.call_count,3)
        self.produce.assert_not_called()
        self.f.close()
        data = json.loads(self.board.read_text())
        data['examples'][0]['check']['version'] = 'old'
        self.board.write_text(json.dumps(data))
        self.start()
        self.wait(self.jid,'passed')
        self.assertEqual(self.run.call_count,4)

    def test_wrong_or_incomplete_receipt(self):
        key = dict(id=self.jid, suite='pixel', hash='ab', version='123')
        items = [dict(name=name,ok=True,detail='成功') for name in
                 ['桌面 · 拖动画笔','桌面 · 撤销','手机 · 触屏绘制','手机 · 撤销']]
        def status(**changes):
            data = {**key,'items':items,**changes}
            return acceptance.report(key, json.dumps(data))['status']
        self.assertEqual(status(),'passed')
        for field in key:
            self.assertEqual(status(**{field:'other'}),'error')
        for partial in [[],items[:2],items[:-1],items[:2]*2,[items[0],items[0],*items[2:]]]:
            self.assertEqual(status(items=partial),'error')
        items[-1]['ok']='true'
        self.assertEqual(status(),'error')
        items[-1]['ok']=False
        self.assertEqual(status(),'failed')

    def test_same_mtime_script_change_and_stale_approval(self):
        script = self.root/'test.cjs'
        script.write_bytes(b'first')
        self.enterContext(patch('acceptance.SCRIPT',script))
        self.start()
        self.wait(self.jid,'passed')
        jid = self.f.command(dict(action='create',kind='pulse',title='测试',color='#111111'))
        original = self.wait(jid,'passed')['check']
        path = self.root/jid/'index.html'
        stat = path.stat()
        path.write_bytes(b'alt')
        os.utime(path,ns=(stat.st_atime_ns,stat.st_mtime_ns))
        with self.assertRaises(ValueError):
            self.f.command(dict(action='approve',id=jid,hash=original['hash']))
        changed = self.wait(jid,'passed')['check']
        self.assertEqual(changed['hash'],acceptance.digest(b'alt'))
        script.write_bytes(b'second')
        again = self.wait(jid,'passed')['check']
        self.assertNotEqual(again['version'],changed['version'])
        self.assertEqual(again['hash'],changed['hash'])
        self.assertEqual(self.run.call_count,5)
        for request in [{},dict(hash=original['hash'])]:
            with self.assertRaises(ValueError):
                self.f.command(dict(action='approve',id=jid,**request))
        self.f.command(dict(action='approve',id=jid,hash=again['hash']))
        self.assertEqual(self.f.lookup(jid)['approvedHash'],again['hash'])
