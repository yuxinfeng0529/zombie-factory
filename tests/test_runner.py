from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import runner


class RunnerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.cwd = self.root / "empty"
        self.cwd.mkdir()
        self.cancel = threading.Event()
        env = patch.dict("os.environ", PATH=temp.name, OPENAI_API_KEY="secret")
        env.start()
        self.addCleanup(env.stop)

    def fake(self, body):
        cli = self.root / "codex"
        cli.write_text(f"#!{sys.executable}\nimport os,sys,time\n" + body)
        cli.chmod(0o700)

    def test_isolated_stdin(self):
        self.assertFalse(runner.ready())
        self.fake("""
if sys.argv[1:] == ["login", "status"]:
    sys.exit(0)
assert sys.argv[-1] == "-" and not os.listdir()
assert "OPENAI_API_KEY" not in os.environ
assert "secret" not in repr(sys.argv)
for flag in ("--ignore-user-config","--ephemeral","read-only","shell_tool",
             "apps","plugins","multi_agent",'web_search="disabled"'):
    assert flag in sys.argv
time.sleep(.25)
print(sys.stdin.read())
""")
        self.assertTrue(runner.ready())
        text = "中文 secret " * 30000
        self.assertEqual(runner.ask(text, self.cwd, self.cancel, timeout=3), text.strip())

    def test_redaction_and_nonempty_directory(self):
        self.fake('print("secret"); sys.exit("secret")')
        with self.assertRaisesRegex(RuntimeError, "未返回结果") as caught:
            runner.ask("secret", self.cwd, self.cancel)
        self.assertNotIn("secret", str(caught.exception))
        (self.cwd / "file").touch()
        with self.assertRaisesRegex(RuntimeError, "空的临时目录"):
            runner.ask("secret", self.cwd, self.cancel)

    def test_timeout_and_cancel_stop_child(self):
        self.fake("""
if os.fork() == 0:
    time.sleep(.55)
    open("../leaked", "w").close()
else:
    time.sleep(5)
""")
        with self.assertRaisesRegex(RuntimeError, "超时"):
            runner.ask("test", self.cwd, self.cancel, timeout=.15)
        threading.Timer(.1, self.cancel.set).start()
        with self.assertRaisesRegex(RuntimeError, "取消"):
            runner.ask("test", self.cwd, self.cancel, timeout=2)
        time.sleep(.6)
        self.assertFalse((self.root / "leaked").exists())
