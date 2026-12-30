"""Shared CLI and fail-closed offline browser for two specific demo captures."""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright

ORIGIN = 'http://127.0.0.1:18691/'
FPS = 30
FRAMES = 450


def approved(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError('Unexpected capture source revision (hash mismatch)')
    return data


@contextmanager
def offline_page(files, downloads=False):
    """Fulfil only known files from already verified bytes. No server needed."""
    loaded = set()
    errors = []

    def respond(route):
        req = route.request
        name = req.url.removeprefix(ORIGIN)
        if req.url != ORIGIN + name or req.method != 'GET' or name not in files:
            route.abort()
            return
        mime = 'text/html' if name.endswith('.html') else 'text/javascript'
        route.fulfill(body=files[name], content_type=mime + '; charset=utf-8')
        loaded.add(name)

    chromium = shutil.which('chromium') or shutil.which('chromium-browser')
    if not chromium:
        raise RuntimeError('Local Chromium required')
    args = ['--disable-background-networking', '--disable-component-update',
            '--no-first-run', '--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND']
    if downloads:
        args += ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    with tempfile.TemporaryDirectory(dir=Path.cwd()) as home, sync_playwright() as pw:
        env = dict(os.environ, HOME=home, XDG_CACHE_HOME=home, XDG_CONFIG_HOME=home)
        browser = pw.chromium.launch(executable_path=chromium, headless=True, args=args, env=env)
        try:
            ctx = browser.new_context(viewport={'width': 1280, 'height': 720}, locale='ko-KR',
                                      service_workers='block', offline=True, accept_downloads=downloads)
            ctx.route('**/*', respond)
            ctx.route_web_socket('**/*', lambda ws: ws.close())
            p = ctx.new_page()
            p.on('pageerror', lambda exc: errors.append(type(exc).__name__))
            yield p
            if errors or loaded != set(files):
                raise RuntimeError('Capture source failed to load cleanly')
        finally:
            browser.close()


def probe(path, *, count=False):
    return json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', *(['-count_packets'] if count else []),
        '-show_entries', 'stream=codec_type,codec_name,pix_fmt,nb_frames,r_frame_rate,nb_read_packets',
        '-of', 'json', path
    ]))['streams']


def encoder(output, *inputs):
    return ['ffmpeg', '-nostdin', '-v', 'error', '-n', '-threads', '2', '-filter_threads', '2',
            *inputs, '-map', '0:v:0', '-an', '-frames:v', str(FRAMES),
            '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-g', '5', '-crf', '15',
            '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart', output]


def run(capture):
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    if args.output.exists() or args.output.is_symlink():
        raise FileExistsError('Capture output must be new')
    with tempfile.TemporaryDirectory(dir=args.output.parent) as path:
        out = Path(path) / 'capture.mp4'
        facts = capture(args.source, out)
        stream, = probe(out)
        if (stream['codec_type'] != 'video' or stream['codec_name'] != 'h264'
                or stream['pix_fmt'] != 'yuv420p' or stream['r_frame_rate'] != f'{FPS}/1'
                or int(stream['nb_frames']) != FRAMES):
            raise RuntimeError(f'Unexpected capture format: {stream}')
        # Only publish a complete validated file. A concurrent writer cannot be overwritten.
        os.link(out, args.output)
        print(json.dumps({**facts, 'frames': FRAMES, 'fps': FPS}))
