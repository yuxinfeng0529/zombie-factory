"""从公开模板生成独立示例。只允许写入全新的数据目录。"""
import argparse
import json
from pathlib import Path
import threading

from acceptance import PIXEL_EXAMPLE
from factory import now
from production import KITS, produce, verify

ROOT = Path(__file__).resolve().parent


def build(directory):
    stamp = now()
    samples = []
    for index, kind in enumerate([*KITS, 'pixel'], 1):
        pixel = kind == 'pixel'
        title, color, brief = ('像素画板', '#b7fa6f', '在 16 × 16 画布上涂色、撤销和清空。') if pixel else KITS[kind]
        jid = PIXEL_EXAMPLE if pixel else 'demo-'+kind
        target = directory / jid
        target.mkdir()
        job = dict(id=jid, number=index, title=title, brief=brief, color=color,
                   created=stamp, started=now(), events=[], base='', state='review',
                   kind='ai' if pixel else kind)

        def log(role, phase, text, detail=''):
            job['events'].append(dict(at=now(), role=role, type=phase, text=text, detail=detail))

        if pixel:
            html = (ROOT/'kits/pixel.html').read_text()
            log(3, 'start', '检查画板模板')
            log(3, 'end', verify(html))
        else:
            html = produce(job, '', log, threading.Event())
        (target/'index.html').write_text(html)
        log(-1, 'review', '示例已生成')
        job.update(ended=now(), message='示例已生成')
        samples.append(job)
    with (directory/'board.json').open('x') as f:
        json.dump(dict(jobs=[], paused=False, examples=samples), f, ensure_ascii=False)
    return samples


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=ROOT/'data')
    data=parser.parse_args().data
    if data.exists():
        parser.error('目录已存在。请用 --data 指定一个新的示例目录。')
    data.mkdir(mode=0o700)
    build(data)
    print('已生成四个离线示例，启动服务后可查看自测。')
