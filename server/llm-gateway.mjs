/** Local-only LLM gateway. Credentials never enter the browser bundle. */
import { readLabStatus } from './lab-status.mjs';
const ENDPOINTS = {
  openai: 'https://api.openai.com/v1/chat/completions',
  claude: 'https://api.anthropic.com/v1/messages',
  minimax: 'https://api.minimax.io/v1/text/chatcompletion_v2',
};
const KEY_NAMES = { openai: 'OPENAI_API_KEY', claude: 'ANTHROPIC_API_KEY', minimax: 'MINIMAX_API_KEY' };
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_BODY_BYTES = 128 * 1024;

export function readGatewayConfig(env = process.env) {
  const provider = (env.OFFIS_LLM_PROVIDER || '').trim();
  const model = (env.OFFIS_LLM_MODEL || '').trim();
  const apiKey = (env[KEY_NAMES[provider]] || '').trim();
  let error;
  if (!Object.hasOwn(ENDPOINTS, provider)) error = 'OFFIS_LLM_PROVIDER를 openai, claude 또는 minimax로 설정하세요.';
  else if (!model) error = 'OFFIS_LLM_MODEL에 사용할 모델 ID를 설정하세요.';
  else if (!apiKey) error = `${KEY_NAMES[provider]}가 설정되지 않았습니다.`;
  let endpoint = ENDPOINTS[provider];
  if (!error && env.OFFIS_LLM_ENDPOINT) {
    try {
      const url = new URL(env.OFFIS_LLM_ENDPOINT);
      if (url.username || url.password || url.hash ||
          (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)))) {
        throw new Error('invalid endpoint');
      }
      endpoint = url.href;
    } catch {
      error = 'OFFIS_LLM_ENDPOINT는 HTTPS 주소 또는 로컬 HTTP 주소여야 합니다.';
    }
  }
  const configuredTokens = Number(env.OFFIS_LLM_MAX_TOKENS || 4096);
  const maxTokens = Number.isInteger(configuredTokens) && configuredTokens >= 256 && configuredTokens <= 16384
    ? configuredTokens : 4096;
  return { provider, model, apiKey, endpoint, maxTokens, configured: !error, error };
}

function publicStatus(config) {
  return {
    configured: config.configured,
    provider: Object.hasOwn(ENDPOINTS, config.provider) ? config.provider : null,
    model: config.model || null,
    ...(config.error ? { error: config.error } : {}),
  };
}

function reply(res, status, body) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function isLocalSameOrigin(req) {
  try {
    const host = new URL(`http://${req.headers.host}`);
    if (!LOCAL_HOSTS.has(host.hostname)) return false;
    const origin = req.headers.origin;
    if (!origin) return true;
    const originUrl = new URL(origin);
    return (originUrl.protocol === 'http:' || originUrl.protocol === 'https:') && originUrl.host === host.host;
  } catch { return false; }
}

async function readInput(req) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw Object.assign(new Error('JSON 요청이 필요합니다.'), { httpStatus: 415 });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('요청이 너무 큽니다.'), { httpStatus: 413 });
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('올바른 JSON을 입력하세요.'), { httpStatus: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 80000 ||
      (body.systemPrompt !== undefined && (typeof body.systemPrompt !== 'string' || body.systemPrompt.length > 16000)) ||
      Object.keys(body).some(key => key !== 'prompt' && key !== 'systemPrompt')) {
    throw Object.assign(new Error('prompt와 선택적인 systemPrompt 문자열만 전송할 수 있습니다.'), { httpStatus: 400 });
  }
  return { prompt: body.prompt, systemPrompt: body.systemPrompt || '' };
}

