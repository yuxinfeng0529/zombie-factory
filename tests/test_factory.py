"""只在临时目录跑流水线，Codex 始终由模拟应答替代。"""
import json
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from factory import Factory


PAGE = '''<!doctype html><html><head><title>测试</title><style>button{color:red}</style></head>
<body><button id="go">开始</button></body></html>'''
SCRIPT = 'document.getElementById("go").textContent = "完成";'


def reply(prompt, cwd, cancel, **kwargs):
    if "你是项目经理" in prompt:
        return "按钮 ID 为 go"
    if "你负责界面" in prompt:
        return f"```html\n{PAGE}\n```"
    if "你负责交互" in prompt:
        return f"```js\n{SCRIPT}\n```"
    if "独立代码复核员" in prompt:
        assert kwargs['schema'].exists()
        return json.dumps({'verdict':'PASS','feedback':'请检查按钮文案'})
    raise AssertionError("未知工位")


class FactoryTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        mock = patch("production.runner.ask", side_effect=reply)
        self.ask = mock.start()
        self.addCleanup(mock.stop)
        self.factory = Factory(self.root, allow_ai=True)
        self.factory.worker.start()
        self.addCleanup(self.factory.close)

    def send(self, action, jid="", **fields):
        return self.factory.command(dict(action=action, id=jid, **fields))

    def create(self, title="按钮", base=""):
        return self.send("create", kind="ai", title=title, brief="修改按钮文案", base=base)

    def wait(self, jid, state):
        deadline = time.monotonic() + 3
        while True:
            jobs = json.loads(self.factory.snapshot())["jobs"]
            job = next(j for j in jobs if j["id"] == jid)
            if job["state"] == state:
                return job
            if time.monotonic() >= deadline or job["state"] not in ("queued", "running", "stopping"):
                self.fail(f'期待 {state}，实际 {job["state"]}，{job.get("message", "")}')
            time.sleep(.01)

    def assert_no_artifact(self, jid):
        with self.assertRaises(ValueError):
            self.factory.artifact(jid)
        self.assertFalse((self.root / jid / "index.html").exists())

    def test_pause_queue_approve_and_revise(self):
        self.send("pause")
        first, second, skip = self.create("第一"), self.create("第二"), self.create("取消")
        self.send("cancel", skip)
        self.wait(skip, "cancelled")
        self.wait(first, "queued")
        with self.assertRaises(ValueError):
            self.send("approve", first)
        self.ask.assert_not_called()
        self.send("resume")
        self.wait(second, "review")
        self.wait(first, "review")
        self.assertEqual(self.ask.call_count, 8)
        self.assertIn("名称：第一", self.ask.call_args_list[0].args[0])
        self.assertIn("名称：第二", self.ask.call_args_list[4].args[0])
        original = self.factory.artifact(first)
        self.assertIn(SCRIPT, original)
        self.assertNotIn("```", original)
        self.send("approve", first)
        done = self.wait(first, "done")
        self.assertNotIn("等待人工验收", done.get("message", ""))
        with self.assertRaises(ValueError):
            self.send("approve", first)
        revision = self.create("修改版", base=first)
        self.wait(revision, "review")
        self.assertIn(original, self.ask.call_args_list[8].args[0])
        self.assertEqual(self.factory.artifact(first), original)

    def test_failed_review_retry_clears_old_feedback(self):
        self.ask.side_effect = lambda p, *a, **kw: json.dumps({"verdict":"FAIL","feedback":"文案错误"}) if "独立代码复核员" in p else reply(p, *a)
        jid = self.create()
        failed = self.wait(jid, "failed")
        self.assertIn("文案错误", str(failed["events"]))
        self.assert_no_artifact(jid)
        self.send("pause")
        self.ask.side_effect = reply
        self.send("retry", jid)
        queued = self.wait(jid, "queued")
        self.assertEqual(queued["events"], [])
        self.assertNotIn("ended", queued)
        self.send("resume")
        self.wait(jid, "review")
        self.assertIn(SCRIPT, self.factory.artifact(jid))

    def test_only_pixel_revisions_receive_scoped_memo_and_failure(self):
        import acceptance
        directory = self.root/'memo'
        jid = acceptance.PIXEL_EXAMPLE
        (directory/jid).mkdir(parents=True)
        (directory/jid/'index.html').write_text(PAGE)
        sample = dict(id=jid, state='review',kind='ai',events=[])
        (directory/'board.json').write_text(json.dumps(dict(paused=False,jobs=[],examples=[sample])))
        memo = directory/'memo.md'
        memo.write_text('不可传给工位\n- 像素画板使用 约定的笔画。\n其他项目内容')
        failed = dict(status='failed',items=[dict(name='手机 · 撤销',ok=False,detail='未还原笔画')])
        with patch('production.FACTORY_MEMO',memo),patch('acceptance.run',return_value=failed):
            f = Factory(directory, allow_ai=True)
            f.worker.start()
            try:
                deadline = time.monotonic()+3
                while json.loads(f.snapshot())['examples'][0]['check']['status']!='failed':
                    self.assertLess(time.monotonic(),deadline)
                    time.sleep(.01)
                self.ask.assert_not_called()
                f.command(dict(action='create',kind='ai',title='改版',brief='优化',base=jid))
                while json.loads(f.snapshot())['jobs'][0]['state']!='review':
                    self.assertLess(time.monotonic(),deadline)
                    time.sleep(.01)
                self.assertEqual(self.ask.call_count,4)
                for call in self.ask.call_args_list[:3]:
                    self.assertIn('约定的笔画',call.args[0])
                    self.assertIn('未还原笔画',call.args[0])
                    self.assertNotIn('不可传给工位',call.args[0])
                    self.assertNotIn('其他项目内容',call.args[0])
                self.assertIn('kits/pixel.md',str(f.board['jobs'][0]['events']))
            finally:
                f.close()

    def test_invalid_js_never_reaches_review(self):
        self.ask.side_effect = lambda p, *a: "let =" if "你负责交互" in p else reply(p, *a)
        jid = self.create()
        self.wait(jid, "failed")
        self.assertEqual(self.ask.call_count, 3)
        self.assert_no_artifact(jid)

    def test_ambiguous_verdict_is_not_pass(self):
        self.ask.side_effect = lambda p, *a, **kw: "PASS? NO" if "独立代码复核员" in p else reply(p, *a)
        jid = self.create()
        self.wait(jid, "failed")
        self.assert_no_artifact(jid)

    def test_restart_persists_interrupted_jobs_without_resubmitting(self):
        directory = self.root / "restart"
        directory.mkdir()
        jobs = [dict(id=s, state=s, events=[]) for s in ("running", "stopping", "queued")]
        file = directory / "board.json"
        file.write_text(json.dumps(dict(paused=True, jobs=jobs)))
        recovered = Factory(directory, allow_ai=True)
        persisted = json.loads(file.read_text())
        self.assertEqual(persisted, json.loads(recovered.snapshot()))
        self.assertEqual([job["state"] for job in persisted["jobs"]], ["failed", "failed", "queued"])
        self.ask.assert_not_called()

    def test_retry_respects_queue_limit(self):
        self.send("pause")
        jid = self.create()
        self.send("cancel", jid)
        for n in range(12):
            self.create(str(n))
        with self.assertRaises(ValueError):
            self.create("超额")
        with self.assertRaises(ValueError):
            self.send("retry", jid)
        self.wait(jid, "cancelled")

    def test_template_mode_does_not_resume_ai(self):
        directory = self.root / "templates"
        directory.mkdir()
        queued = dict(id="demo",kind="ai",state="queued",events=[])
        (directory / "board.json").write_text(json.dumps(dict(jobs=[queued],paused=False)))
        local = Factory(directory)
        self.assertIsNone(local.pending())
        self.assertEqual(local.lookup("demo")["state"], "failed")
        with self.assertRaisesRegex(ValueError,"enable-ai"):
            local.command(dict(action="retry",id="demo"))
        self.ask.assert_not_called()

    def test_examples_are_read_only_and_separate_from_real_jobs(self):
        directory = self.root / "examples"
        (directory / "sample").mkdir(parents=True)
        (directory / "sample" / "index.html").write_text(PAGE)
        data = dict(paused=True, jobs=[], examples=[dict(id="sample", state="review", title="按钮")])
        (directory / "board.json").write_text(json.dumps(data))
        board = Factory(directory, allow_ai=True)
        self.assertEqual(json.loads(board.snapshot())["jobs"], [])
        self.assertEqual(board.artifact("sample"), PAGE)
        with self.assertRaises(ValueError):
            board.command(dict(action="approve", id="sample"))
        jid = board.command(dict(action="create", kind="ai", title="按钮", brief="新建", base="sample"))
        self.assertEqual(board.lookup(jid)["number"], 1)
        self.assertEqual(json.loads(board.snapshot())["examples"], data["examples"])
        self.ask.assert_not_called()

    def test_running_cancel_stops_both_workers_and_retry_can_finish(self):
        waiting = threading.Barrier(3)
        release = threading.Event()

        def block_workers(prompt, cwd, cancel, **kwargs):
            if "你负责" in prompt:
                waiting.wait(2)
                release.wait(2)
                if cancel.is_set():
                    raise RuntimeError("已停止")
            return reply(prompt, cwd, cancel, **kwargs)

        self.ask.side_effect = block_workers
        jid = self.create()
        try:
            waiting.wait(2)
            self.send("cancel", jid)
            self.wait(jid, "stopping")
            with self.assertRaises(ValueError):
                self.send("retry", jid)
        finally:
            release.set()
        self.wait(jid, "cancelled")
        self.assertEqual(self.ask.call_count, 3)
        self.assert_no_artifact(jid)
        self.ask.side_effect = reply
        self.send("retry", jid)
        self.wait(jid, "review")

    def test_parallel_failure_stops_peer_without_cancelling_job(self):
        started = threading.Event()
        stopped = threading.Event()

        def fail_script(prompt, cwd, cancel):
            if "你负责界面" in prompt:
                started.set()
                deadline = time.monotonic() + 1
                while time.monotonic() < deadline:
                    if cancel.is_set():
                        stopped.set()
                        raise RuntimeError("同伴停止")
                    time.sleep(.01)
            if "你负责交互" in prompt:
                started.wait(1)
                raise RuntimeError("脚本工位失败")
            return reply(prompt, cwd, cancel)

        self.ask.side_effect = fail_script
        jid = self.create()
        failed = self.wait(jid, "failed")
        self.assertTrue(stopped.is_set())
        self.assertIn("脚本工位失败", failed["message"])
        self.assert_no_artifact(jid)

    def test_cancel_before_publish_leaves_no_file_and_next_job_runs(self):
        def finish_late(job, previous, event, cancel):
            self.send("cancel", job["id"])
            return PAGE

        with patch("factory.produce", side_effect=finish_late):
            jid = self.create()
            self.wait(jid, "cancelled")
            self.assert_no_artifact(jid)
        self.wait(self.create(), "review")
