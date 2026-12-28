"""模拟 Herdr 和临时历史索引，测试不能产生外部消息。"""
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import chat


def manager(key,name):
    return dict(key=key,name=name,state='idle',thread='thread-'+key,terminal='term-'+key,pane='pane-'+key)


class TestChat(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.roster = {'a':manager('a','前端组'),'b':manager('b','后端组'),'c':manager('c','设计组')}
        self.online = self.enterContext(patch('live.managers',return_value=self.roster))
        self.send = self.enterContext(patch('chat.deliver'))
        self.available = self.enterContext(patch('chat.available',return_value=True))
        self.enterContext(patch('chat.DB',self.dir/'test.sqlite'))
        self.db = sqlite3.connect(chat.DB,isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.executescript("""
        create table thread_turns(thread_id,turn_id,rollout_ordinal,status,first_user_item_id,final_agent_item_id);
        create table thread_items(thread_id,turn_id,item_id,item_type,item_json);
        """)
        self.room = chat.Chat(self.dir,self.dir)
        self.req = dict(action='send',id='a'*32,text='检查前端组的自测',target='auto')

    def steps(self,n=0):
        return self.room.snapshot()['messages'][n]['steps']

    def record(self,key,text,answer,num=1,status='completed'):
        tid = 'thread-'+key
        self.db.execute('insert into thread_turns values (?,?,?,?,?,?)',(tid,num,num,status,'user','final'))
        for item,kind,data in [('user','userMessage',{'content':[dict(text=text)]}),
                                ('other','agentMessage',{'text':'不可显示的过程'}),
                                ('final','agentMessage',{'text':answer})]:
            self.db.execute('insert into thread_items values (?,?,?,?,?)',(tid,num,item,kind,json.dumps(data)))

    def test_route_and_isolated_receipts(self):
        self.room.command(self.req)
        self.room.tick()
        self.assertEqual(self.steps()[0]['name'],'前端组')
        prompt = self.send.call_args.args[1]
        self.record('a','普通终端问题','不能读入对话')
        self.record('b',prompt,'错误会话')
        self.room.tick()
        self.assertEqual(self.steps()[0]['state'],'sending')
        self.record('a',prompt,'对应回复',2)
        self.room.tick()
        self.assertEqual(self.steps()[0]['reply'],'对应回复')
        body = json.dumps(self.room.snapshot(),ensure_ascii=False)
        for hidden in ['不能读入对话','不可显示的过程','错误会话','thread-a','pane-a','term-a','prompt']:
            self.assertNotIn(hidden,body)
        self.assertEqual(self.room.file.stat().st_mode&0o777,0o600)
        self.room.command(dict(self.req,id='d'*32,text='继续看一下'))
        self.assertEqual(self.steps(1)[0]['name'],'前端组')

    def test_review_after_completion_only(self):
        self.room.command(dict(self.req,text='@前端组 @后端组 检查\n/quit\x1b'))
        self.room.tick()
        self.send.assert_called_once()
        primary = self.send.call_args.args[1]
        self.assertNotIn('\n',primary)
        self.assertNotIn('\x1b',primary)
        self.record('a',primary,'原始结论',status='inProgress')
        self.roster['a']['state']='blocked'
        self.room.tick()
        self.assertEqual(self.steps()[0]['state'],'blocked')
        self.send.assert_called_once()
        self.db.execute("update thread_turns set status='completed'")
        self.room.tick()
        self.assertEqual(self.send.call_count,2)
        m,secondary = self.send.call_args.args
        self.assertEqual(m['name'],'后端组')
        self.assertIn('只读',secondary)
        self.assertIn('原始结论',secondary)
        self.record('b',secondary,'复核答复')
        self.room.tick()
        self.assertEqual([s['reply'] for s in self.steps()],['原始结论','复核答复'])

    def test_context_across_managers_and_restart(self):
        self.room.command(dict(self.req,text='@后端组 核对色卡\n大小\u009b'))
        self.room.tick()
        self.record('b',self.send.call_args.args[1],'建议用暖色')
        self.room.tick()
        self.room.command(dict(self.req,id='b'*32,text='不要转交这条'))
        self.room.command(dict(action='cancel',id='b'*32))
        self.room.command(dict(self.req,id='c'*32,text='@前端组 上面那条建议如何实施',review=True))
        self.room.command(dict(self.req,id='d'*32,text='后面的消息',target='a'))
        self.room = chat.Chat(self.dir,self.dir)
        self.room.tick()
        primary = self.send.call_args.args[1]
        self.assertEqual(self.send.call_count,2)
        self.assertIn('建议用暖色',primary)
        self.assertEqual(self.steps(2)[0]['contextCount'],1)
        self.assertIn('核对色卡',primary)
        for private in ['\n','\u009b','不要转交这条','后面的消息','thread-b','term-b','pane-b','不可显示的过程']:
            self.assertNotIn(private,primary)
        self.record('a',primary,'本轮已改')
        self.room.tick()
        review = self.send.call_args.args[1]
        self.assertIn('只读',review)
        self.assertIn('建议用暖色',review)
        self.assertIn('本轮已改',review)
        self.assertNotIn('后面的消息',review)
        self.assertNotIn('群聊上文',json.dumps(self.room.snapshot(),ensure_ascii=False))

    def test_followup_waits_for_answer(self):
        self.room.command(dict(self.req,text='@后端组 复核一版设计'))
        self.room.tick()
        first = self.send.call_args.args[1]
        self.room.command(dict(self.req,id='b'*32,text='请解释上面那句话'))
        self.assertEqual(self.steps(1)[0]['key'],'b')
        self.room.tick()
        self.send.assert_called_once()
        self.record('b',first,'收到，已看过')
        self.room.tick()
        self.room.tick()
        self.assertEqual(self.send.call_count,2)
        prompt = self.send.call_args.args[1]
        self.assertIn('收到，已看过',prompt)
        self.record('b',prompt,'第二个答复',2)
        self.room.tick()
        self.assertEqual(self.steps(1)[0]['reply'],'第二个答复')

    def test_context_limits_and_pending_messages(self):
        rows = [dict(text=f'第{i}条',at=i,steps=[dict(name='经理',state='completed',reply='长回答'*600)]) for i in range(7)]
        rows[-1]['steps'][0]['state']='queued'
        rows[-2]['steps'][0]['state']='running'
        current = dict(text='之前说的呢',at=10)
        rows.append(current)
        history = chat.group_context(rows,current)
        self.assertEqual([m['用户'] for m in history],['第2条','第3条','第4条','第5条'])
        self.assertLessEqual(len(history[0]['答复']),600)
        self.assertNotIn('答复',history[-1])
        self.assertEqual(history[-1]['状态'],'正在处理')
        current['at']+=chat.CONTEXT_WINDOW
        self.assertFalse(chat.group_context(rows,current))

    def test_auto_selects_free_and_queue_stays_bound(self):
        self.roster['a']['state']='busy'
        self.roster['c']['state']='blocked'
        self.room.command(dict(self.req,text='有空聊吗',review=True))
        self.assertEqual([s['key'] for s in self.steps()],['b','a'])
        self.room.command(dict(self.req,id='b'*32,text='帮我看设计组'))
        self.assertEqual(self.steps(1)[0]['key'],'c')
        self.room.tick()
        self.assertEqual(self.steps(1)[0]['state'],'queued')
        self.assertEqual(self.send.call_count,1)
        self.roster['c'].update(state='idle',terminal='replacement')
        self.room.tick()
        self.assertEqual(self.steps(1)[0]['state'],'error')
        self.send.assert_called_once()

    def test_duplicate_restart_and_late_response(self):
        with patch('chat.now',return_value=1000):
            self.send.side_effect=subprocess.TimeoutExpired('herdr',8)
            self.room.command(self.req)
            self.room.tick()
        prompt = self.send.call_args.args[1]
        self.room = chat.Chat(self.dir,self.dir)
        self.room.command(self.req)
        with patch('chat.now',return_value=100000):
            self.room.tick()
            self.assertEqual(self.steps()[0]['state'],'uncertain')
        self.record('a',prompt,'迟到回执')
        with patch('chat.now',return_value=140000):
            self.room.tick()
        self.assertEqual(self.steps()[0]['reply'],'迟到回执')
        self.send.assert_called_once()
        with self.assertRaises(ValueError):
            self.room.command(dict(self.req,text='编造消息'))

    def test_cancel_draft_and_unavailable(self):
        self.room.command(self.req)
        self.available.return_value=False
        self.room.tick()
        self.assertIn('草稿',self.steps()[0]['note'])
        self.online.side_effect=OSError()
        self.room.tick()
        self.assertFalse(self.room.snapshot()['online'])
        self.room.command(dict(action='cancel',id=self.req['id']))
        self.assertEqual(self.steps()[0]['state'],'cancelled')
        self.send.assert_not_called()

    def test_multiple_requests_one_manager(self):
        self.room.command(self.req)
        self.room.command(dict(self.req,id='f'*32))
        self.room.tick()
        self.send.assert_called_once()
        self.assertEqual(self.steps(1)[0]['state'],'queued')
        with self.assertRaises(ValueError):
            self.room.command(dict(action='cancel',id=self.req['id']))

    def test_invalid_and_ambiguous(self):
        self.roster['b']['name']='前端组'
        for changes in [dict(text='@前端组 你好'),dict(text='@不存在 你好'),dict(target='wF:pT'),
                        dict(id='bad'),dict(text='  '),dict(text='a'*2001),dict(text='\ud800'),dict(review=1)]:
            with self.assertRaises(ValueError):
                self.room.command(dict(self.req,**changes))
        self.send.assert_not_called()


class TestTerminal(unittest.TestCase):
    def test_empty_input_only(self):
        mgr = manager('a','后端组')
        with patch('chat.subprocess.check_output') as read:
            for symbol in ['›','»']:
                read.return_value=f'{symbol} Ask Codex to do anything\n\n GPT\n hints\n'
                self.assertTrue(chat.available(mgr))
                read.return_value=f'{symbol} 一半的草稿\n\n GPT\n hints\n'
                self.assertFalse(chat.available(mgr))
            self.assertFalse(chat.available(dict(mgr,state='blocked')))