function upstreamRequest(config, input, signal) {
  const headers = { 'Content-Type': 'application/json' };
  let body;
  if (config.provider === 'claude') {
    headers['x-api-key'] = config.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    body = { model: config.model, max_tokens: config.maxTokens,
      system: input.systemPrompt, messages: [{ role: 'user', content: input.prompt }] };
  } else {
    headers.Authorization = `Bearer ${config.apiKey}`;
    body = { model: config.model, max_completion_tokens: config.maxTokens, stream: false,
      messages: [...(input.systemPrompt ? [{ role: 'system', content: input.systemPrompt }] : []),
        { role: 'user', content: input.prompt }] };
  }
  return { method: 'POST', headers, body: JSON.stringify(body), signal, redirect: 'error' };
}

function extractText(config, data) {
  if (!data || typeof data !== 'object') return '';
  if (data.error || (data.base_resp?.status_code && data.base_resp.status_code !== 0)) return '';
  if (config.provider === 'claude') {
    if (['max_tokens', 'model_context_window_exceeded', 'refusal', 'pause_turn', 'tool_use'].includes(data.stop_reason)) return '';
    return Array.isArray(data.content)
      ? data.content.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n').trim()
      : '';
  }
  const choice = data.choices?.[0];
  if (['length', 'content_filter', 'tool_calls', 'function_call'].includes(choice?.finish_reason)) return '';
  return typeof choice?.message?.content === 'string' ? choice.message.content.trim() : '';
}

/** Connect middleware for Vite dev/preview; no credentials in public responses. */
export function createOffisMiddleware({ env = process.env, fetchImpl = globalThis.fetch, timeoutMs = 60000, maxConcurrent = 3, labStatusBase } = {}) {
  let activeRequests = 0;
  return async (req, res, next = () => reply(res, 404, { error: 'Not found' })) => {
    const pathname = (req.url || '').split('?')[0];
    if (!pathname.startsWith('/api/offis/')) return next();
    if (!isLocalSameOrigin(req)) return reply(res, 403, { error: '이 API는 같은 출처의 로컬 앱에서만 사용할 수 있습니다.' });
    const config = readGatewayConfig(env);
    if (pathname === '/api/offis/status' && req.method === 'GET') return reply(res, 200, publicStatus(config));
    if (pathname === '/api/offis/lab' && req.method === 'GET') {
      const lab = await readLabStatus(env.OFFIS_LAB_STATUS, { baseDir: labStatusBase });
      return reply(res, 200, lab);
    }
    if (pathname !== '/api/offis/complete') return reply(res, 404, { error: '지원하지 않는 API입니다.' });
    if (req.method !== 'POST') return reply(res, 405, { error: 'POST 요청이 필요합니다.' });
    if (!config.configured) return reply(res, 503, { error: config.error });
    if (activeRequests >= maxConcurrent) return reply(res, 429, { error: '실행 중인 요청이 많습니다. 잠시 후 다시 시도하세요.' });
    activeRequests++;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', onClose);
    try {
      const input = await readInput(req);
      if (controller.signal.aborted) throw new Error('aborted');
      const upstream = await fetchImpl(config.endpoint, upstreamRequest(config, input, controller.signal));
      if (!upstream.ok) {
        return reply(res, 502, { error: `AI 공급자 요청 실패 (HTTP ${upstream.status}). 서버의 키·모델·사용 한도를 확인하세요.` });
      }
      const data = await upstream.json();
      if (controller.signal.aborted) throw new Error('aborted');
      const text = extractText(config, data);
      if (!text) return reply(res, 502, { error: 'AI 공급자가 완전한 텍스트 결과를 반환하지 않았습니다. 출력 한도와 응답을 확인하세요.' });
      return reply(res, 200, { text, provider: config.provider, model: config.model });
    } catch (error) {
      if (timedOut) return reply(res, 504, { error: 'AI 응답 대기 시간이 초과되었습니다.' });
      if (error?.httpStatus) return reply(res, error.httpStatus, { error: error.message });
      if (controller.signal.aborted) return reply(res, 499, { error: '요청이 취소되었습니다.' });
      return reply(res, 502, { error: 'AI 공급자 연결 또는 응답 해석에 실패했습니다.' });
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
      activeRequests--;
    }
  };
}
