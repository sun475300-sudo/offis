"""Check the existing local Offis server with Python Playwright and Chromium.

    python scripts/check-project-chat.py [3000|4173]

Disposable browser contexts. All AI routes are intercepted locally.
"""
import json
import shutil
import sys
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


THREAD = ".project-thread[data-project-id]"
FINAL = '[data-phase="final"][data-status="completed"]'
PLAN = {
    "brief": "동네 가게 소개 사이트 제작",
    "steps": [
        {"agentId": "research", "task": "공개할 자료 정리", "after": []},
        {"agentId": "ds-1", "task": "첫 화면 디자인 정리", "after": []},
        {"agentId": "fe-1", "task": "두 결과를 합쳐 화면 작성", "after": [1, 2]},
    ],
}


def records(page):
    return page.evaluate("""() => Object.keys(localStorage)
        .filter(key => key.startsWith('offis-task:'))
        .map(key => JSON.parse(localStorage[key]))
        .filter(task => task.project)""")


def reload_projects(page):
    page.reload(wait_until="domcontentloaded")
    page.click("#open-project-chat")


def check_mobile(page, calls):
    page.click("#open-project-chat")
    expect(page.locator("#team-mode")).to_contain_text("시뮬레이션")
    page.click("#team-example")
    assert page.input_value("#team-request").strip()
    page.fill("#team-request", "동네 식당의 메뉴와 영업시간을 소개하는 반응형 웹사이트를 만들어 줘.")
    page.click("#team-send")
    first = page.locator(THREAD)
    expect(first.locator(FINAL)).to_have_count(1)
    preview = first.locator("iframe.project-preview")
    expect(preview).to_have_attribute("sandbox", "")
    assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth")
    with page.expect_download() as downloaded:
        first.locator('[data-project-action="html"]').click()
    sample = downloaded.value.path().read_text(encoding="utf-8")
    assert "<!doctype html>" in sample and "오늘의 메뉴" in sample and "<script" not in sample
    first.locator('[data-project-action="plan"]').click()
    expect(first.locator('[data-phase="plan"] .project-output')).to_be_visible()
    first_id = first.get_attribute("data-project-id")
    tasks = records(page)
    assert first_id and {t["project"]["id"] for t in tasks} == {first_id}
    assert {t["project"]["phase"] for t in tasks} == {"plan", "work", "review", "final"}
    assert {t["assignedAgentId"] for t in tasks if t["project"]["phase"] == "work"} == {"ds-1", "ds-3", "fe-1"}
    assert all(t["status"] == "completed" and t["executionMode"] == "demo" for t in tasks)
    assert not calls

    first.get_by_role("button", name="이어서 수정").click()
    expect(page.locator("#project-revision")).to_be_visible()
    page.fill("#team-request", "첫 화면에 영업시간을 추가해 줘.")
    page.press("#team-request", "Enter")
    expect(page.locator(f"{THREAD} {FINAL}")).to_have_count(2)
    projects = [task["project"] for task in records(page)]
    new_ids = {p["id"] for p in projects} - {first_id}
    assert len(new_ids) == 1
    assert any(p["id"] in new_ids and p.get("sourceId") == first_id for p in projects)
    reload_projects(page)
    expect(page.locator(THREAD)).to_have_count(2)
    expect(page.locator(f"{THREAD} {FINAL}")).to_have_count(2)
    assert not calls


def check_live_mock(page, calls):
    page.click("#open-dashboard")
    expect(page.locator('#execution-mode option[value="live"]')).to_be_enabled()
    page.select_option("#execution-mode", "live")
    page.click("#back-office")
    page.click("#open-project-chat")
    expect(page.locator("#team-mode")).to_contain_text("실제 AI")
    goal = "동네 가게의 영업시간과 메뉴를 보여주는 웹사이트를 만들어 줘."
    page.fill("#team-request", goal)
    page.click("#team-send")

    # The stub releases neither independent work request until both arrive.
    # It fails only the dependent work, so no review should have been sent.
    thread = page.locator(THREAD)
    failed = thread.locator('[data-phase="work"][data-status="failed"]')
    expect(failed).to_have_count(1)
    assert len(calls) == 4 and goal in calls[0]["prompt"]
    assert "RESULT_A" in calls[3]["prompt"] and "RESULT_B" in calls[3]["prompt"]
    original_ids = {task["id"] for task in records(page)}
    retry = thread.locator('[data-project-action="retry"]')
    retry.evaluate("(button) => { button.click(); button.click(); }")
    expect(thread.locator(FINAL)).to_contain_text("FINAL_OK")
    assert len(calls) == 7, "retry must not repeat the plan or successful work"
    assert all(token in calls[4]["prompt"] for token in ("RESULT_A", "RESULT_B"))
    assert all(token in calls[5]["prompt"] for token in ("RESULT_A", "RESULT_B", "RESULT_C"))
    assert all(token in calls[6]["prompt"] for token in ("RESULT_A", "RESULT_B", "RESULT_C", "REVIEW_OK"))

    tasks = records(page)
    assert len(tasks) == 6 and original_ids <= {t["id"] for t in tasks}
    assert all(t["status"] == "completed" and t["executionMode"] == "live" for t in tasks)
    assert {(t["project"]["phase"], t["assignedAgentId"]) for t in tasks} == {
        ("plan", "sunwoo"), ("work", "research"), ("work", "ds-1"), ("work", "fe-1"),
        ("review", "qa-3"), ("final", "pm-1"),
    }
    retried = next(t for t in tasks if t["assignedAgentId"] == "fe-1")
    events = [item["type"] for item in retried["history"]]
    assert events.count("failed") == 1 and events.count("retried") == 1
    reload_projects(page)
    expect(thread).to_have_count(1)
    expect(thread.locator(FINAL)).to_contain_text("FINAL_OK")
    assert len(calls) == 7 and len(records(page)) == 6
    expect(thread.locator('iframe')).to_have_count(0)
    expect(thread.locator('[data-project-action="html"]')).to_have_count(0)


def run_case(browser, url, size, case):
    # Use a fresh context. Playwright's service worker blocker injects a script
    # into opaque-origin sandboxed iframes that cannot read navigator.serviceWorker.
    context = browser.new_context(viewport=dict(zip(("width", "height"), size)))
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
        index = len(calls)
        if case is check_mobile or index > 7:
            return route.fulfill(status=500, json={"error": "Unexpected call"})
        if index == 1:
            return route.fulfill(json={**status, "text": json.dumps(PLAN, ensure_ascii=False)})
        if index == 2:
            pending.append(route)
            return
        if index == 3:
            pending.pop().fulfill(json={**status, "text": "RESULT_A"})
            return route.fulfill(json={**status, "text": "RESULT_B"})
        if index == 4:
            return route.fulfill(status=503, json={"error": "Simulated failure"})
        return route.fulfill(json={**status, "text": {5: "RESULT_C", 6: "REVIEW_OK", 7: "FINAL_OK"}[index]})

    context.route("**/*", intercept)
    context.route_web_socket("**/*", lambda socket: None)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(20000)
    page.set_default_navigation_timeout(45000)
    try:
        page.goto(url, wait_until="domcontentloaded")
        expect(page.locator(".office-seat")).to_have_count(8)
        case(page, calls)
        assert not errors and not pending, errors
        print(f"{case.__name__} {size} passed", flush=True)
    finally:
        context.close()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O so the checks remain enabled")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
    expect.set_options(timeout=15000)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"])
        for size, case in [((390, 844), check_mobile), ((1174, 704), check_live_mock)]:
            run_case(browser, f"http://127.0.0.1:{port}", size, case)
        browser.close()
