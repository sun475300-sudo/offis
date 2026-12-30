"""Chromium checks for the showreel editor. Run python scripts/check-showreel.py [preview-port]."""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import runpy
import shutil

from playwright.sync_api import expect, sync_playwright


helpers = runpy.run_path(str(Path(__file__).with_name("render-video.py")))
open_studio = helpers["open_studio"]
read_board = helpers["read_board"]
MAIN_IDS = ["sc2", "atc", "lab", "sky", "drone", "offis"]


def visible_scenes(page):
    return page.locator("#vs-strip button:visible").evaluate_all(
        "buttons => buttons.map(b => Number(b.dataset.scene))")


def replace(page, action, accept=True):
    with page.expect_event("dialog") as event:
        page.once("dialog", lambda dialog: dialog.accept() if accept else dialog.dismiss())
        action()
    assert event.value.type == "confirm"
    expect(page.locator("#vs-save")).to_be_enabled()


def import_board(page, board):
    page.set_input_files("#vs-import", {
        "name": "showreel.json", "mimeType": "application/json",
        "buffer": json.dumps(board, ensure_ascii=False).encode("utf-8")
    })


def select_wide(page):
    expect(page.locator("#vs-spec")).to_contain_text("720p · 24 fps")
    assert visible_scenes(page) == list(range(6))
    replace(page, lambda: page.click("#vs-preset"))
    expect(page.locator("#vs-spec")).to_contain_text("1080p · 30 fps")
    expect(page.locator('[data-scene="6"]')).to_have_attribute("aria-current","true")
    expect(page.locator("#vs-test")).to_contain_text("720p")
    expect(page.locator("#vs-full")).to_contain_text("90초")
    expect(page.locator("#vs-timeline-info")).to_have_text("오프닝 + 6개 장면 + 엔딩")
    assert visible_scenes(page) == [6, 0, 1, 2, 3, 4, 5, 7]


def check_titles(page):
    seek = page.locator("#vs-seek")
    expect(seek).to_have_attribute("max", "90")
    assert abs(float(seek.get_attribute("step")) * 30 - 1) < 1e-6
    for key, index, title, start, seconds in [
        ("Home", 6, "오프닝", "00:00", 4), ("End", 7, "엔딩", "01:24", 6)
    ]:
        seek.press(key)
        button = page.locator(f'[data-scene="{index}"]')
        expect(button).to_have_attribute("aria-current", "true")
        expect(button).to_have_accessible_name(f"{title} · {start}부터 {seconds}초")
        expect(page.locator("#vs-properties")).to_be_hidden()
        expect(page.locator("#vs-title-info")).to_be_visible()
        button.click()
        expect(seek).to_have_attribute("aria-valuetext", f"{start} · {title}")
        assert title in page.locator("#vs-canvas").get_attribute("aria-label")
    page.click('[data-scene="0"]')
    expect(page.locator("#vs-properties")).to_be_visible()
    expect(page.locator("#vs-elapsed")).to_have_text("00:04")
    page.fill("#vs-seconds", "17")
    expect(page.locator("#vs-length")).to_have_text("01:35")
    expect(page.locator("#vs-full")).to_contain_text("95초")
    expect(seek).to_have_attribute("max", "95")
    page.click('[data-scene="1"]')
    expect(page.locator("#vs-elapsed")).to_have_text("00:21")
    page.click('[data-scene="7"]')
    expect(page.locator("#vs-elapsed")).to_have_text("01:29")
    print("PASS 1080p/30 preset, title navigation and variable timing", flush=True)


def caption_pixels(page):
    # Read just the painted subtitle band at a stationary playhead.
    return page.locator("#vs-canvas").evaluate("""canvas => {
        const pixels = canvas.getContext('2d').getImageData(80, 628, 1130, 52).data
        let bright = 0
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 180) bright++
        return bright
    }""")


def check_cuts(page):
    page.click('[data-scene="0"]')
    caption = page.locator("#vs-caption")
    cuts = page.locator("#vs-cuts")
    original = caption.input_value()
    expect(cuts.locator("option")).to_have_count(1)
    page.click("#vs-insert")
    expect(cuts).to_have_value("1")
    text = "추가한 자막이 미리보기와 저장 파일에 표시됩니다."
    caption.fill("컷")
    short = caption_pixels(page)
    caption.fill(text)
    assert caption_pixels(page) > short, "Caption edit did not repaint the canvas"
    assert text in page.locator("#vs-canvas").get_attribute("aria-label")
    page.click("#vs-up")
    expect(cuts).to_have_value("0")
    expect(caption).to_have_value(text)
    expect(page.locator("#vs-elapsed")).to_have_text("00:04")
    cuts.select_option("1")
    expect(caption).to_have_value(original)
    cuts.select_option("0")
    page.click("#vs-down")
    expect(cuts).to_have_value("1")
    expect(caption).to_have_value(text)
    page.click("#vs-insert")
    caption.fill("삭제할 컷")
    expect(cuts.locator("option")).to_have_count(3)
    page.click("#vs-delete")
    expect(cuts.locator("option")).to_have_count(2)
    expect(caption).to_have_value(text)
    board = read_board(page)
    assert board["format"] == "offis-storyboard-v2" and board["wide"] is True
    assert [s["id"] for s in board["shots"]] == MAIN_IDS
    assert [s["seconds"] for s in board["shots"]] == [17, 12, 12, 12, 12, 20]
    assert board["shots"][0] == {"id": "sc2", "seconds": 17, "caption": original, "parts": [text]}
    print("PASS insert, edit, canvas preview, move and delete caption cuts", flush=True)
    return board


