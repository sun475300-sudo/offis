"""Test the local held-request inbox with Python Playwright and Chromium.

    python scripts/check-held-requests.py [3000|4173]

Each case gets a fresh browser context. The provider transport is mocked.
"""
from datetime import datetime, timedelta, timezone
import shutil
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


HELD = "offis-held:"
TASK = "offis-task:"
ITEM = ".held-item[data-held-id]"
RUN = '[data-held-action="run"]'
SUNWOO = '.team-rail [data-employee="sunwoo"]'


def records(page, prefix):
    return page.evaluate("""prefix => Object.keys(localStorage)
        .filter(key => key.startsWith(prefix)).map(key => JSON.parse(localStorage[key]))""", prefix)


def hold(page, prompt, reminder=None):
    page.fill("#team-request", prompt)
    page.locator("#hold-request").press("Enter")
    expect(page.locator("#held-prompt")).to_have_value(prompt)
    if reminder:
        page.fill("#held-remind-at", reminder.strftime("%Y-%m-%dT%H:%M"))
    assert not records(page, HELD) and not records(page, TASK)
    page.click("#held-save")
    expect(page.locator("#held-dialog")).to_be_hidden()
    saved = records(page, HELD)
    assert len(saved) == 1 and not records(page, TASK)
    return saved


