"""Local Chromium regression checks. Run python scripts/check-video-studio.py [preview-port]."""

import argparse
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright

open_studio = runpy.run_path(str(Path(__file__).with_name("render-video.py")))["open_studio"]


def download_json(page, selector):
    with page.expect_download() as event:
        page.click(selector)
    return json.loads(event.value.path().read_text(encoding="utf-8"))


def check_inputs(page):
    caption = page.locator("#vs-caption")
    status = page.locator("#vs-status")
    board = download_json(page, "#vs-save")
    original = board["shots"][0]["caption"]
    board["shots"][0]["caption"] = "가져오면 안 되는 자막"
    board["shots"][3]["caption"] = "https://example.invalid"
    page.set_input_files("#vs-import", {
        "name": "invalid.json", "mimeType": "application/json", "buffer": json.dumps(board).encode()
    })
    expect(status).to_contain_text("콘티 형식")
    expect(caption).to_have_value(original)

    caption.fill("기밀 자료")
    page.click("#vs-test")
    expect(status).to_contain_text("비공개")
    expect(page.locator("#vs-running")).to_be_hidden()
    page.click('[data-scene="1"]')
    expect(page.locator('[data-scene="0"]')).to_have_attribute("aria-current", "true")
    caption.fill("혼합 漢字")
    expect(page.locator("#vs-review")).to_contain_text("1번")
    caption.fill("공개 시험 자막")
    expect(page.locator("#vs-review")).to_be_empty()
    page.fill("#vs-seconds", "4")
    expect(status).to_contain_text("5~30초")
    page.fill("#vs-seconds", "16")
    expect(page.locator("#vs-full")).to_contain_text("91초")
    saved = download_json(page, "#vs-save")
    assert saved["shots"][0]["caption"] == "공개 시험 자막" and saved["shots"][0]["seconds"] == 16

    # Valid-looking container header followed by junk forces the local decoder error path.
    broken = {"name": "invalid.mp4", "mimeType": "video/mp4", "buffer": b"\0\0\0\x10ftypisom\0\0\0\0"}
    for accept in (False, True):
        with page.expect_event("dialog") as prompt:
            page.once("dialog", lambda d: d.accept() if accept else d.dismiss())
            page.set_input_files("#vs-source-file", broken)
        assert prompt.value.type == "confirm" and "공개 사용 권한" in prompt.value.message
        if accept:
            expect(status).to_contain_text("재생 가능한 MP4", timeout=16000)
        else:
            expect(status).to_be_empty()
        expect(page.locator("#vs-trim")).to_be_hidden()
        expect(page.locator("#vs-test")).to_be_enabled()
        expect(caption).to_have_value("공개 시험 자막")


def check_desktop(page):
    studio = page.locator("#video-studio")
    launch = page.locator("#open-video-studio")
    expect(studio).to_have_accessible_name("Video Studio")
    page.keyboard.press("Escape")
    expect(launch).to_be_focused()
    page.click("#open-project-chat")
    draft = "영상 제작 화면을 닫아도 남아 있어야 하는 초안"
    page.fill("#team-request", draft)
    launch.click()
    expect(page.locator("#vs-test")).to_be_enabled()
    check_inputs(page)
    page.press("#vs-seek", "End")
    expect(page.locator('[data-scene="5"]')).to_have_attribute("aria-current", "true")
    expect(page.locator("#vs-footage")).to_be_hidden()
    page.click('[data-scene="0"]')
    expect(page.locator("#vs-caption")).to_have_value("공개 시험 자막")

    # A same-tick second event also exercises the job guard independently of disabled controls.
    page.evaluate("""() => {
        document.querySelector('#vs-test').click()
        document.querySelector('#vs-full').dispatchEvent(new MouseEvent('click'))
    }""")
    expect(page.locator("#vs-stop")).to_be_visible()
    for button in ("close", "play", "save", "test", "full", "caption", "add"):
        expect(page.locator("#vs-" + button)).to_be_disabled()
    page.keyboard.press("Escape")
    expect(studio).to_be_visible()
    page.click("#vs-stop")
    expect(page.locator("#vs-status")).to_contain_text("취소")
    expect(page.locator("#vs-runs details")).to_have_count(1)
    expect(page.locator("#vs-runs [download$='.mp4']")).to_have_count(0)
    log = download_json(page, '#vs-runs [download="record.json"]')
    assert log["test"] and log["status"] == "cancelled" and log["stages"][-1]["status"] == "failed"
    expect(page.locator("#vs-full")).to_be_enabled()
    page.click("#vs-edit-tab")
    expect(page.locator("#vs-caption")).to_be_editable()
    page.click("#vs-close")
    expect(launch).to_be_focused()
    expect(page.locator("#team-request")).to_have_value(draft)
    assert not page.evaluate("Object.keys(localStorage).some(k => k.startsWith('offis-task:'))")


