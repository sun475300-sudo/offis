"""Drive a pinned AI Training Lab build offline. Only random 2048 may run."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

# sun475300-sudo/ai-training-lab 99c478cac9aadab051c0cf77c17ce0a1feae7a5f
MANIFEST_SHA256 = "621655854c0b14b93ee7b60cd4a42b152e0525630b27e5894c1166d6157c2f3b"
TREE_SHA256 = "2d290063a0cbbe61d883e64353e7cb04f9a6a0174ca045d75eb53a9b1de39774"


def stage(source, work):
    """Import a verified snapshot only. Do not load extra modules or saved sessions."""
    manifest = (source / "manifest.json").read_bytes()
    if hashlib.sha256(manifest).hexdigest() != MANIFEST_SHA256:
        raise ValueError("Lab manifest is not approved")
    tree = hashlib.sha256()
    for name in sorted(json.loads(manifest)["files"]):
        data = (source / "repo" / name).read_bytes()
        tree.update(name.encode() + b"\0" + hashlib.sha256(data).digest())
        target = work / name
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_bytes(data)
    if tree.hexdigest() != TREE_SHA256:
        raise ValueError("Lab snapshot is not approved")


def offline(event, args):
    if event in ("socket.connect", "socket.bind", "socket.getaddrinfo", "os.system"):
        raise RuntimeError("Offline capture")
    if event == "subprocess.Popen" and Path(args[0]).name not in {"ffmpeg", "fc-list", "fc-match"}:
        raise RuntimeError("Unexpected Lab process")


def guard(frame, event, arg):
    if event != "call":
        return
    fn = frame.f_code
    if fn.co_filename.endswith("/trainer.py") and "self" in frame.f_locals:
        raise RuntimeError("Neural trainer disabled")
    if fn.co_filename.endswith("/td2048.py") and (
        fn.co_name == "_index" or (fn.co_name == "__init__" and frame.f_locals["method"] != "random")
    ):
        raise RuntimeError("Only random 2048 is allowed")


def capture(work, movie):
    os.environ.update(HOME=str(work), XDG_CACHE_HOME=str(work / "cache"), PATH="/usr/bin:/bin",
                      SDL_VIDEODRIVER="dummy", SDL_AUDIODRIVER="dummy",
                      PYGAME_HIDE_SUPPORT_PROMPT="1", OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1")
    sys.addaudithook(offline)
    # Pygame allows only one second for a font scan, too short for a cold cache.
    subprocess.run(["/usr/bin/fc-list"], stdout=subprocess.DEVNULL, check=True, timeout=30)
    import pygame
    import torch

    torch.set_num_threads(1)
    sys.path.insert(0, str(work))
    from app.window import App
    from learning.session import Store
    from learning.td2048 import Trainer2048

    if "notosanscjkkr" not in pygame.font.get_fonts():
        raise RuntimeError("Noto Sans CJK KR missing")
    sys.setprofile(guard)
    store = Store(work)
    app = App(store, "cpu", 100)
    app.screen = pygame.display.set_mode((1440, 828), pygame.RESIZABLE)
    bounds = pygame.Rect(0, 132, 1440, 696)  # Exclude the entire machine status row.

    def click(dx, y):
        app.draw()
        if not app.handle(pygame.event.Event(pygame.MOUSEBUTTONDOWN, button=1, pos=(1084 + dx, y))):
            raise RuntimeError("Unexpected Lab control state")

    click(90, 205)  # random
    click(178, 278)  # normal speed
    click(139, 240)  # four boards
    clock = pygame.time.Clock()
    boards = set()
    command = ["/usr/bin/ffmpeg", "-nostdin", "-loglevel", "error", "-n", "-f", "rawvideo",
               "-pix_fmt", "rgb24", "-s", "1440x696", "-framerate", "30", "-i", "pipe:0",
               "-an", "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "15",
               "-g", "5", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(movie)]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as ff:
        for n in range(360):
            pygame.event.pump()
            if n in (30, 120, 290):
                click(88, 240)
            if n in (65, 155, 330):
                click(139, 240)
            if n == 90:
                click(176, 165)
            if n == 180:
                click(262, 165)
                if (app.game_key, app.method, app.count, app.session) != ("2048", "random", 4, None):
                    raise RuntimeError("Unsafe Lab start")
                click(60, 360)
            if app.tab != "연습실" or app.method != "random" or app.speed != "보통":
                raise RuntimeError("Unexpected Lab mode")
            if n < 180:
                expected = "piano" if n < 90 else "typing"
                if app.game_key != expected or app.running or app.session:
                    raise RuntimeError("Expected idle Lab screen")
            else:
                trainer = app.session.trainer
                if (type(trainer) is not Trainer2048 or trainer.method != "random"
                        or trainer.weights.numel() or trainer.gen):
                    raise RuntimeError("Lab random mode check failed")
            app.tick(1 / 30)
            app.draw()
            pygame.display.flip()
            if n >= 180 and app.shown:
                boards.add(tuple(app.shown[0][0]))
            ff.stdin.write(pygame.image.tobytes(app.screen.subsurface(bounds), "RGB"))
            clock.tick(30)
    runs = [(r["game"], r["method"]) for r in store.runs()]
    store.db.close()
    pygame.quit()
    sys.setprofile(None)
    if ff.returncode or runs != [("2048", "random")] or len(boards) < 8 or trainer.gen:
        raise RuntimeError("Incomplete random Lab capture")
    return {"app": "lab", "frames": 360, "fps": 30, "model": False, "mode": "random 2048",
            "steps": trainer.step_in_gen, "distinct_boards": len(boards), "generations": trainer.gen}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if os.path.lexists(args.output):
        parser.error("fresh output path required")
    with tempfile.TemporaryDirectory(dir=args.output.parent) as tmp:
        work = Path(tmp).absolute()
        stage(args.source, work)
        movie = work / "lab.mp4"
        summary = capture(work, movie)
        os.link(movie, args.output)
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
