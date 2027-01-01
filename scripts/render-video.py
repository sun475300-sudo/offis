"""Exercise Offis's real studio UI on loopback and save its local downloads.

python scripts/render-video.py ./out/short --port 4173 --test
python scripts/render-video.py ./out/full --port 4173 [--board storyboard.json]
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright


def open_studio(browser, port, width=1280, height=800, no_encoder=False):
    context = browser.new_context(viewport={"width":width, "height":height}, locale="ko-KR",
                                  service_workers="block", accept_downloads=True)
    errors = []
    def intercept(route):
        r = route.request
        target = urlsplit(r.url)
        if target.netloc != f"127.0.0.1:{port}" or r.method != "GET":
            errors.append("Non-local or write request blocked")
            return route.abort()
        if target.path == "/api/offis/status":
            return route.fulfill(json={"configured":False,"provider":None,"model":None})
        if target.path == "/api/offis/lab":
            # The dashboard requests this on startup. Keep local Lab history out of renders.
            return route.fulfill(json={"available": False, "reason": "not-configured"})
        if target.path.startswith("/api/"):
            errors.append("Unexpected API request")
            return route.abort()
        route.continue_()
    context.route("**/*", intercept)
    context.route_web_socket("**/*", lambda ws: None)
    if no_encoder:
        context.add_init_script("Object.defineProperty(window,'VideoEncoder',{ value: undefined })")
    page = context.new_page()
    page.on("pageerror", lambda _: errors.append("Browser error"))
    page.goto(f"http://127.0.0.1:{port}/", wait_until="domcontentloaded")
    page.click("#open-video-studio")
    expect(page.locator("#video-studio")).to_be_visible(timeout=15000)
    return page, errors


def save(page, locator, path):
    with page.expect_download() as download:
        locator.click()
    download.value.save_as(path)


def read_board(page, path=None):
    with page.expect_download() as event:
        page.click("#vs-save")
    if path:
        event.value.save_as(path)
    return json.loads(event.value.path().read_text(encoding="utf8"))


def render(browser, args):
    page, errors = open_studio(browser, args.port)
    try:
        # Only the provided local files and the explicitly requested output are approved.
        page.on("dialog", lambda dialog: dialog.accept())
        page.wait_for_selector("#video-studio[data-encoder]")
        if args.board:
            source = json.loads(args.board.read_text(encoding="utf8"))
            if args.showreel and (source.get("format") != "offis-storyboard-v2" or source.get("wide") is not True):
                raise ValueError("--showreel requires a wide v2 board or no --board. Classic edits cannot be replaced.")
            with page.expect_event("dialog", timeout=8000) as pending:
                page.set_input_files("#vs-import", args.board)
            if pending.value.type != "confirm":
                raise RuntimeError("Storyboard confirmation missing")
            expect(page.locator("#vs-save")).to_be_enabled()
            imported = read_board(page)
            legacy = source["format"] == "offis-storyboard-v1"
            if (imported["shots"] != source["shots"] if legacy else imported != source):
                raise ValueError("Storyboard import failed or was normalized. Review the saved file.")
        else:
            imported = None

        intro = page.locator('#vs-strip [data-scene="6"]')
        if args.showreel and not imported:
            page.click("#vs-preset")
        if args.showreel or (imported and imported["wide"]):
            expect(intro).to_be_visible()
        wide = intro.is_visible()
        showreel = wide and not args.test
        tags = ["mock"]*5 + ["replay"] + (["title", "title"] if showreel else [])
        required = {b["index"]: b for b in (imported or {}).get("bindings", [])}
        starts = {int(n): t for n, t in args.trim}
        if len(starts) != len(args.trim):
            raise ValueError("Duplicate trim")
        bindings = {}
        for number, kind, path in args.approved_mp4:
            position = int(number) - 1
            if position not in range(5) or position in bindings or kind not in ("module","demo","recording","mock","still"):
                raise ValueError("Use a unique scene 1..5 and a supported source label")
            restored = required.get(position)
            value = starts.pop(position + 1, None)
            if kind == "still" and value is not None:
                raise ValueError("Still images cannot be trimmed")
            start = float(value) if value is not None else (restored["start"] if restored else 0)
            with Path(path).open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            binding = dict(index=position, kind=kind, start=start, digest=digest)
            if restored and restored != binding:
                raise ValueError(f"Scene {number}: source checksum, label or trim differs from saved binding")
            page.click(f'#vs-strip [data-scene="{position}"]')
            page.set_input_files("#vs-source-file", path)
            expect(page.locator("#vs-add")).to_be_enabled(timeout=30000)
            expect(page.locator("#vs-remove")).to_be_visible()
            if kind == "still":
                expect(page.locator("#vs-kind")).to_have_text("시연 이미지 · 정지 화면")
                expect(page.locator("#vs-trim")).to_be_hidden()
            else:
                expect(page.locator("#vs-category")).to_be_visible()
                if restored:
                    expect(page.locator("#vs-category")).to_have_value(kind)
                else:
                    page.select_option("#vs-category", kind)
                    if value is not None:
                        page.fill("#vs-start", value)
                if not page.locator("#vs-start").evaluate("(e,t) => e.validity.valid && e.valueAsNumber === t", start):
                    raise ValueError(f"Scene {number}: invalid or unrestored trim")
            tags[position] = kind
            bindings[position] = binding
        if starts or required.keys() - bindings.keys():
            raise ValueError("Provide the approved source for every trim and saved binding")
        page.click('#vs-strip [data-scene="0"]')
        expect(page.locator('#vs-strip [data-scene="0"]')).to_have_attribute("aria-current", "true")
        action = "#vs-test" if args.test else "#vs-full"
        if page.locator(action).is_disabled():
            raise RuntimeError(page.inner_text("#vs-status") or page.inner_text("#vs-spec"))
        folder = args.output
        folder.mkdir(parents=True, exist_ok=False)
        board = read_board(page, folder / "storyboard.json")
        if (board["format"] != "offis-storyboard-v2" or board["wide"] != wide
                or board["bindings"] != [bindings[i] for i in sorted(bindings)]):
            raise ValueError("Saved storyboard does not match the requested sources")
        if imported and (imported["wide"] != wide or imported["shots"] != board["shots"]
                         or imported["id"] != board["id"]):
            raise ValueError("Project changed while linking files")
        page.screenshot(path=folder / "editor.png")
        page.click(action)
        print("Local render started", flush=True)
        page.wait_for_function("() => document.querySelector('#vs-running').hidden", timeout=1800000)
        if page.locator('[download="portfolio.mp4"]').count() != 1:
            raise RuntimeError(page.inner_text("#vs-status") + " " + page.inner_text("#vs-runs"))
        page.screenshot(path=folder / "render.png")
        names = ["portfolio.mp4", "record.json", "activity.json"] + [f"clip-{i:02d}.mp4" for i in range(1,7)]
        if showreel:
            names += ["opening.mp4", "ending.mp4"]
        for name in names:
            save(page, page.locator(f'a[download="{name}"]'), folder / name)
        log = json.loads((folder / "record.json").read_text(encoding="utf8"))
        expected_format = "offis-video-log-v2" if showreel else "offis-video-log-v1"
        if (log["format"] != expected_format or log["status"] != "completed" or log["test"] != args.test
                or log["sources"] != tags or errors):
            raise RuntimeError("Unexpected render state or blocked request")
        print(f"MP4 saved: {sum(log['seconds'])}s, {log['stages'][-1]['frames']} frames, "
              f"{log['stages'][-1]['bytes']} bytes. AI and external requests: 0")
    finally:
        page.context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path,help="Path to a new output directory")
    parser.add_argument("--port",type=int,default=4173)
    parser.add_argument("--test",action="store_true",help="Render a 15-second cut")
    parser.add_argument("--showreel", action="store_true", help="Select the 1080p showreel preset before linking")
    parser.add_argument("--board",type=Path,help="Load an exported storyboard")
    parser.add_argument("--approved-mp4", action="append", nargs=3, default=[],
                        metavar=("SCENE", "KIND", "FILE"),
                        help="Attach approved local media. Kind = module/demo/recording/mock/still")
    parser.add_argument("--trim", action="append", nargs=2, default=[], metavar=("SCENE", "SECONDS"),
                        help="Start of the approved source segment, in 0.1s increments")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"])
        render(browser,args)
        browser.close()
