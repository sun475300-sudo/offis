"""Check Video Studio recovery against a local production preview.

python scripts/check-video-recovery.py 4281 --baseline   # confirm the 3 old defects
python scripts/check-video-recovery.py 4282              # require all fixes
"""

import argparse
import hashlib
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright

open_studio = runpy.run_path(str(Path(__file__).with_name("render-video.py")))["open_studio"]
VIDEOS = {"portfolio.mp4", *(f"clip-{i:02}.mp4" for i in range(1, 7))}
CAPTION = "복구 확인용 장면"


def fixtures(folder):
    for name, color, seconds in [("source", "red", 18), ("short", "blue", 8), ("other", "blue", 18)]:
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                        f"color={color}:s=320x180:r=24:d={seconds}", "-an", "-g", "12",
                        "-c:v", "libx264", str(folder / f"{name}.mp4")], check=True, timeout=60)
    (folder / "broken.mp4").write_bytes(b"\0\0\0\x10ftypisom\0\0\0\0")


def attach(page, path):
    page.set_input_files("#vs-source-file", path)
    # Reading, fingerprinting and seeking the local file may outlive the change event.
    expect(page.locator("#vs-add")).to_be_enabled(timeout=20000)


def selection(page):
    return (page.input_value("#vs-category"), float(page.input_value("#vs-start")))


def setup_source(page, folder):
    expect(page.locator("#vs-seconds")).to_have_value("15")
    attach(page, folder / "source.mp4")
    page.select_option("#vs-category", "module")
    page.fill("#vs-start", "2")
    page.wait_for_function("""document.querySelector('#vs-canvas').getContext('2d')
        .getImageData(640,320,1,1).data[0] > 220""")
    assert selection(page) == ("module", 2)


def check_replacement(page, folder):
    setup_source(page, folder)
    attach(page, folder / "broken.mp4")
    expect(page.locator("#vs-status")).not_to_be_empty()
    assert selection(page) == ("module", 2), "Damaged replacement lost the previous selection"
    attach(page, folder / "short.mp4")
    kind, start = selection(page)
    red = page.locator("#vs-canvas").evaluate("c => c.getContext('2d').getImageData(640,320,1,1).data[0] > 220")
    preserved = red and (kind, start) == ("module", 2) and bool(page.inner_text("#vs-status"))
    return preserved, f"corrupt preserved, 8s replacement: label={kind}, start={start:g}s, original frame={red}"


def download(page, link):
    with page.expect_download() as event:
        link.click()
    return event.value.path().read_bytes()


def try_render(page, action):
    page.locator(action).evaluate("button => button.click()")
    if page.locator("#vs-running").is_hidden():
        return False
    page.click("#vs-stop")
    expect(page.locator("#vs-running")).to_be_hidden(timeout=15000)
    page.click("#vs-edit-tab")
    return True


def check_resume(page, folder):
    setup_source(page, folder)
    page.fill("#vs-caption", CAPTION)
    board = download(page, page.locator("#vs-save"))
    assert "source.mp4" not in board.decode() and str(folder) not in board.decode()
    page.reload(wait_until="domcontentloaded")
    page.click("#open-video-studio")
    expect(page.locator("#vs-test")).to_be_enabled()
    page.set_input_files("#vs-import", {"name": "board.json", "mimeType": "application/json", "buffer": board})
    expect(page.locator("#vs-caption")).to_have_value(CAPTION)
    missing = try_render(page, "#vs-test")
    attach(page, folder / "other.mp4")
    wrong = try_render(page, "#vs-full")
    attach(page, folder / "source.mp4")
    expect(page.locator("#vs-category")).to_be_visible()
    kind, start = selection(page)
    recovered = try_render(page, "#vs-test")
    passed = not missing and not wrong and recovered and (kind, start) == ("module", 2)
    return passed, (f"render allowed missing={missing}, different 18s={wrong}, original={recovered}, "
                    f"label={kind}, start={start:g}s")


def completed_output(page):
    run = page.locator("#vs-runs details").filter(has=page.locator('[download="portfolio.mp4"]'))
    expect(run).to_have_count(1)
    if not run.evaluate("d => d.open"):
        run.locator("summary").click()
    log = json.loads(download(page, run.locator('[download="record.json"]')))
    assert log["status"] == "completed" and log["test"] and sum(log["seconds"]) == 15
    assert log["stages"][-1]["frames"] == 360
    hashes = {}
    for name in sorted(VIDEOS):
        video = download(page, run.locator(f'[download="{name}"]'))
        assert video[4:8] == b"ftyp", name
        hashes[name] = hashlib.sha256(video).hexdigest()
    return log, hashes


def check_cancellation(page, _folder):
    page.click("#vs-test")
    expect(page.locator("#vs-running")).to_be_hidden(timeout=240000)
    before = completed_output(page)
    page.click("#vs-test")
    page.click("#vs-stop")
    expect(page.locator("#vs-status")).to_contain_text("취소", timeout=15000)
    records = page.locator('#vs-runs [download="record.json"]')
    expect(records).to_have_count(2)
    cancelled = json.loads(download(page, records.first))
    assert cancelled["status"] == "cancelled"
    links = page.locator('#vs-runs [download$=".mp4"]').count()
    identical = links == 7 and completed_output(page) == before
    return identical, f"15s test finished then cancelled next job: retained MP4s={links}/7, identical set={identical}"


def run(port, baseline):
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        folder = Path(temp)
        fixtures(folder)
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--enable-unsafe-swiftshader"])
        unexpected = []
        try:
            for check in [check_replacement, check_resume, check_cancellation]:
                page, errors = open_studio(browser, port)
                try:
                    page.set_default_timeout(15000)
                    page.on("dialog", lambda d: d.accept())
                    expect(page.locator("#vs-test")).to_be_enabled()
                    passed, detail = check(page, folder)
                    assert not errors, errors
                    print("PASS" if passed else "DEFECT", check.__name__, detail, flush=True)
                    if passed == baseline:
                        unexpected.append(check.__name__)
                finally:
                    page.context.close()
        finally:
            browser.close()
        if unexpected:
            raise SystemExit("Unexpected results: " + ", ".join(unexpected))
        print("BASELINE: 3 defects reproduced" if baseline else "PASS: 3 recovery checks")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O to enable assertions")
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("port", type=int)
    cli.add_argument("--baseline", action="store_true", help="Expect the three pre-repair failures")
    args = cli.parse_args()
    run(args.port, args.baseline)