def check_mobile(page, calls, _):
    now = datetime(2030, 5, 14, 9, tzinfo=timezone.utc)
    page.clock.set_fixed_time(now)
    page.click("#open-project-chat")
    goal = "동네 가게의 영업시간과 메뉴를 보여주는 웹사이트를 만들어 줘."
    saved = hold(page, goal, now + timedelta(minutes=5))
    page.click("#show-office")
    page.click("#open-held-requests")
    expect(page.locator(ITEM)).to_contain_text(goal)
    expect(page.locator(f"{ITEM}[data-due=true]")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(page.locator("#held-dialog")).to_be_hidden()

    # Move only the browser's wall clock. No reminder should dispatch a task.
    page.clock.set_fixed_time(now + timedelta(minutes=10))
    page.reload(wait_until="domcontentloaded")
    page.click("#open-held-requests")
    expect(page.locator(f"{ITEM}[data-due=true]")).to_have_count(1)
    assert records(page, HELD) == saved and not records(page, TASK)
    page.click("#held-close")

    # An unrelated direct submission must not consume or rewrite the team draft.
    page.click(SUNWOO)
    page.fill("#team-request", "오후 회의 준비 목록")
    page.click("#team-send")
    expect(page.locator('#team-history [data-status="completed"]')).to_have_count(1)
    assert records(page, HELD) == saved and len(records(page, TASK)) == 1
    page.click("#show-office")
    page.click("#open-held-requests")
    page.locator(RUN).click()
    expect(page.locator('.project-thread [data-phase="final"][data-status="completed"]')).to_have_count(1)
    projects = [t for t in records(page, TASK) if t.get("project")]
    assert len(projects) == 6 and len({t["project"]["id"] for t in projects}) == 1
    assert all(t["executionMode"] == "demo" and t["status"] == "completed" for t in projects)
    assert {(t["project"]["phase"], t["assignedAgentId"]) for t in projects} == {
        ("plan", "sunwoo"), ("work", "ds-1"), ("work", "ds-3"), ("work", "fe-1"),
        ("review", "qa-3"), ("final", "pm-1"),
    }
    assert not records(page, HELD) and not calls
    # The frozen clock gives every step the same timestamp. A held plan has
    # a different ID format but must still appear first after a reload.
    page.reload(wait_until="domcontentloaded")
    page.click("#open-project-chat")
    phases = page.locator(".project-thread [data-phase]").evaluate_all("els => els.map(el => el.dataset.phase)")
    assert phases == ["plan", "work", "work", "work", "review", "final"], phases
    assert not calls


def check_video_commands(page, calls, _):
    # A saved text instruction must not turn into a model call or a Studio launch.
    page.click("#open-project-chat")
    saved = hold(page, "다음 주 회의 준비")
    page.fill("#team-request", "/홍보영상")
    page.click("#hold-request")
    for command in ("/홍보영상", "/자동영상 15초"):
        page.fill("#held-prompt", command)
        page.click("#held-save")
        expect(page.locator("#held-error")).to_contain_text("전체 채팅에서 직접")
    page.click("#held-close")
    assert records(page, HELD) == saved
    # Simulate a request saved before the Studio commands existed.
    page.evaluate("""() => localStorage.setItem('offis-held:video', JSON.stringify({
        id:'video', createdAt:Date.now(), mode:'demo', prompt:'/자동영상 15초'
    }))""")
    before = records(page, HELD)
    page.click("#show-office")
    page.click("#open-held-requests")
    page.locator('[data-held-id="video"] ' + RUN).click()
    expect(page.locator("#held-error")).to_contain_text("전체 채팅에서 직접")
    assert records(page, HELD) == before and not records(page, TASK) and not calls
    expect(page.locator("#video-studio[open]")).to_have_count(0)


def check_handoff(page, calls, _):
    # In an isolated browser profile, save only the selected direct result for
    # the team. Reopening the dialog and reloading must not submit anything.
    page.click(SUNWOO)
    original = "책방 웹사이트에 넣을 영업시간 09:00-18:00"
    page.fill("#team-request", original)
    page.click("#team-send")
    expect(page.locator("[data-handoff]")).to_have_count(1)
    source, = records(page, TASK)
    page.locator("[data-handoff]").press("Enter")
    expect(page.locator("#project-revision")).to_contain_text(original)
    expect(page.locator("#team-request")).to_be_focused()
    assert records(page, TASK) == [source]
    goal = "이 내용을 담은 웹사이트를 만들어 줘."
    page.fill("#team-request", goal)
    page.click("#hold-request")
    expect(page.locator(".held-source")).to_contain_text(original)
    page.fill("#held-prompt", "  ")
    page.click("#held-save")
    expect(page.locator("#held-error")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#team-request")).to_have_value(goal)
    page.click("#hold-request")
    page.click("#held-save")
    expect(page.locator("#held-dialog")).to_be_hidden()
    saved, = records(page, HELD)
    assert saved["sourceId"] == source["id"] and saved["prompt"] == goal
    page.reload(wait_until="domcontentloaded")
    page.click("#open-dashboard")
    page.once("dialog", lambda dialog: dialog.accept())
    page.click("#btn-clear-tasks")
    expect(page.locator("#task-request-message")).to_contain_text("대기 중인 지시")
    assert records(page, TASK) == [source]
    page.click("#back-office")
    page.click("#open-held-requests")
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.click('[data-held-action="remove"]')
    assert records(page, HELD) == [saved]
    expect(page.locator(".held-recipient")).to_contain_text("선우 → 전체 채팅")
    page.locator(".held-source summary").click()
    expect(page.locator(".held-source")).to_contain_text(source["output"])
    page.locator(".held-source summary").click()
    assert page.eval_on_selector("#held-dialog", "el => el.scrollWidth <= el.clientWidth")
    page.locator(RUN).press("Enter")
    expect(page.locator('.project-thread [data-phase="final"][data-status="completed"]')).to_have_count(1)
    expect(page.locator(".project-heading")).to_contain_text("개인 업무 인계")
    expect(page.locator(".project-source").first).to_contain_text(original)
    tasks = records(page, TASK)
    assert len(tasks) == 7 and all(t["project"]["sourceId"] == source["id"] for t in tasks if t.get("project"))
    assert not records(page, HELD) and not calls
    assert page.eval_on_selector("#team-office", "el => el.scrollWidth <= el.clientWidth")


def check_storage_guard(page, calls, _):
    page.click(SUNWOO)
    saved = hold(page, "계약서 검토용 질문 정리")
    page.click("#open-held-requests")
    # Simulate a full disk for the receipt only, without filling a real profile.
    page.evaluate("""() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key.startsWith('offis-task:')) throw new DOMException('quota', 'QuotaExceededError');
            return set.call(this, key, value);
        };
    }""")
    page.click(RUN)
    expect(page.locator("#held-error")).to_contain_text("저장 공간")
    assert records(page, HELD) == saved and not records(page, TASK) and not calls
    page.reload(wait_until="domcontentloaded")
    page.click("#open-held-requests")
    page.click(RUN)
    expect(page.locator("[data-handoff]")).to_have_count(1)
    source, = records(page, TASK)
    page.click("[data-handoff]")
    page.fill("#team-request", "인계 후 체크리스트 만들기")
    page.click("#hold-request")
    page.click("#held-save")
    saved, = records(page, HELD)
    # A source removed outside the app must never silently become a new goal.
    page.evaluate("key => localStorage.removeItem(key)", TASK + source["id"])
    page.reload(wait_until="domcontentloaded")
    page.click("#open-held-requests")
    expect(page.locator(RUN)).to_be_disabled()
    expect(page.locator(".held-mismatch")).to_contain_text("이전 결과")
    assert records(page, HELD) == [saved] and not records(page, TASK) and not calls


def live_mode(page):
    page.click("#open-dashboard")
    expect(page.locator('#execution-mode option[value="live"]')).to_be_enabled()
    page.select_option("#execution-mode", "live")
    page.click("#back-office")


def check_race(page, calls, pending):
    live_mode(page)
    page.click(SUNWOO)
    prompt = "내일 오전 회의와 견적 회신의 순서를 정리해 줘."
    saved = hold(page, prompt)
    page.click("#show-office")
    page.click("#open-held-requests")

    # A new tab starts in demo mode and must not silently send saved live work.
    with page.expect_popup() as opened:
        page.evaluate("() => { window.peer = window.open(location.href); }")
    peer = opened.value
    # A popup exposes static HTML while the app bundle is still initializing.
    expect(peer.locator("#open-held-requests")).to_have_attribute("aria-label", "대기함 1건")
    peer.click("#open-held-requests")
    expect(peer.locator(RUN)).to_be_disabled()
    expect(peer.locator(".held-mismatch")).to_be_visible()
    peer.click("#held-close")
    live_mode(peer)
    peer.click("#open-held-requests")
    for tab in (page, peer):
        expect(tab.locator(RUN)).to_be_enabled()

    page.once("dialog", lambda dialog: dialog.dismiss())
    page.locator(RUN).click()
    assert records(page, HELD) == saved and not calls
    approvals = []

    def confirm(dialog):
        if dialog.type == "confirm" and "실제 AI" in dialog.message and "비용" in dialog.message:
            approvals.append(dialog.message)
            dialog.accept()
        else:
            dialog.dismiss()

    for tab in (page, peer):
        tab.on("dialog", confirm)

    # Both tabs activate their own real buttons in the same JS turn, before
    # asynchronous storage notifications can remove the second tab's control.
    page.evaluate("""selector => {
        const first = document.querySelector(selector);
        const second = window.peer.document.querySelector(selector);
        first.click();
        second.click();
    }""", RUN)
    page.wait_for_function("""() => Object.keys(localStorage).some(key =>
        key.startsWith('offis-task:') && JSON.parse(localStorage[key]).status === 'in_progress')""")
    expect(page.locator(ITEM)).to_have_count(0)
    expect(peer.locator(ITEM)).to_have_count(0)
    assert approvals and len(pending) == len(calls) == len(records(page, TASK)) == 1
    assert prompt in calls[0]["prompt"] and "선우" in calls[0]["systemPrompt"]
    route = pending.pop()
    owner = route.request.frame.page
    observer = peer if owner == page else page
    if observer.locator("#held-dialog").is_visible():
        observer.click("#held-close")
    observer.click(SUNWOO)
    running = observer.locator('#team-history [data-status="in_progress"]')
    expect(running).to_have_count(1)
    expect(running.locator("button:enabled")).to_have_count(0)

    # Deliver the error only once both tabs show the same active request.
    expect(owner.locator('#team-history [data-status="in_progress"]')).to_have_count(1)
    route.fulfill(status=503, json={"error": "Simulated failure"})
    for tab in (owner, observer):
        expect(tab.locator('#team-history [data-status="failed"]')).to_contain_text("503")
    # Both peers see the same failure. Only one retry can take ownership.
    page.evaluate("""() => {
        const selector = '#team-history [data-status="failed"] button';
        const buttons = [document, window.peer.document].map(doc => doc.querySelector(selector));
        buttons.forEach(button => button.click());
    }""")
    for tab in (owner, observer):
        expect(tab.locator('#team-history [data-status="completed"]')).to_contain_text("RETRY_OK")
    assert len(calls) == 2 and calls[0] == calls[1]
    task, = records(page, TASK)
    assert task["requestedAgentId"] == task["assignedAgentId"] == "sunwoo"
    assert task["requestPrompt"] == prompt and not records(page, HELD)
    peer.close()


def run_case(browser, url, size, case, no_locks=False):
    context = browser.new_context(viewport=dict(zip(("width", "height"), size)), timezone_id="UTC")
    if no_locks:
        context.add_init_script("Object.defineProperty(navigator, 'locks', { value: undefined })")
    context.set_default_timeout(20000)
    context.set_default_navigation_timeout(45000)
    calls, pending, errors = [], [], []
    status = {"provider": "mock-server", "model": "stub", "configured": True}

    def intercept(route):
        target = urlsplit(route.request.url)
        if target.netloc != urlsplit(url).netloc:
            return route.abort()
        if target.path == "/api/offis/status":
            return route.fulfill(json=status)
        if target.path != "/api/offis/complete":
            return route.continue_() if route.request.method == "GET" else route.abort()
        calls.append(route.request.post_data_json)
        if case is check_race and len(calls) == 1:
            pending.append(route)
            return
        if case is check_race and len(calls) == 2:
            return route.fulfill(json={**status, "text": "RETRY_OK"})
        return route.fulfill(status=500, json={"error": "Unexpected request"})

    context.route("**/*", intercept)
    context.route_web_socket("**/*", lambda socket: None)
    context.on("page", lambda tab: tab.on("pageerror", lambda error: errors.append(str(error))))
    page = context.new_page()
    try:
        page.goto(url, wait_until="domcontentloaded")
        expect(page.locator(".office-seat")).to_have_count(8)
        case(page, calls, pending)
        assert not errors and not pending, errors
        backend = "IndexedDB" if no_locks else "Web Locks"
        print(f"{case.__name__} {size} {backend} passed", flush=True)
    finally:
        context.close()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O so the checks remain enabled")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
    expect.set_options(timeout=15000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"])
        for size, case in [((390, 844), check_video_commands), ((390, 844), check_mobile), ((340, 740), check_handoff),
                           ((375, 812), check_storage_guard), ((1174, 704), check_race)]:
            run_case(browser, f"http://127.0.0.1:{port}", size, case)
        run_case(browser, f"http://127.0.0.1:{port}", (1174, 704), check_race, no_locks=True)
        browser.close()
