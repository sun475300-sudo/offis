import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Logger는 생성될 때 window 타이머를 쓴다.
vi.hoisted(() => { (globalThis as any).window ??= globalThis; });

import { CLIEngine } from '../core/CLIEngine';
import { EventBus } from '../core/EventBus';
import { logger } from '../core/Logger';
import { recordTaskHistory, registerToolCommands } from '../core/ToolCommands';
import { auditTrail } from '../services/AuditTrail';
import { GitHubService } from '../services/GitHubService';
import { profiler } from '../services/PerformanceProfiler';
import { rateLimiter } from '../services/RateLimiter';
import { EventType, TaskInfo } from '../types';

const PR = JSON.stringify({ number: 7, title: 't', state: 'open', user: { login: 'u' } });
const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -10,3 +10,4 @@',
  ' const x = 1;',
  '-const removed = eval("1");',
  '+const token = "abcdefgh12345678";',
  '+const ok = 2;',
  ' const y = 3;',
  '+eval(input);',
].join('\n');

const togglePerformance = vi.fn();
const toggleCharts = vi.fn();
let cli: CLIEngine;
let fetchMock: ReturnType<typeof vi.fn>;

function respond(status = 200) {
  return async (_url: string, init: { headers: Record<string, string> }) =>
    new Response(init.headers.Accept.includes('diff') ? DIFF : PR, { status });
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  auditTrail.clear();
  profiler.clear();
  logger.clear();
  rateLimiter.resetAll();
  fetchMock = vi.fn(respond());
  vi.stubGlobal('fetch', fetchMock);
  cli = new CLIEngine();
  registerToolCommands({ cliEngine: cli, gitHubService: new GitHubService() }, { togglePerformance, toggleCharts });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('/scan', () => {
  it('추가된 줄만 검사하고 변경 후 줄 번호를 표시한다', async () => {
    const { output, type } = await cli.execute('/scan o/r 7');
    expect(type).toBe('success');
    expect(output).toContain('추가된 3줄에서 위험 후보 2건');
    expect(output).toContain('[critical] src/a.ts:11');
    expect(output).toContain('[high] src/a.ts:14');
  });

  it('찾은 비밀값을 출력하지 않는다', async () => {
    expect((await cli.execute('/scan o/r 7')).output).not.toContain('abcdefgh12345678');
  });

  it('같은 PR을 다시 점검하면 캐시를 쓴다', async () => {
    await cli.execute('/scan o/r 7');
    await cli.execute('/scan o/r 7');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('잘못된 인자와 404는 원인을 알리고 다시 요청하지 않는다', async () => {
    expect((await cli.execute('/scan o 7')).type).toBe('error');
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockImplementation(respond(404));
    const { output, type } = await cli.execute('/scan o/r 7');
    expect(type).toBe('error');
    expect(output).toContain('404');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('일시적인 서버 오류는 다시 시도한다', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce(respond(503));
    const pending = cli.execute('/scan o/r 7');
    await vi.runAllTimersAsync();
    expect((await pending).type).toBe('success');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('시간당 요청 한도를 넘으면 GitHub에 보내지 않는다', async () => {
    rateLimiter.consume('github_api', 60);
    const { output, type } = await cli.execute('/scan o/r 7');
    expect(type).toBe('error');
    expect(output).toContain('한도');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('기록 명령', () => {
  it('/audit은 업무 생성, 완료, 실패를 보여준다', async () => {
    const bus = new EventBus();
    const task = { id: 't1', description: '보고서 작성' } as TaskInfo;
    recordTaskHistory(bus, id => (id === 't1' ? task : undefined));
    bus.emit(EventType.TasksParsed, { tasks: [task] });
    bus.emit(EventType.TaskCompleted, { taskId: 't1' });
    bus.emit(EventType.TaskFailed, { taskId: 't2', reason: '응답 없음' });
    const { output } = await cli.execute('/audit');
    expect(output).toContain('작업 이력 3건');
    expect(output).toContain('업무 생성 — 보고서 작성');
    expect(output).toContain('업무 완료 — 보고서 작성');
    expect(output).toContain('업무 실패 — 응답 없음');
  });

  it('/logs는 줄 수와 오류를 보여준다', async () => {
    logger.info('화면', '정상');
    logger.error('화면', '연결 실패');
    expect((await cli.execute('/logs')).output).toContain('2줄, 오류 1건');
    expect((await cli.execute('/logs error')).output).toContain('연결 실패');
  });

  it('/profile은 GitHub 요청 시간을 집계한다', async () => {
    expect((await cli.execute('/profile')).output).toContain('아직');
    await cli.execute('/scan o/r 7');
    expect((await cli.execute('/profile')).output).toContain('GitHub 요청: 2회');
  });

  it('/perf와 /chart는 화면 표시를 전환한다', async () => {
    await cli.execute('/perf');
    await cli.execute('/chart');
    expect(togglePerformance).toHaveBeenCalledOnce();
    expect(toggleCharts).toHaveBeenCalledOnce();
  });
});
