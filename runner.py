"""用本机登录的 Codex 处理单次纯文本请求。"""

import os
from pathlib import Path
import signal
import subprocess
import tempfile
import threading
import time


_DISABLED = (
    "shell_tool", "unified_exec", "shell_snapshot", "hooks", "apps", "plugins",
    "multi_agent", "multi_agent_v2", "image_generation", "view_image", "memories",
    "skill_search", "computer_use", "browser_use", "browser_use_external",
    "in_app_browser", "code_mode", "code_mode_host",
)
_COMMAND = [
    "codex", "exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config",
    "--strict-config", "--sandbox", "read-only", "-c", 'approval_policy="never"',
    "-c", 'web_search="disabled"', "-c", "apps._default.enabled=false",
    "-c", "mcp_servers={}", "-c", "project_doc_max_bytes=0",
    "-c", 'history.persistence="none"',
    *(arg for feature in _DISABLED for arg in ("--disable", feature)), "-",
]


def _env():
    # 不继承项目密钥、父会话 ID 或 API 计费凭据。
    keys = ("PATH", "HOME", "USER", "LANG", "CODEX_HOME", "HTTPS_PROXY",
            "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy")
    return {key: os.environ[key] for key in keys if key in os.environ}


def ready() -> bool:
    try:
        return subprocess.run(
            ["codex", "login", "status"], env=_env(), cwd="/", timeout=5,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def ask(prompt: str, cwd: Path, cancel: threading.Event, timeout=300, *, schema=None) -> str:
    if cancel.is_set():
        raise RuntimeError("任务已取消")
    deadline = time.monotonic() + timeout
    try:
        if any(cwd.iterdir()):
            raise RuntimeError("请使用空的临时目录")
        command = _COMMAND if not schema else [*_COMMAND[:-1], "--output-schema", str(schema), "-"]
        # 匿名文件作 stdin，避免分段超时时大提示词只写入了半个管道。
        with tempfile.TemporaryFile() as source:
            source.write(prompt.encode())
            source.seek(0)
            with subprocess.Popen(
                command, cwd=cwd, env=_env(), start_new_session=True,
                stdin=source, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            ) as proc:
                try:
                    while True:
                        if cancel.is_set():
                            raise RuntimeError("任务已取消")
                        left = deadline - time.monotonic()
                        if left <= 0:
                            raise RuntimeError("Codex 请求超时")
                        try:
                            output, _ = proc.communicate(timeout=min(left, 0.2))
                            break
                        except subprocess.TimeoutExpired:
                            continue
                except BaseException:
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    raise
        if cancel.is_set():
            raise RuntimeError("任务已取消")
        if proc.returncode or not output.strip():
            raise RuntimeError("Codex 未返回结果，请检查登录和网络")
        return output.decode().strip()
    except (OSError, UnicodeError):
        raise RuntimeError("无法运行 Codex，请检查本机环境") from None
