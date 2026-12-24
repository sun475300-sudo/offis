import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LLMService, type LLMServiceConfig } from '../services/LLMService';
import { AgentRole, TaskPriority } from '../types';

const fetchMock = vi.fn<typeof fetch>();
const plan = {
  tasks: [
    { id: 'step-1', agent: AgentRole.PM, task: '요구사항 정리', priority: 2, dependencies: [] },
    { id: 'step-2', agent: AgentRole.Backend, task: '초안 작성', priority: 1, dependencies: ['step-1'] },
    { id: 'step-3', agent: AgentRole.QA, task: '초안 검토', priority: 0, dependencies: ['step-2'] },
  ],
  reasoning: '계획, 작성, 검토를 순서대로 진행',
};

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}

function serverResponse(text: unknown, extra: Record<string, unknown> = {}): Response {
  return jsonResponse({ text, provider: 'openai', model: 'test-model', ...extra });
}

function submittedBody(): Record<string, any> {
  const init = fetchMock.mock.calls[0]?.[1];
  return JSON.parse(String(init?.body));
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new Error('Unexpected test fetch'));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('LLMService execution mode', () => {
  it('defaults to a deterministic, labelled demo even when old frontend key variables exist', async () => {
    vi.stubEnv('VITE_OPENAI_API_KEY', 'unit-test-placeholder');
    vi.stubEnv('VITE_ANTHROPIC_API_KEY', 'unit-test-placeholder');
    const service = new LLMService();
    const first = await service.decomposeTasks('보고서 초안');
    const second = await service.decomposeTasks('보고서 초안');
    expect(service.getMode()).toBe('demo');
    expect(first).toEqual(second);
    expect(first.tasks).toMatchObject([
      { id: 'step-1', agent: AgentRole.PM, dependencies: [] },
      { id: 'step-2', agent: AgentRole.Backend, dependencies: ['step-1'] },
      { id: 'step-3', agent: AgentRole.QA, dependencies: ['step-2'] },
    ]);
    expect(first.tasks.every(task => task.task.startsWith('[체험]'))).toBe(true);
    const output = await service.complete('보고서 초안');
    expect(output).toBe(await service.complete('보고서 초안'));
    expect(output).toContain('[체험]');
    expect(output).toContain('실제 AI가 생성한 결과가 아닙니다');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never exposes a credential or custom endpoint through public configuration', () => {
    const service = new LLMService({
      provider: 'openai',
      apiKey: 'unit-test-placeholder',
      endpoint: 'https://test.invalid/private-endpoint',
      model: 'configured-model',
    });
    expect(service.getPublicConfig()).toEqual({ provider: 'openai', model: 'configured-model', mode: 'live' });
    service.configure({ provider: 'mock' });
    expect(service.getMode()).toBe('demo');
    expect(JSON.stringify(service.getPublicConfig())).not.toContain('unit-test-placeholder');
    expect(JSON.stringify(service.getPublicConfig())).not.toContain('test.invalid');
  });

  it('uses only the local server endpoint and records returned provider metadata', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(serverResponse('  실제 응답 초안  '));
    const service = new LLMService({
      provider: 'server',
      apiKey: 'must-not-be-sent',
      endpoint: 'https://test.invalid/must-not-be-used',
    });
    await expect(service.complete('작성 요청', '추가 작성 기준')).resolves.toBe('실제 응답 초안');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/offis/complete');
    const init = fetchMock.mock.calls[0][1]!;
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(submittedBody().prompt).toBe('작성 요청');
    expect(submittedBody().systemPrompt).toContain('추가 작성 기준');
    expect(submittedBody().systemPrompt).toContain('도구는 없습니다');
    expect(init.body).not.toContain('must-not-be-sent');
    expect(Object.keys(submittedBody()).sort()).toEqual(['prompt', 'systemPrompt']);
    expect(service.getPublicConfig()).toEqual({ provider: 'openai', model: 'test-model', mode: 'live' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not replace newer settings with metadata from an older in-flight call', async () => {
    let resolveFetch!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { resolveFetch = resolve; }));
    const service = new LLMService({ provider: 'server' });
    const pending = service.complete('기존 요청');
    service.configure({ provider: 'mock' });
    resolveFetch(serverResponse('기존 요청 응답'));
    await pending;
    expect(service.getPublicConfig()).toMatchObject({ provider: 'mock', mode: 'demo' });
  });
});

