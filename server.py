"""局域网看板，仅接受持有工厂访问链接的浏览器。"""
import argparse
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address, ip_network
import json
from pathlib import Path
import secrets
import signal
import sqlite3
import threading

from chat import Chat
from factory import Factory
from acceptance import digest
import live
import runner

ROOT = Path(__file__).resolve().parent
FILES = {'/':('index.html','text/html'), '/style.css':('style.css','text/css'),
         '/app.js':('app.js','text/javascript'), '/floor.js':('floor.js','text/javascript'),
         '/sessions.js':('sessions.js','text/javascript'),
         '/chat.js':('chat.js','text/javascript'), '/chat.css':('chat.css','text/css'),
         '/overview.js':('overview.js','text/javascript'),
         '/pipeline.js':('pipeline.js','text/javascript'),
         '/dashboard.css':('dashboard.css','text/css')}
PRIVATE_NETS = tuple(map(ip_network, ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')))


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def reply(self, body, mime='application/json', code=200, preview=False):
        self.send_response(code)
        self.send_header('Content-Type', mime+'; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Frame-Options','SAMEORIGIN' if preview else 'DENY')
        self.send_header('Permissions-Policy','camera=(),microphone=(),geolocation=(),payment=()')
        self.send_header('Content-Security-Policy', (
            "sandbox allow-scripts; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"
            if preview else
            "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src 'self'"
        ))
        self.end_headers()
        self.wfile.write(body)

    def check(self, private=True):
        ip = IPv4Address(self.client_address[0])
        origin = 'http://' + self.server.expected
        if not (ip.is_loopback or ip in self.server.network) or self.headers.get('Host') != self.server.expected or self.headers.get('Origin',origin) != origin:
            self.reply(b'{}',code=403)
            return False
        auth = self.headers.get('X-Factory-Key','')
        if private and (not auth.isascii() or not secrets.compare_digest(auth,self.server.key)):
            self.reply(b'{}',code=401)
            return False
        return True

    def do_GET(self):
        srv = self.server
        view = self.path.startswith('/view/')
        if not self.check(self.path not in FILES and self.path != '/healthz' and not view):
            return
        if self.path in FILES:
            name,mime = FILES[self.path]
            return self.reply((ROOT/'static'/name).read_bytes(),mime)
        if self.path == '/healthz':
            return self.reply(b'{"ok":true}' if srv.f.worker.is_alive() else b'{}',code=200 if srv.f.worker.is_alive() else 503)
        if self.path == '/api/board':
            return self.reply(srv.f.snapshot())
        if self.path == '/api/chat':
            if not srv.chat:
                return self.reply(b'{"enabled":false,"online":false,"managers":[],"messages":[]}')
            return self.reply(json.dumps(srv.chat.snapshot(),ensure_ascii=False).encode())
        if self.path == '/api/sessions':
            sessions = live.sessions(srv.workspace) if srv.workspace else []
            if sessions is None:
                return self.reply(b'{}',code=503)
            return self.reply(json.dumps(sessions,ensure_ascii=False).encode())
        if self.path == '/api/status':
            return self.reply(json.dumps({'ready': srv.f.allow_ai and runner.ready(), 'ai':srv.f.allow_ai}).encode())
        if self.path.startswith('/api/file/') or view:
            parts = self.path.split('/')
            jid = parts[2 if view else 3]
            def preview_url(version):
                sig = hmac.digest(srv.key.encode(),f'{jid}/{version}'.encode(),'sha256').hex()[:40]
                return f'/view/{jid}/{version}/{sig}'
            if view and (len(parts)!=5 or not self.path.isascii() or not hmac.compare_digest(self.path,preview_url(parts[3]))):
                return self.reply(b'{}',code=404)
            try:
                content = srv.f.artifact(jid).encode()
                version = digest(content)
                if view:
                    if parts[3]!=version:
                        return self.reply(b'{}',code=409)
                    return self.reply(content,'text/html',preview=True)
                return self.reply(json.dumps({'source':content.decode(),'url':preview_url(version),'hash':version}).encode())
            except ValueError:
                pass
        self.reply(b'{}',code=404)

    def do_POST(self):
        if not self.check():
            return
        if self.path not in ('/api/jobs','/api/chat') or self.headers.get_content_type() != 'application/json':
            return self.reply(b'{}',code=400)
        if self.path=='/api/chat' and (not self.server.chat or self.headers.get('Origin')!='http://'+self.server.expected):
            return self.reply(b'{}',code=403)
        try:
            length = int(self.headers.get('Content-Length','0'))
            if not 0 < length <= 16000:
                raise ValueError('请求大小不符合要求')
            request = json.loads(self.rfile.read(length))
            if not isinstance(request,dict):
                raise ValueError('请求格式错误')
            service = self.server.chat if self.path=='/api/chat' else self.server.f
            jid = service.command(request)
            self.reply(json.dumps({'id':jid}).encode())
        except (OSError,sqlite3.Error):
            self.reply(json.dumps({'error':'本机服务暂时不可用，请核对记录后重试'}).encode(),code=503)
        except (ValueError, RecursionError) as e:
            self.reply(json.dumps({'error':str(e)[:120]}).encode(),code=400)


def serve(host, port, data, workspace=None, enable_chat=False, enable_ai=False):
    try:
        addr = IPv4Address(host)
    except ValueError:
        raise SystemExit('请指定本机 IPv4 地址')
    if not addr.is_loopback and not any(addr in net for net in PRIVATE_NETS):
        raise SystemExit('只允许回环或私有 IPv4 地址')
    if workspace:
        workspace = workspace.expanduser().resolve(strict=True)
        if not workspace.is_dir() or workspace == Path('/'):
            raise SystemExit('请指定要观察的项目目录')
    if enable_chat and (not workspace or not addr.is_loopback or data.resolve()!=ROOT/'data'):
        raise SystemExit('群聊需要 --workspace、默认数据目录和本机回环地址')
    srv = ThreadingHTTPServer((host,port),Handler)
    srv.workspace = workspace
    srv.network = ip_network(f'{host}/24',strict=False)
    srv.expected = f'{host}:{srv.server_port}'
    srv.f = Factory(data, allow_ai=enable_ai)
    key = data/'access'
    if not key.exists():
        with key.open('x') as f:
            key.chmod(0o600)
            f.write(secrets.token_urlsafe(24))
    srv.key = key.read_text().strip()
    if len(srv.key) < 30:
        raise SystemExit('访问文件不完整')
    srv.f.worker.start()
    # 临时、测试或复制的工厂实例不能向真实终端投递。
    srv.chat = Chat(data,workspace) if enable_chat else None
    if srv.chat:
        srv.chat.worker.start()
    signal.signal(signal.SIGTERM,lambda *_: threading.Thread(target=srv.shutdown).start())
    print(f'Zombie Factory · http://{srv.expected}/ · 访问码文件 {key}',flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
        if srv.chat:
            srv.chat.close()
        srv.f.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--host',default='127.0.0.1')
    parser.add_argument('--port',type=int,default=4206)
    parser.add_argument('--data',type=Path,default=ROOT/'data')
    parser.add_argument('--workspace',type=Path,help='只读显示该项目目录内的 Herdr 会话')
    parser.add_argument('--enable-chat',action='store_true',help='允许经理群聊投递到指定工作区的真实会话')
    parser.add_argument('--enable-ai',action='store_true',help='允许自定义工单使用本机 Codex CLI')
    args=parser.parse_args()
    serve(**vars(args))
