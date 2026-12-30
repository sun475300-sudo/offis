"""Render one checkpoint with the installed Offis canvas / WebCodecs pipeline."""
from argparse import ArgumentParser
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright

DIST = Path(__file__).resolve().parents[2] / "dist"
ORIGIN = "http://127.0.0.1:4100/"  # virtual origin, fulfilled in process


def render(index, full, live, inputs, output):
    allowed = {"auto.html": DIST / "auto.html"}
    allowed.update({"assets/" + f.name: f for f in (DIST / "assets").glob("*.js")})

    def intercept(route):
        request = route.request
        path = allowed.get(request.url.removeprefix(ORIGIN))
        if not request.url.startswith(ORIGIN) or request.method != "GET" or not path:
            return route.abort()
        return route.fulfill(path=path, content_type=(
            "text/javascript" if path.suffix == ".js" else "text/html; charset=utf-8"))

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=[
            "--disable-background-networking", "--disable-component-update", "--no-first-run",
            "--mute-audio", "--host-resolver-rules=MAP * ~NOTFOUND"])
        context = browser.new_context(service_workers="block", locale="ko-KR", accept_downloads=True)
        context.route("**/*", intercept)
        context.route_web_socket("**/*", lambda ws: ws.close())
        page = context.new_page()
        page.goto(ORIGIN + "auto.html")
        if inputs:
            page.locator("#source").set_input_files(inputs)
        with page.expect_download(timeout=230000) as download:
            page.evaluate("options => window.render(options)", dict(index=index, full=full, live=live))
        download.value.save_as(output)
        browser.close()


if __name__ == "__main__":
    cli = ArgumentParser()
    cli.add_argument("index", type=int)
    cli.add_argument("output", type=Path)
    cli.add_argument("inputs", type=Path, nargs="*")
    cli.add_argument("--full", action="store_true")
    cli.add_argument("--live", action="store_true")
    render(**vars(cli.parse_args()))
