"""Record an approved SKY LOG Class40 viewer using pinned synthetic inputs only."""
import argparse
import base64
from bisect import bisect_right
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright

PINS = {
    "SKYLOG-Viewer/viewer.html": "e54be29e16bd00902f641be1189143d2f843a799816c55582ec09536fc2b6fe7",
    "sample.json": "5a07fdb16c8a5a81fb5cb1fac04fe924283fdff0c797270538016043715b69c8",
    "sample.mp4": "b6db54c5d119e4f611952e0fcecba2c947891259e40b8854b3ae933f7a6e7831",
}


def inputs(source):
    files = {}
    for name, digest in PINS.items():
        data = (source / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Unapproved SKY LOG material")
        files[name] = data
    tracks = json.loads(files["sample.json"])
    if len(tracks["tracks"]) != 10 or tracks["frames"] != 450 or tracks["sha256"] != PINS["sample.mp4"]:
        raise ValueError("Invalid synthetic tracks")
    return files


def capture(browser, files):
    # Intercept the entire origin in memory. No web server, remote assets or saved profile.
    origin = "http://127.0.0.1:4182/"
    context = browser.new_context(viewport={"width": 1440, "height": 900},
                                  service_workers="block", offline=True, locale="ko-KR")
    errors = []

    def route(req):
        request = req.request
        if request.url == origin and request.method == "GET" and request.resource_type == "document":
            return req.fulfill(body=files["SKYLOG-Viewer/viewer.html"], content_type="text/html; charset=utf-8")
        errors.append("blocked request")
        req.abort()

    context.route("**/*", route)
    context.route_web_socket("**/*", lambda ws: (errors.append("blocked socket"), ws.close()))
    page = context.new_page()
    page.on("pageerror", lambda _: errors.append("viewer error"))
    page.goto(origin)
    for selector, name, mime in (("#videoFile", "sample.mp4", "video/mp4"),
                                 ("#jsonFile", "sample.json", "application/json")):
        page.set_input_files(selector, {"name": name, "mimeType": mime, "buffer": files[name]})
    expect(page.locator("#status")).to_contain_text("표시 10개")
    cdp = context.new_cdp_session(page)
    times, frames = [], []

    def receive(event):
        cdp.send("Page.screencastFrameAck", {"sessionId": event["sessionId"]})
        timestamp = event["metadata"]["timestamp"]
        if not times or timestamp > times[-1]:
            times.append(timestamp)
            frames.append(base64.b64decode(event["data"]))

    cdp.on("Page.screencastFrame", receive)
    cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 95, "everyNthFrame": 1})
    page.wait_for_timeout(200)
    page.click("#play")
    page.wait_for_function('document.querySelector("video").currentTime > 4')
    page.click("#play")
    page.wait_for_function('document.querySelector("video").paused')
    page.click("#next")
    page.click("#note")
    memo = "가상 입력 · 중앙 교차 구간 확인"
    for chunk in memo.split():
        page.keyboard.insert_text(chunk + " ")
        page.wait_for_timeout(160)
    page.wait_for_timeout(400)
    page.click("#mark")
    expect(page.locator("#notes")).to_contain_text(memo)
    page.click("#play")
    page.mouse.move(1180, 490)
    page.wait_for_function('document.querySelector("video").currentTime > 11.7')
    cdp.send("Page.stopScreencast")
    expect(page.locator("#status")).to_contain_text("표시 10개")
    cdp.remove_listener("Page.screencastFrame", receive)
    cdp.detach()
    context.close()
    if errors or len(times) < 72 or times[-1] - times[0] < 12:
        raise RuntimeError("Incomplete SKY LOG viewer recording")
    return times, frames


def encode(movie, times, frames):
    # Render the compositor's variable frame rate at 30 fps, retaining its original timing.
    command = ["/usr/bin/ffmpeg", "-nostdin", "-loglevel", "error", "-n", "-framerate", "30",
               "-filter_threads", "2", "-threads", "2", "-vcodec", "mjpeg", "-f", "image2pipe", "-i", "pipe:0",
               "-vf", "crop=1084:706:12:64,scale=in_range=full:out_range=tv,format=yuv420p,setsar=1", "-an", "-c:v", "libx264", "-threads", "2",
               "-preset", "veryfast", "-crf", "15", "-g", "5", "-pix_fmt", "yuv420p",
               "-color_range", "tv", "-movflags", "+faststart", str(movie)]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as ff:
        for i in range(360):
            ff.stdin.write(frames[bisect_right(times, times[0] + i / 30) - 1])
    if ff.returncode:
        raise RuntimeError("SKY LOG encoding failed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if os.path.lexists(args.output):
        parser.error("fresh output path required")
    files = inputs(args.source)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as tmp:
        work = Path(tmp).absolute()
        os.environ.update(HOME=str(work), XDG_CACHE_HOME=str(work / "cache"))
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path="/usr/bin/chromium", args=[
                "--disable-background-networking", "--disable-component-update", "--no-first-run",
                "--mute-audio", "--host-resolver-rules=MAP * ~NOTFOUND"])
            times, frames = capture(browser, files)
            browser.close()
        movie = work / "sky.mp4"
        encode(movie, times, frames)
        os.link(movie, args.output)
    print(json.dumps({"app": "sky", "frames": 360, "fps": 30, "samples": len(times),
                      "tracks": 10, "synthetic": True, "memo": True, "external_requests": 0}))


if __name__ == "__main__":
    main()