def check_preview(page):
    expect(page.locator("#vs-status")).to_contain_text("H.264")
    for button in ("test", "full"):
        expect(page.locator("#vs-" + button)).to_be_disabled()
    page.click("#vs-play")
    page.wait_for_function("document.querySelector('#vs-seek').valueAsNumber > 0.2")
    page.click("#vs-play")
    expect(page.locator("#vs-play")).to_have_accessible_name("재생")
    page.click('[data-scene="4"]')
    expect(page.locator("#vs-seek")).to_have_attribute("aria-valuetext", "01:00 · 드론축구 시뮬레이터")
    expect(page.locator("#vs-save")).to_be_enabled()


def check_trim(page):
    # Two flat colors make an incorrect old frame directly observable after fast scrubbing.
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "colors.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=red:s=320x180:r=24:d=3",
                        "-f", "lavfi", "-i", "color=blue:s=320x180:r=24:d=5",
                        "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0", "-c:v", "libx264",
                        "-an", str(path)], check=True, timeout=30)
        page.fill("#vs-seconds", "5")
        page.once("dialog", lambda d: d.accept())
        page.set_input_files("#vs-source-file", path)
        start = page.locator("#vs-start")
        expect(start).to_be_visible(timeout=16000)
        for bad in ("4", "", "-1", "0.15"):
            start.fill(bad)
            page.click('[data-scene="2"]')
            expect(page.locator('[data-scene="0"]')).to_have_attribute("aria-current", "true")
            page.fill("#vs-caption", "검사용 색상 화면")
            expect(start).to_have_value(bad)
            page.click("#vs-test")
            expect(page.locator("#vs-status")).to_contain_text("시작 시각")
            expect(page.locator("#vs-running")).to_be_hidden()
        start.fill("0")
        page.evaluate("""() => {
            const seek = document.querySelector('#vs-seek')
            for (const value of [1, 0.2, 4]) {
                seek.value = value
                seek.dispatchEvent(new Event('input'))
            }
        }""")
        page.wait_for_function("""() => document.querySelector('#vs-canvas')
            .getContext('2d').getImageData(640, 320, 1, 1).data[2] > 220""")
        page.click('[data-scene="0"]')
        start.fill("3")
        page.wait_for_function("""() => document.querySelector('[data-scene="0"] canvas')
            .getContext('2d').getImageData(110, 62, 1, 1).data[2] > 220""")
        page.click('[data-scene="1"]')
        page.click('[data-scene="0"]')
        expect(start).to_have_value("3")
        page.click("#vs-remove")
        expect(page.locator("#vs-kind")).to_have_text("모의 소재")


def check_mobile(page):
    # The filmstrip may scroll horizontally. The dialog and its other panels must fit.
    for selector in ("#video-studio", ".vs-header", ".vs-work", ".vs-side", "#vs-edit", ".vs-export"):
        assert page.locator(selector).evaluate("el => el.scrollWidth <= el.clientWidth + 1"), selector
    page.click('[data-scene="5"]')
    expect(page.locator("#vs-footage")).to_be_hidden()
    page.click('[data-scene="0"]')
    for button in ("load", "save", "play", "plus", "add", "test", "full", "close"):
        # Trial click verifies that a pointer can reach the control without rendering or saving.
        page.locator("#vs-" + button).click(trial=True)
    page.click("#vs-close")
    expect(page.locator("#open-video-studio")).to_be_focused()


def run(port):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--enable-unsafe-swiftshader"])
        try:
            for check, width, height in [(check_desktop, 1280, 800), (check_trim, 1280, 800),
                                         (check_preview, 1280, 800),
                                         (check_mobile, 390, 844), (check_mobile, 320, 660)]:
                page, errors = open_studio(browser, port, width, height, no_encoder=check == check_preview)
                try:
                    page.set_default_timeout(8000)
                    check(page)
                    assert not errors, errors
                    print(f"PASS {check.__name__} {width}x{height}", flush=True)
                finally:
                    page.context.close()
        finally:
            browser.close()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O so the checks remain enabled")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", nargs="?", type=int, default=4173)
    run(parser.parse_args().port)