def check_projects(page, classic, edited):
    replace(page, lambda: page.click("#vs-new"), accept=False)
    assert read_board(page) == edited
    replace(page, lambda: page.click("#vs-new"))
    fresh = read_board(page)
    assert fresh["id"] not in (classic["id"], edited["id"])
    assert fresh["revision"] == 1 and not fresh["wide"] and not fresh["bindings"]
    assert fresh["shots"] == classic["shots"]
    assert visible_scenes(page) == list(range(6))
    expect(page.locator("#vs-spec")).to_contain_text("720p · 24 fps")
    expect(page.locator("#vs-cuts option")).to_have_count(1)
    replace(page, lambda: import_board(page, edited))
    assert read_board(page) == edited, "v2 round trip changed the saved project"
    expect(page.locator("#vs-spec")).to_contain_text("1080p · 30 fps")
    expect(page.locator('[data-scene="6"]')).to_have_attribute("aria-current","true")
    page.click('[data-scene="0"]')
    page.select_option("#vs-cuts", "1")
    expect(page.locator("#vs-caption")).to_have_value(edited["shots"][0]["parts"][0])
    page.fill("#vs-caption", "복원 후 다음 버전에서 수정")
    changed = read_board(page)
    assert changed["id"] == edited["id"] and changed["revision"] == edited["revision"] + 1
    invalid = deepcopy(changed)
    invalid["shots"][0], invalid["shots"][1] = invalid["shots"][1], invalid["shots"][0]
    import_board(page, invalid)
    expect(page.locator("#vs-status")).to_contain_text("장면 순서")
    assert read_board(page) == changed, "Rejected import must preserve the current version"
    replace(page, lambda: page.click("#vs-reset"))
    reset = read_board(page)
    assert reset["id"] not in (fresh["id"], changed["id"]) and reset["shots"] == classic["shots"]
    assert not reset["wide"] and not reset["bindings"]
    expect(page.locator("#vs-runs details")).to_have_count(0)
    print("PASS v2 round trip, revision, invalid order rejection, new/reset isolation", flush=True)


def check_desktop(page):
    classic = read_board(page)
    select_wide(page)
    check_titles(page)
    check_projects(page, classic, check_cuts(page))


def check_mobile(page):
    select_wide(page)
    page.click('[data-scene="0"]')
    for selector in ("#video-studio", ".vs-header", ".vs-file", ".vs-side", "#vs-parts", ".vs-presets"):
        dimensions = page.locator(selector).evaluate("el => [el.clientWidth, el.scrollWidth]")
        assert dimensions[0] > 0 and dimensions[1] <= dimensions[0] + 1, (selector, dimensions)
    for button in ("new", "load", "save", "close", "preset", "insert", "up", "down", "delete"):
        page.locator("#vs-" + button).click(trial=True)
    for index in (7, 6, 0):
        button = page.locator(f'[data-scene="{index}"]')
        button.click()
        expect(button).to_have_attribute("aria-current", "true")
    print(f"PASS mobile showreel header, cuts and titles {page.viewport_size['width']}px", flush=True)


def run(port):
    expect.set_options(timeout=30000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"),
                                     args=["--enable-unsafe-swiftshader", "--disable-background-networking"])
        try:
            for check, width, height in [(check_desktop, 1280, 800), (check_mobile, 390, 844), (check_mobile, 320, 660)]:
                page, errors = open_studio(browser, port, width, height)
                try:
                    page.set_default_timeout(30000)
                    expect(page.locator("#video-studio")).to_have_attribute("data-encoder", "ready")
                    check(page)
                    expect(page.locator("#vs-running")).to_be_hidden()
                    assert not errors, errors
                finally:
                    page.context.close()
        finally:
            browser.close()
    print("PASS local-only Chromium showreel checks, no video export", flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O so assertions remain enabled")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("port", nargs="?", type=int, default=4282)
    run(parser.parse_args().port)
