"""Offline acceptance check with approved archive inputs, a bad file, and real service restarts.

python3 -I -B scripts/auto/check_browser.py /path/to/inputs /new/path
"""
import argparse
import contextlib
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent


@contextlib.contextmanager
def server(run):
    child = subprocess.Popen([sys.executable, "-I", "-B", HERE / "serve.py", "--config",
                              run / "config.json", "--state", run / "state", "--port", "0"],
                             stdout=subprocess.PIPE, text=True)
    try:
        url = child.stdout.readline().strip()
        assert url.startswith("http://127.0.0.1:")
        yield url
    finally:
        child.terminate()
        child.wait(timeout=30)


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def exercise(browser, inputs, run):
    run.mkdir(mode=0o700)
    media = run / "media"
    media.mkdir()
    (run / "config.json").write_text(json.dumps({"mode":"archive","archive":"media"}))
    for name in ["sc2", "atc", "lab", "sky"]:
        shutil.copyfile(inputs / (name+".mp4"), media / (name+".mp4"))
    (media / "drone.mp4").write_bytes(b"unapproved")
    problems = []
    calls = []

    def open_chat(url, width=1180):
        def restrict(route):
            req = route.request
            if not req.url.startswith(url + "/") or (req.method != "GET" and req.url != url+"/api/auto"):
                problems.append("unexpected HTTP request")
                return route.abort()
            if req.method == "POST":
                calls.append(req.post_data_json["action"])
            route.continue_()
        page = browser.new_page(locale="ko-KR", service_workers="block", accept_downloads=True,
                                viewport=dict(width=width, height=660 if width < 400 else 780))
        page.route("**/*", restrict)
        page.on("pageerror", lambda exc: problems.append("page error"))
        page.goto(url, wait_until="domcontentloaded")
        page.click("#open-project-chat")
        expect(page.locator("#auto-video")).to_be_visible()
        return page

    def check(status, name, timeout=35000):
        node = page.locator("#auto-video [data-auto-id]")
        expect(node).to_have_attribute("data-state", status, timeout=timeout)
        page.wait_for_timeout(200)
        assert page.locator("#team-feed").evaluate("x=>x.scrollWidth<=x.clientWidth+1")
        page.screenshot(path=run / (name+".jpg"), type="jpeg", quality=92)
        print("PASS", name, status, flush=True)

    with server(run) as url:
        page = open_chat(url)
        page.fill("#team-request", "/자동영상 15초")
        page.click("#team-send")
        check("failed", "01-blocked")
        job, = (run/"state").glob("*/job.json")
        data = lambda: json.loads(job.read_bytes())
        assert len(data()["done"]) == 4 and "다릅니다" in data()["error"]
        assert not page.locator("#auto-video a").count()
        shutil.copyfile(inputs/"drone.mp4", media/"drone.mp4")
        page.click("#auto-video [data-action=resume]")
        check("running", "02-retry")
        page.click("#auto-video [data-action=hold]")
        check("held", "03-held")
        page.close()
    with server(run) as url:
        page = open_chat(url, 320)
        check("held", "04-held-after-restart")
        page.click("#auto-video [data-action=resume]")
        check("running", "05-resume")
        page.close()
        limit = time.monotonic()+300
        while "clip-01.mp4" not in data()["done"]:
            assert data()["state"] == "running" and time.monotonic() < limit, data().get("error")
            time.sleep(.25)
        original = (job.parent/"clip-01.mp4").stat()
    with server(run) as url:
        page = open_chat(url)
        check("held", "06-interrupted")
        assert data()["events"][-1]["stage"] == "recovery"
        page.click("#auto-video [data-action=resume]")
        check("running", "07-recovered")
        page.close()
        limit = time.monotonic()+600
        while data()["state"] in ("queued","running"):
            assert time.monotonic() < limit
            time.sleep(1)
        assert data()["state"] == "completed", data().get("error")
    with server(run) as url:
        page = open_chat(url,390)
        check("completed", "08-mobile")
        page.reload()
        page.click("#auto-office")
        check("completed", "09-office")
        with page.expect_download() as saved:
            page.click("#auto-video [data-action=download]")
        saved.value.save_as(run / "trial.mp4")
        assert checksum(run / "trial.mp4") == data()["done"]["portfolio.mp4"]["sha256"]
        assert original.st_mtime_ns == (job.parent/"clip-01.mp4").stat().st_mtime_ns
        assert calls == ["start", "resume", "hold", "resume", "resume"] and not problems, (calls, problems)
        page.close()
        print("PASS single job, input rejection, user hold, interrupted process, reuse, mobile & persistent download")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("inputs", type=Path)
    cli.add_argument("run", type=Path)
    args = cli.parse_args()
    expect.set_options(timeout=30000)
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=shutil.which("chromium"), args=[
            "--disable-background-networking", "--disable-component-update", "--mute-audio",
            "--enable-unsafe-swiftshader", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"])
        exercise(b, args.inputs.resolve(), args.run.absolute())
        b.close()
