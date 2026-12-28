"""只生成示例到临时目录，真实浏览器检查正常版本和故意改坏的副本。"""
import json
from pathlib import Path
import sys
import tempfile
import time
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import acceptance
import examples
from factory import Factory


def wait(board, jid):
    deadline = time.monotonic()+50
    while time.monotonic()<deadline:
        data = json.loads(board.snapshot())
        job = next(j for j in data['jobs']+data['examples'] if j['id']==jid)
        if job['check']['status'] not in ('queued','running'):
            return job['check']
        time.sleep(.1)
    raise AssertionError('等待自测超时')


def verify(directory):
    originals = examples.build(directory)
    base = acceptance.PIXEL_EXAMPLE
    good = (directory/base/'index.html').read_bytes()
    broken = good.replace(b'undo.onclick=()=>{',b'undo.onclick=()=>{return;')
    flood = good.replace(b'function draw(e){',b'function draw(e){cells.fill(0);render();return;')
    assert broken!=good and flood!=good, '示例已变化，请对应更新反例'
    jobs = []
    for jid,source in [('bad001',broken),('bad002',flood)]:
        (directory/jid).mkdir()
        (directory/jid/'index.html').write_bytes(source)
        jobs.append(dict(id=jid,kind='ai',state='review',base=base,events=[]))
    (directory/'board.json').write_text(json.dumps(dict(examples=originals,jobs=jobs,paused=True)))
    factory = Factory(directory)
    factory.worker.start()
    try:
        for sample in originals:
            c = wait(factory,sample['id'])
            assert c['status']=='passed' and len(c['items'])==4, c
            print('PASS',c['suite'],'桌面与手机',flush=True)
        c = wait(factory,'bad001')
        assert c['hash']==acceptance.digest(broken) and c['status']=='failed', c
        assert [i['ok'] for i in c['items']]==[True,False,True,False], c
        c = wait(factory,'bad002')
        assert c['status']=='failed' and [i['ok'] for i in c['items']]==[False,False], c
        print('PASS 同源改版，撤销失效与整幅误涂均被检出',flush=True)
        (directory/'bad001'/'index.html').write_bytes(good)
        c = wait(factory,'bad001')
        assert c['status']=='passed' and c['hash']==acceptance.digest(good) and c['id']=='bad001', c
        assert all(j['state']=='review' and not j['events'] for j in factory.board['jobs'])
        print('PASS 修复后重新自测，未改变人工验收和回放')
    finally:
        factory.close()


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as temp, patch('production.runner.ask') as ask:
        verify(Path(temp))
        ask.assert_not_called()
