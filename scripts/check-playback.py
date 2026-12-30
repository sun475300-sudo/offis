"""Play local MP4s to the end in offline Chromium, without seeking.

python scripts/check-playback.py --expect 1280 720 15 mock/portfolio.mp4
python scripts/check-playback.py --expect 1920 1080 90 reel/portfolio.mp4
"""
import argparse
import math
from pathlib import Path
import shutil
import sys

from playwright.sync_api import Error, sync_playwright


PLAYER = """<!doctype html><meta charset="utf-8">
<input type="file" accept="video/mp4">
<video muted playsinline width="960" height="540"></video>
<script>
const video = document.querySelector('video');
const state = {loaded: false, ended: false, error: '', time: 0, advances: 0, frames: 0};
video.addEventListener('error', () => state.error = 'media error ' + video.error.code);
video.addEventListener('loadedmetadata', () => {
  state.loaded = true;
  state.width = video.videoWidth;
  state.height = video.videoHeight;
  state.duration = video.duration;
});
video.addEventListener('timeupdate', () => {
  if (video.currentTime < state.time) state.error = 'clock moved backwards';
  if (video.currentTime > state.time && video.currentTime < video.duration) state.advances++;
  state.time = video.currentTime;
});
video.addEventListener('ended', () => state.ended = video.ended);
function frame() {
  state.frames++;
  if (!video.ended) video.requestVideoFrameCallback(frame);
}
document.querySelector('input').onchange = event => {
  const file = event.target.files[0];
  state.bytes = file.size;
  video.src = URL.createObjectURL(file);
  video.requestVideoFrameCallback(frame);
  video.playbackRate = 2;
  video.play().catch(e => state.error = e.name);
};
</script>"""


def play(browser, path, expected):
    if not path.is_file() or path.suffix.lower() != ".mp4":
        raise ValueError(f"{path.name}: missing MP4")
    context = browser.new_context(offline=True, service_workers="block")
    try:
        context.route("**/*", lambda route: route.abort())
        context.route_web_socket("**/*", lambda ws: None)
        page = context.new_page()
        page.set_content(PLAYER)
        page.set_input_files("input", path.resolve())
        page.wait_for_function("state.loaded || state.error", timeout=15000)
        meta = page.evaluate("state")
        if meta["error"]:
            raise ValueError(meta["error"])
        width, height, duration = meta["width"], meta["height"], meta["duration"]
        if not (width > 0 and height > 0 and math.isfinite(duration) and duration > 0
                and meta["bytes"] == path.stat().st_size > 0):
            raise ValueError("Invalid video dimensions, duration or file size")
        if expected and (expected[:2] != [width, height] or abs(expected[2] - duration) > .001):
            raise ValueError(f"unexpected metadata: {width}x{height}, {duration:g}s")

        page.wait_for_function("state.ended || state.error", timeout=int(duration * 1500 + 20000))
        result = page.evaluate("({...state, final: video.currentTime})")
        if result["error"]:
            raise ValueError(result["error"])
        if (not result["ended"] or abs(duration - result["final"]) > .05
                or result["advances"] < 2 or result["frames"] < 2):
            raise ValueError("Playback did not present frames, advance or reach the end")
        print(f"PASS {path.parent.name}/{path.name}: Chromium {browser.version}, {width}x{height}, "
              f"{meta['bytes']} bytes, clock 0 -> {result['final']:g}/{duration:g}s, "
              f"{result['advances']} intermediate advances, {result['frames']} frame callbacks, "
              "ended=true, muted 2x, offline", flush=True)
    finally:
        context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expect", type=float, nargs=3, metavar=("WIDTH", "HEIGHT", "SECONDS"))
    parser.add_argument("files", type=Path, nargs="+")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--disable-background-networking", "--mute-audio"])
        try:
            for path in args.files:
                play(browser, path, args.expect)
        except (OSError, Error, ValueError) as exc:
            sys.exit(f"FAIL {path.name}: {exc}")
        finally:
            browser.close()