describe('LLMService live errors never become demo success', () => {
  it.each(['claude', 'openai', 'minimax'] as const)('rejects missing %s credentials before fetching', async provider => {
    const service = new LLMService({ provider });
    await expect(service.complete('초안')).rejects.toThrow('API 키');
    await expect(service.decomposeTasks('초안')).rejects.toThrow('API 키');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 429, 500, 503])('propagates HTTP %s without accepting an error body as output', async status => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ text: '분석 완료', error: 'private-provider-detail' }, status));
    const service = new LLMService({ provider: 'server' });
    await expect(service.decomposeTasks('초안')).rejects.toThrow('HTTP ' + status);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sanitizes network exceptions instead of returning a fabricated result', async () => {
    fetchMock.mockRejectedValueOnce(new Error('request included private-token-value'));
    const service = new LLMService({ provider: 'server' });
    const error = await service.complete('초안').catch(value => value);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('네트워크');
    expect(error.message).not.toContain('private-token-value');
  });

  it('rejects malformed HTTP JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>not json</html>', { status: 200 }));
    await expect(new LLMService({ provider: 'server' }).complete('초안')).rejects.toThrow('JSON');
  });

  it.each(['', '   ', null, 123])('rejects empty or non-text output (%j)', async output => {
    fetchMock.mockResolvedValueOnce(serverResponse(output));
    await expect(new LLMService({ provider: 'server' }).complete('초안')).rejects.toThrow('텍스트 응답');
  });

  it('requires server provenance metadata rather than guessing a provider', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ text: '초안' }));
    await expect(new LLMService({ provider: 'server' }).complete('초안')).rejects.toThrow('공급자');
  });

  it('rejects an empty request without issuing a paid call', async () => {
    await expect(new LLMService({ provider: 'server' }).complete(' \n ')).rejects.toThrow('비어');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an already aborted request without fetching in either mode', async () => {
    const controller = new AbortController();
    controller.abort();
    for (const provider of ['mock', 'server'] as const) {
      const service = new LLMService({ provider });
      await expect(service.complete('초안', undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
      await expect(service.decomposeTasks('초안', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cancels promptly even when a transport ignores the AbortSignal', async () => {
    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    const controller = new AbortController();
    const pending = new LLMService({ provider: 'server' }).complete('초안', undefined, controller.signal);
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const forwardedSignal = fetchMock.mock.calls[0][1]?.signal;
    controller.abort();
    await assertion;
    expect(forwardedSignal?.aborted).toBe(true);
  });

  it.each(['fetch', 'response body'])('enforces the full 60-second deadline while waiting for %s', async phase => {
    vi.useFakeTimers();
    if (phase === 'fetch') {
      fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    } else {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => new Promise(() => {}),
      } as unknown as Response);
    }
    const pending = new LLMService({ provider: 'server' }).complete('초안');
    const assertion = expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(59_999);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('LLMService planning', () => {
  it('sends OpenAI decomposition through the real completion adapter and validates its output', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      choices: [{ message: { content: JSON.stringify(plan) }, finish_reason: 'stop' }],
    }));
    const service = new LLMService({ provider: 'openai', apiKey: 'unit-test-placeholder', temperature: 0 });
    const result = await service.decomposeTasks('보고서 초안 작성');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.openai.com/v1/chat/completions');
    expect(submittedBody().temperature).toBe(0);
    expect(submittedBody().messages[0].content).toContain('실제 도구 호출이나 파일 실행 작업을 계획하지 마세요');
    expect(JSON.parse(submittedBody().messages[1].content)).toEqual({ request: '보고서 초안 작성' });
    expect(result.tasks).toEqual(plan.tasks);
    expect(result.reasoning).toBe(plan.reasoning);
  });

  it('normalizes omitted ids, priorities, and dependencies into a safe sequential plan', async () => {
    fetchMock.mockResolvedValueOnce(serverResponse(JSON.stringify({
      tasks: [{ agent: 'pm', task: '  계획  ' }, { agent: 'qa', task: '검토' }],
    })));
    const result = await new LLMService({ provider: 'server' }).decomposeTasks('요청');
    expect(result.tasks).toEqual([
      { id: 'step-1', agent: AgentRole.PM, task: '계획', priority: TaskPriority.Normal, dependencies: [] },
      { id: 'step-2', agent: AgentRole.QA, task: '검토', priority: TaskPriority.Normal, dependencies: ['step-1'] },
    ]);
  });

  it.each(['```json\n@\n```', '```\n@\n```'])('reads a plan wrapped in a code block', async wrapper => {
    fetchMock.mockResolvedValueOnce(serverResponse(wrapper.replace('@', JSON.stringify(plan))));
    expect((await new LLMService({ provider: 'server' }).decomposeTasks('요청')).tasks).toEqual(plan.tasks);
  });

  it('accepts the eight-task upper boundary', async () => {
    fetchMock.mockResolvedValueOnce(serverResponse(JSON.stringify({
      tasks: Array.from({ length: 8 }, () => ({ agent: 'pm', task: '초안 단계' })),
    })));
    const result = await new LLMService({ provider: 'server' }).decomposeTasks('요청');
    expect(result.tasks).toHaveLength(8);
    expect(result.tasks[7]).toMatchObject({ id: 'step-8', dependencies: ['step-7'] });
  });

  it.each([
    ['invalid JSON', 'not-json'],
    ['missing task array', JSON.stringify({ tasks: 'work' })],
    ['empty plan', JSON.stringify({ tasks: [] })],
    ['oversized plan', JSON.stringify({ tasks: Array.from({ length: 9 }, () => ({ agent: 'pm', task: 'work' })) })],
    ['unknown role', JSON.stringify({ tasks: [{ agent: 'root-shell', task: 'work' }] })],
    ['empty description', JSON.stringify({ tasks: [{ agent: 'pm', task: '  ' }] })],
    ['object description', JSON.stringify({ tasks: [{ agent: 'pm', task: { text: 'work' } }] })],
    ['wrong id', JSON.stringify({ tasks: [{ id: 'step-2', agent: 'pm', task: 'work' }] })],
    ['non-string summary', JSON.stringify({ tasks: [{ agent: 'pm', task: 'work' }], reasoning: 5 })],
  ])('rejects %s without replacing it with demo work', async (_label, output) => {
    fetchMock.mockResolvedValueOnce(serverResponse(output));
    await expect(new LLMService({ provider: 'server' }).decomposeTasks('요청')).rejects.toBeInstanceOf(Error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([-1, 4, 0.5, '1', null])('rejects invalid priority %j', async priority => {
    fetchMock.mockResolvedValueOnce(serverResponse(JSON.stringify({
      tasks: [{ agent: 'pm', task: 'work', priority }],
    })));
    await expect(new LLMService({ provider: 'server' }).decomposeTasks('요청')).rejects.toThrow('우선순위');
  });

  it.each([
    ['self-reference', ['step-2']],
    ['forward reference', ['step-3']],
    ['unknown step', ['external-task']],
    ['duplicate reference', ['step-1', 'step-1']],
    ['non-string reference', [1]],
    ['non-array dependencies', 'step-1'],
  ])('rejects %s dependencies', async (_label, dependencies) => {
    fetchMock.mockResolvedValueOnce(serverResponse(JSON.stringify({
      tasks: [{ agent: 'pm', task: 'plan' }, { agent: 'qa', task: 'review', dependencies }],
    })));
    await expect(new LLMService({ provider: 'server' }).decomposeTasks('요청')).rejects.toThrow('의존성');
  });
});

describe('LLMService legacy API compatibility', () => {
  it('extracts Claude text blocks and preserves deterministic temperature zero', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      content: [{ type: 'text', text: '첫 단락' }, { type: 'text', text: '둘째 단락' }],
      stop_reason: 'end_turn',
    }));
    const service = new LLMService({
      provider: 'claude', apiKey: 'unit-test-placeholder', temperature: 0, maxTokens: 1200,
    });
    await expect(service.complete('요청')).resolves.toBe('첫 단락\n둘째 단락');
    expect(submittedBody().temperature).toBe(0);
    expect(submittedBody().max_tokens).toBe(1200);
  });

  it('handles MiniMax text and rejects provider errors returned inside HTTP 200', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      choices: [{ message: { content: '초안' }, finish_reason: 'stop' }],
      base_resp: { status_code: 0 },
    }));
    fetchMock.mockResolvedValueOnce(jsonResponse({
      choices: [{ message: { content: 'not a success' } }],
      base_resp: { status_code: 1004 },
    }));
    const service = new LLMService({ provider: 'minimax', apiKey: 'unit-test-placeholder' });
    await expect(service.complete('요청')).resolves.toBe('초안');
    await expect(service.complete('다음 요청')).rejects.toThrow('공급자');
  });

  it.each([
    ['openai', { choices: [{ message: { content: '잘린 초안' }, finish_reason: 'length' }] }],
    ['minimax', { choices: [{ message: { content: '잘린 초안' }, finish_reason: 'length' }] }],
    ['claude', { content: [{ type: 'text', text: '잘린 초안' }], stop_reason: 'max_tokens' }],
    ['claude', { content: [{ type: 'text', text: '잘린 초안' }], stop_reason: 'model_context_window_exceeded' }],
  ] as const)('does not present a truncated %s response as complete', async (provider, response) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(response));
    await expect(new LLMService({ provider, apiKey: 'unit-test-placeholder' }).complete('요청')).rejects.toThrow('길이 제한');
  });

  it.each(['refusal', 'pause_turn', 'tool_use'])('rejects partial Claude text when stop_reason is %s', async reason => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      content: [{ type: 'text', text: '완료된 결과처럼 보이는 일부 본문' }],
      stop_reason: reason,
    }));
    await expect(new LLMService({ provider: 'claude', apiKey: 'unit-test-placeholder' }).complete('요청'))
      .rejects.toThrow('완전한 텍스트 결과');
  });

  it.each([
    ['openai', 'content_filter'],
    ['openai', 'tool_calls'],
    ['openai', 'function_call'],
    ['minimax', 'content_filter'],
    ['minimax', 'tool_calls'],
    ['minimax', 'function_call'],
  ] as const)('rejects partial %s text when finish_reason is %s', async (provider, reason) => {
    fetchMock.mockResolvedValueOnce(jsonResponse({
      choices: [{ message: { content: '완료된 결과처럼 보이는 일부 본문' }, finish_reason: reason }],
    }));
    await expect(new LLMService({ provider, apiKey: 'unit-test-placeholder' }).complete('요청'))
      .rejects.toThrow('완전한 텍스트 결과');
  });

  it('keeps public decision and code-review methods, but records no decision on failure', async () => {
    fetchMock.mockResolvedValueOnce(serverResponse('초안 검토 의견'));
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'failed' }, 500));
    const service = new LLMService({ provider: 'server' });
    await expect(service.analyzeCode('let value = 1;', 'TypeScript')).resolves.toBe('초안 검토 의견');
    await expect(service.makeDecision('상황', ['A', 'B'])).rejects.toThrow('HTTP 500');
    expect(service.getDecisionHistory()).toEqual([]);
    expect(service.generateAgentResponse('qa-1', '확인', 'careful')).toContain('결과 생성 전');
  });

  it('rejects unsupported runtime configuration instead of silently selecting demo', () => {
    expect(() => new LLMService({ provider: 'unknown' } as unknown as LLMServiceConfig)).toThrow('공급자');
  });
});
