import { createServer, request as httpRequest } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOffisMiddleware, readGatewayConfig } from '../llm-gateway.mjs';

const servers = [];
const env = { OFFIS_LLM_PROVIDER: 'openai', OFFIS_LLM_MODEL: 'test-model', OPENAI_API_KEY: 'test-only-secret' };
const success = () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '# 실제 반환 본문' } }] }));

async function start(options = {}) {
  const upstream = options.fetchImpl || vi.fn(async () => success());
  const middleware = createOffisMiddleware({ env, fetchImpl: upstream, ...options });
  const server = createServer((req, res) => { void middleware(req, res); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body = { prompt: '보고서 작성', systemPrompt: '작성자' }, headers = {}, signal) => fetch(`${base}/api/offis/complete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal,
  });
  return { base, post, upstream };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

describe('local LLM gateway', () => {
  it('reports missing settings without issuing a model request', async () => {
    const { base, post, upstream } = await start({ env: {} });
    expect((await (await fetch(`${base}/api/offis/status`)).json()).configured).toBe(false);
    expect((await post()).status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('returns only public configuration, with no key or endpoint', async () => {
    const { base } = await start();
    const response = await fetch(`${base}/api/offis/status`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ configured: true, provider: 'openai', model: 'test-model' });
  });

  it('forwards the configured model and credential only to the upstream server', async () => {
    const { post, upstream } = await start();
    const response = await post();
    expect(await response.json()).toEqual({ text: '# 실제 반환 본문', provider: 'openai', model: 'test-model' });
    const [url, options] = upstream.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer test-only-secret');
    expect(options.redirect).toBe('error');
    expect(JSON.parse(options.body)).toMatchObject({ model: 'test-model', max_completion_tokens: 4096,
      messages: [{ role: 'system', content: '작성자' }, { role: 'user', content: '보고서 작성' }] });
  });

  it('adapts Claude text blocks and server-side authentication', async () => {
    const upstream = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: 'text', text: '첫째' }, { type: 'text', text: '둘째' }], stop_reason: 'end_turn' })));
    const { post } = await start({ env: { OFFIS_LLM_PROVIDER: 'claude', OFFIS_LLM_MODEL: 'test-model', ANTHROPIC_API_KEY: 'test-claude' }, fetchImpl: upstream });
    expect((await (await post()).json()).text).toBe('첫째\n둘째');
    expect(upstream.mock.calls[0][1].headers['x-api-key']).toBe('test-claude');
  });

  it('supports the documented MiniMax response envelope', async () => {
    const upstream = vi.fn(async () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '보고서' } }], base_resp: { status_code: 0 } })));
    const { post } = await start({ env: { OFFIS_LLM_PROVIDER: 'minimax', OFFIS_LLM_MODEL: 'test-model', MINIMAX_API_KEY: 'test-minimax' }, fetchImpl: upstream });
    expect((await (await post()).json()).text).toBe('보고서');
    expect(upstream.mock.calls[0][0]).toBe('https://api.minimax.io/v1/text/chatcompletion_v2');
  });

  it('rejects cross-origin calls before spending an API request', async () => {
    const { post, upstream } = await start();
    expect((await post(undefined, { Origin: 'https://untrusted.example' })).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('rejects remote Host headers to prevent DNS rebinding', async () => {
    const { base, upstream } = await start();
    // Node fetch controls Host itself; use the HTTP client to exercise the wire header.
    const status = await new Promise((resolve, reject) => {
      const req = httpRequest(`${base}/api/offis/complete`, {
        method: 'POST', headers: { Host: 'untrusted.example', 'Content-Type': 'application/json' },
      }, res => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end(JSON.stringify({ prompt: '보고서' }));
    });
    expect(status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('accepts a same-origin local request', async () => {
    const { base, post } = await start();
    expect((await post(undefined, { Origin: base })).status).toBe(200);
  });

  it.each([{ prompt: '' }, { prompt: 'x', endpoint: 'https://untrusted.example' }, { prompt: 'x', apiKey: 'injected' }, { prompt: 42 }])('rejects invalid input and browser-supplied configuration: %j', async body => {
    const { post, upstream } = await start();
    expect((await post(body)).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('does not expose upstream errors or convert an HTTP failure to a demo success', async () => {
    const { post } = await start({ fetchImpl: vi.fn(async () => new Response('private data and test-only-secret', { status: 401 })) });
    const response = await post();
    expect(response.status).toBe(502);
    const body = await response.text();
    expect(body).toContain('401');
    expect(body).not.toContain('test-only-secret');
    expect(body).not.toContain('private data');
  });

  it.each([
    { choices: [{ message: { content: '' } }] },
    { choices: [{ finish_reason: 'length', message: { content: 'unfinished' } }] },
    { choices: [{ finish_reason: 'content_filter', message: { content: 'filtered' } }] },
    { choices: [{ finish_reason: 'tool_calls', message: { content: 'pending tool' } }] },
    { choices: [{ finish_reason: 'function_call', message: { content: 'pending function' } }] },
    { choices: [{ message: { content: 'error' } }], base_resp: { status_code: 1002 } },
  ])('fails closed for empty, truncated or rejected results: %j', async result => {
    const { post } = await start({ fetchImpl: vi.fn(async () => new Response(JSON.stringify(result))) });
    expect((await post()).status).toBe(502);
  });

  it.each(['max_tokens', 'model_context_window_exceeded', 'refusal', 'pause_turn', 'tool_use'])(
    'rejects incomplete Claude responses even when a partial text exists: %s', async stopReason => {
      const upstream = vi.fn(async () => new Response(JSON.stringify({
        content: [{ type: 'text', text: 'partial result' }], stop_reason: stopReason,
      })));
      const { post } = await start({
        env: { OFFIS_LLM_PROVIDER: 'claude', OFFIS_LLM_MODEL: 'test-model', ANTHROPIC_API_KEY: 'test-claude' },
        fetchImpl: upstream,
      });
      expect((await post()).status).toBe(502);
    },
  );

  it('aborts slow upstream calls and reports a timeout', async () => {
    let aborted = false;
    const { post } = await start({ timeoutMs: 30, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => { aborted = true; reject(new Error('abort')); }, { once: true });
    }) });
    expect((await post()).status).toBe(504);
    expect(aborted).toBe(true);
  });

  it('limits concurrent upstream work and frees capacity afterwards', async () => {
    let release;
    const upstream = vi.fn(() => new Promise(resolve => { release = () => resolve(success()); }));
    const { post } = await start({ maxConcurrent: 1, fetchImpl: upstream });
    const first = post();
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(1));
    expect((await post()).status).toBe(429);
    release();
    expect((await first).status).toBe(200);
    upstream.mockImplementation(async () => success());
    expect((await post()).status).toBe(200);
  });

  it('serves the Lab status read-only and refuses unknown methods', async () => {
    const { base } = await start({ env: {} });
    const response = await fetch(`${base}/api/offis/lab`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ available: false, reason: 'not-configured' });
    const post = await fetch(`${base}/api/offis/lab`, { method: 'POST' });
    expect(post.status).toBe(404);
    expect(await post.json()).toMatchObject({ error: expect.any(String) });
  });

  it('does not silently use an insecure remote override or an unspecified model', () => {
    expect(readGatewayConfig({ ...env, OFFIS_LLM_ENDPOINT: 'http://remote.example/v1/chat' }).configured).toBe(false);
    expect(readGatewayConfig({ ...env, OFFIS_LLM_MODEL: '' }).configured).toBe(false);
    expect(readGatewayConfig({ ...env, OFFIS_LLM_ENDPOINT: 'http://127.0.0.1:1234/v1/chat/completions' }).configured).toBe(true);
  });
});
