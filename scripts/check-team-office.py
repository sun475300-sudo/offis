"""Run with Python Playwright and system Chromium against a running local Offis.

    python scripts/check-team-office.py [3000|4173]

Each test uses a disposable browser context. Never forwards a provider request.
"""
import shutil
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def run_case(browser, url, size, case):
    calls, errors = [], []
    context = browser.new_context(viewport=dict(zip(("width", "height"), size)), service_workers="block")

    def intercept(route):
        request = route.request
        target = urlsplit(request.url)
        if target.netloc != urlsplit(url).netloc:
            return route.abort()
        if target.path == "/api/offis/status":
            return route.fulfill(json={"configured": True, "provider": "mock-server", "model": "stub"})
        if target.path == "/api/offis/complete":
            calls.append(request.post_data_json)
            if case in (check_queue, check_interrupted):
                # Keep the first request open until another employee finishes.
                if len(calls) == 1:
                    held.append(route)
                    return
                if len(calls) == 3:
                    return route.fulfill(status=503, json={"error": "test failure"})
            return route.fulfill(json={"provider": "mock-server", "model": "stub", "text": "테스트 응답"})
        if request.method != "GET":
            return route.abort()
        return route.continue_()

    held = []
    context.route("**/*", intercept)
    # Keep Vite hot updates from replacing the document halfway through a case.
    context.route_web_socket("**/*", lambda socket: None)
    page = context.new_page()
    page.set_default_timeout(20000)
    page.set_default_navigation_timeout(45000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto(url, wait_until="domcontentloaded")
        expect(page.locator(".office-seat")).to_have_count(8)
        case(page, calls, held)
        assert not errors, errors
        print(f"{case.__name__} {size} passed", flush=True)
    finally:
        context.close()


def check_mobile(page, calls, _):
    page.locator('.office-seat[data-agent="sunwoo"]').click()
    request = page.locator("#team-request")
    request.fill("내일 회의 준비")
    request.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    request.press("Shift+Enter")
    expect(page.locator("#team-history article")).to_have_count(0)
    request.press("Enter")
    expect(page.locator('#team-history [data-status="completed"]')).to_contain_text("선우")
    expect(page.locator("#team-mode")).to_contain_text("시뮬레이션")
    page.click("#show-office")
    page.click(".team-rail .team-directory-trigger")
    page.fill("#agent-search", "식물 관리")
    expect(page.locator(".directory-card")).to_have_count(1)
    page.press("#agent-search", "Enter")
    expect(page.locator("#team-heading")).to_contain_text("식물 관리")
    page.click("#team-example")
    page.click("#team-send")
    expect(page.locator('#team-history [data-status="completed"]')).to_have_count(1)
    page.reload(wait_until="domcontentloaded")
    page.click('[data-employee="plants"]')
    expect(page.locator('#team-history [data-status="completed"]')).to_have_count(1)
    assert not calls


def check_directory(page, calls, _):
    trigger = page.locator(".team-rail .team-directory-trigger")
    trigger.press("Enter")
    expect(page.locator(".directory-card")).to_have_count(42)
    page.fill("#agent-search", "no-match-xyz")
    expect(page.locator(".directory-empty")).to_be_visible()
    page.press("#agent-search", "Escape")
    expect(trigger).to_be_focused()

    # Exercise DOM actions for every role. Check registration immediately in
    # the same turn, before timers, animation or a response can advance it.
    ids = page.evaluate("""async () => {
      const open = () => document.querySelector('.team-rail .team-directory-trigger').click();
      open();
      const ids = Array.from(document.querySelectorAll('.directory-card'), el => el.dataset.agentId);
      for (const id of ids) {
        if (!document.querySelector('#agent-directory').open) open();
        document.querySelector('.directory-card[data-agent-id="' + id + '"]').click();
        document.querySelector('#team-example').click();
        const request = document.querySelector('#team-request').value;
        document.querySelector('#team-send').click();
        const records = Object.keys(localStorage).filter(k => k.startsWith('offis-task:'))
          .map(k => JSON.parse(localStorage[k])).filter(t => t.requestedAgentId === id);
        if (records.length !== 1 || records[0].requestPrompt !== request ||
            records[0].assignedAgentId !== id) throw Error('Assignment failed: ' + id);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      return ids;
    }""")
    assert len(set(ids)) == 42
    page.click("#show-office")
    page.click("#open-dashboard")
    completed = page.locator('.task-card[data-status="completed"]')
    expect(completed).to_have_count(42)
    page.locator("[data-task-example]:visible").last.click()
    page.click("#btn-task-submit")
    expect(completed).to_have_count(45)
    expect(page.locator(".task-card")).to_have_count(45)
    assert not calls


def enable_live_mock(page):
    page.click("#open-dashboard")
    expect(page.locator('#execution-mode option[value="live"]')).to_be_enabled()
    page.select_option("#execution-mode", "live")
    page.click("#back-office")
    page.click('[data-employee="sunwoo"]')
    expect(page.locator("#team-mode")).to_contain_text("실제 AI")


def check_interrupted(page, calls, held):
    enable_live_mock(page)
    page.fill("#team-request", "한 번만 전달")
    page.press("#team-request", "Enter")
    expect(page.locator('#team-history [data-status="in_progress"]')).to_have_count(1)
    other = page.context.new_page()
    other.goto(page.url, wait_until="domcontentloaded")
    enable_live_mock(other)
    running = other.locator('#team-history article[data-status="in_progress"]')
    expect(running).to_contain_text("다른 창")
    expect(running.get_by_role("button")).to_have_count(0)
    other.click("#show-office")
    other.click("#open-dashboard")
    expect(other.locator("#btn-clear-tasks")).to_be_disabled()
    expect(other.locator(".task-card-status")).to_contain_text("다른 창")
    assert other.evaluate("""() => Object.keys(localStorage).some(k =>
      k.startsWith('offis-task:') && JSON.parse(localStorage[k]).status === 'in_progress')""")
    other.close()
    assert len(calls) == 1
    page.reload(wait_until="domcontentloaded")
    held.pop().abort()
    page.click('[data-employee="sunwoo"]')
    failed = page.locator('#team-history [data-status="failed"]')
    # Navigation may reject fetch before unload or simply release the lock.
    # Neither gives us evidence that the server skipped the first request.
    expect(failed).to_contain_text("결과 확인 필요")
    expect(failed.locator(".task-history li").last).to_contain_text("실행 결과 확인 필요")
    failed.get_by_role("button", name="재시도").click()
    expect(page.locator("#team-message")).to_contain_text("실행 모드")
    assert len(calls) == 1
    page.click("#show-office")
    enable_live_mock(page)
    failed.get_by_role("button", name="재시도").click()
    expect(page.locator('#team-history [data-status="completed"]')).to_have_count(1)
    expect(page.locator("#team-history .task-history li")).to_have_count(8)
    assert len(calls) == 2 and calls[0] == calls[1]


def check_queue(page, calls, held):
    enable_live_mock(page)

    def send(message):
        page.fill("#team-request", message)
        page.press("#team-request", "Enter")

    send("첫 업무")
    expect(page.locator('#team-history [data-status="in_progress"]')).to_have_count(1)
    send("다음 업무")
    expect(page.locator('#team-history [data-status="pending"]')).to_have_count(1)
    page.click('[data-employee="be-1"]')
    send("다른 직원 업무")
    expect(page.locator('#team-history [data-status="completed"]')).to_contain_text("테스트 응답")
    assert len(calls) == 2
    assert "첫 업무" in calls[0]["prompt"] and "선우" in calls[0]["systemPrompt"]
    assert "다른 직원 업무" in calls[1]["prompt"] and "소프트웨어 엔지니어" in calls[1]["systemPrompt"]
    held.pop().fulfill(json={"provider": "mock-server", "model": "stub", "text": "첫 응답"})
    page.click('[data-employee="sunwoo"]')
    failed = page.locator('#team-history [data-status="failed"]')
    expect(failed).to_contain_text("503")
    # A second click in the same turn must not start another attempt.
    failed.get_by_role("button", name="재시도").evaluate("(button) => { button.click(); button.click(); }")
    expect(page.locator('#team-history [data-status="completed"]')).to_have_count(2)
    page.reload(wait_until="domcontentloaded")
    page.click('[data-employee="sunwoo"]')
    expect(page.locator('#team-history [data-status="completed"]')).to_have_count(2)
    retried = page.locator("#team-history article").last
    retried.locator(".task-history summary").click()
    expect(retried.locator(".task-history li")).to_have_count(8)
    expect(retried.locator(".task-history")).to_contain_text("재시도 접수")
    expect(retried.locator(".task-history")).to_contain_text("503")
    assert len(calls) == 4
    assert "다음 업무" in calls[2]["prompt"] and calls[2] == calls[3]


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O so the checks remain enabled")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
    expect.set_options(timeout=12000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"])
        for case in (check_interrupted, check_queue, check_directory, check_mobile):
            viewport = (390, 844) if case is check_mobile else (1174, 704)
            run_case(browser, f"http://127.0.0.1:{port}", viewport, case)
        browser.close()
