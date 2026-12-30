"""Opt-in, loopback-only Offis production service. Never serves workspace files."""
import argparse
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import sys
import threading

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from jobs import Desk, valid_id
from pipeline import KEYS, worker

DIST = HERE.parents[1] / "dist"


def config(path):
    data = json.loads(path.read_text())
    mode = data.pop("mode")
    expected = {"archive"} if mode == "archive" else {*KEYS, "archive", "labPython"}
    if mode not in ("archive", "live") or set(data) != expected:
        raise ValueError("Check approved source configuration")
    # Preserve venv interpreter symlinks. A config is trusted local operator input only.
    paths = {k: (path.parent / v).absolute() for k, v in data.items()}
    return mode, paths


def policy():
    # Legacy dashboard inline controls are limited to exact hashes of the local build.
    # Pixi 7 compiles shader expressions with Function.
    page = (DIST / "index.html").read_text()
    scripts = re.findall(r'<script>(.*?)</script>', page, re.S) + re.findall(r' onclick="([^"]+)"', page)
    hashes = {base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() for s in scripts}
    return "script-src 'self' 'unsafe-eval' 'unsafe-hashes' " + " ".join(f"'sha256-{h}'" for h in sorted(hashes))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, data=b"", kind="application/json", *, video=False, cookie=False):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(data.stat().st_size if video else len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; "
                         "object-src 'none'; base-uri 'none'; connect-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; " + self.server.scripts)
        if cookie:
            self.send_header("Set-Cookie", f"{self.server.cookie}; HttpOnly; SameSite=Strict; Path=/api/auto/")
        if video:
            self.send_header("Content-Disposition", 'attachment; filename="offis.mp4"')
        self.end_headers()
        if video:
            with data.open("rb") as f:
                shutil.copyfileobj(f, self.wfile)
        else:
            self.wfile.write(data)

    def safe(self):
        return (self.headers.get("Host") == self.server.authority
                and self.headers.get("Sec-Fetch-Site") in (None, "none", "same-origin")
                and self.headers.get("Origin", self.server.origin) == self.server.origin)

    def authorized(self):
        return self.safe() and secrets.compare_digest(self.headers.get("X-Offis-Token", "").encode(),
                                                      self.server.token.encode())

    def jobs(self, code=200):
        if self.server.desk.unhealthy:
            return self.reply(503)
        self.reply(code, json.dumps(self.server.desk.snapshot(), ensure_ascii=False).encode())

    def do_GET(self):
        if not self.safe():
            return self.reply(403)
        if self.path == "/api/auto":
            return self.jobs() if self.authorized() else self.reply(403)
        if self.path == "/api/offis/status":
            return self.reply(200, b'{"configured":false,"provider":null,"model":null}')
        if self.path in ("/", "/index.html"):
            page = (DIST / "index.html").read_text()
            sources = ("실행 녹화 5개 · 드론축구는 물리 모듈과 이전 게임 녹화 사용"
                       if self.server.desk.mode == "live" else "이전 녹화 5개 재편집 · 새 촬영 없음")
            meta = f'<meta name="offis-auto" content="{self.server.token}"><meta name="offis-sources" content="{sources}">'
            return self.reply(200, page.replace("</head>", meta + "</head>").encode(), "text/html; charset=utf-8", cookie=True)
        match = re.fullmatch(r"/api/auto/([a-f0-9-]+)/video", self.path)
        if match and valid_id(match[1]):
            if self.server.cookie not in self.headers.get("Cookie", "").split("; "):
                return self.reply(403)
            path = self.server.desk.download(match[1])
            if path:
                return self.reply(200, path, "video/mp4", video=True)
        if re.fullmatch(r"/assets/[A-Za-z0-9_-]+\.(?:css|js|png|svg|woff2?)", self.path):
            file = DIST / self.path[1:]
            if file.is_file() and not file.is_symlink():
                return self.reply(200, file.read_bytes(), mimetypes.guess_type(file)[0])
        return self.reply(404)

    def do_POST(self):
        if self.path != "/api/auto":
            return self.reply(404)
        if not self.authorized() or self.headers.get("Origin") != self.server.origin:
            return self.reply(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if (not 0 < size <= 512 or self.headers.get("Transfer-Encoding") or
                    self.headers.get_content_type() != "application/json"):
                return self.reply(400)
            status = self.server.desk.command(json.loads(self.rfile.read(size)))
        except OSError:
            return self.reply(503)
        except (ValueError, TypeError, RecursionError):
            return self.reply(400)
        self.jobs(status)


def create_server(desk, port):
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.desk = desk
    server.scripts = policy()
    server.token = secrets.token_hex(32)
    server.authority = f"127.0.0.1:{server.server_port}"
    server.origin = "http://" + server.authority
    server.cookie = f"offis_auto_{server.server_port}={secrets.token_hex(32)}"
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--state", type=Path, default=Path.home() / ".offis-production")
    parser.add_argument("--port", type=int, default=4396)
    args = parser.parse_args()
    if not all((DIST / entry).is_file() for entry in ("index.html", "auto.html")):
        parser.error("Run npm run build first")
    os.umask(0o077)
    mode, paths = config(args.config.resolve())
    desk = Desk(args.state.absolute(), mode)
    with create_server(desk, args.port) as server:
        thread = threading.Thread(target=worker, args=(desk, paths))
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        try:
            thread.start()
            print(server.origin, flush=True)
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            desk.stop()
            if thread.ident is not None:
                thread.join()
            desk.lease.close()


if __name__ == "__main__":
    main()
