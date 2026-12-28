"""离线浏览器自测。输入和回执都绑定工单、HTML 字节和检测脚本版本。"""
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import time


SCRIPT = Path(__file__).with_suffix('.cjs').resolve()
PIXEL_EXAMPLE = 'demo-pixel'
STEPS = {
    'pixel': ('拖动画笔','撤销','触屏绘制','撤销'),
    'pairs': ('翻牌配对','重新开局') * 2,
    'orbit': ('启动游戏','暂停与继续') * 2,
    'pulse': ('切换短休','计时与重置') * 2,
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def error(message):
    return dict(status='error', message=message, items=[])


def report(expected, output):
    data = json.loads(output)
    if not isinstance(data, dict) or any(data.get(k) != expected[k] for k in ('id','suite','hash','version')):
        return error('作品或测试版本不匹配，已忽略这份结果，请复测')
    items = data.get('items')
    if not isinstance(items,list) or not 2 <= len(items) <= 4 or not all(
        isinstance(item,dict) and isinstance(item.get('ok'),bool)
        and all(isinstance(item.get(k),str) and 0 < len(item[k]) <= 140 for k in ('name','detail'))
        for item in items
    ):
        return error('没有收到完整的检查明细，请复测')
    expected_steps = STEPS[expected['suite']]
    position = 0
    for index,device in enumerate(('桌面','手机')):
        for step in expected_steps[index*2:index*2+2]:
            if position == len(items) or items[position]['name'] != device+' · '+step:
                return error('检测步骤重复或缺失，请复测')
            position += 1
            if not items[position-1]['ok']:
                break
    if position != len(items):
        return error('返回了额外的检测步骤，请复测')
    failed = [item['name'] for item in items if not item['ok']]
    if failed:
        skipped = '未执行的后续步骤不计入结果。' if len(items)<4 else ''
        return dict(status='failed', message='请核对'+'、'.join(failed)+'。'+skipped, items=items)
    return dict(status='passed', message='桌面和手机模拟操作均通过。', items=items)


def run(check, html, stop):
    command = ['node', str(SCRIPT), check['id'], check['suite'], check['hash']]
    try:
        with tempfile.TemporaryDirectory(prefix='zf-check-') as work, tempfile.TemporaryFile() as source:
            source.write(html)
            source.seek(0)
            # 不继承访问码、代理、登录环境和项目工作目录。超时退出整个浏览器进程组。
            env = dict(HOME=work, TMPDIR=work, PATH=os.environ['PATH'], LANG='C.UTF-8')
            env['PLAYWRIGHT_BROWSERS_PATH'] = os.environ.get('PLAYWRIGHT_BROWSERS_PATH',str(Path.home()/'.cache/ms-playwright'))
            if os.environ.get('ZF_CHROMIUM'):
                env['ZF_CHROMIUM'] = os.environ['ZF_CHROMIUM']
            with subprocess.Popen(command, cwd=work, env=env, start_new_session=True, stdin=source,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as proc:
                end = time.monotonic()+30
                while not stop.is_set() and time.monotonic()<end:
                    try:
                        out,_ = proc.communicate(timeout=.25)
                    except subprocess.TimeoutExpired:
                        continue
                    if proc.returncode:
                        return error('离线浏览器未完成自测，请检查浏览器环境后复测')
                    return report(check, out)
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                return error('自测超时，请检查作品是否卡住后复测')
    except (ValueError, OSError):
        return error('无法启动自测或读取回执，请检查本机环境后复测')
