import { AgentRole, LLMResponse, LLMTaskDecomposition, TaskPriority } from '../types';

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_PLAN_TASKS = 8;
const ROLES = new Set<string>(Object.values(AgentRole));
const PROVIDERS = new Set(['mock', 'server', 'claude', 'minimax', 'openai']);
const DEFAULT_MODELS = {
  claude: 'claude-sonnet-4-20250514',
  openai: 'gpt-4.1-mini',
  minimax: 'MiniMax-M4',
};

const WORK_SCOPE = [
  '당신은 Offis의 문서와 코드 초안 작성·검토 담당자입니다.',
  '가능한 작업은 제공된 정보를 바탕으로 텍스트 또는 코드 초안을 작성하고 검토하는 것입니다.',
  '웹 검색, 파일 읽기·쓰기, 코드 실행, 테스트 실행, 배포, 메시지 발송 도구는 없습니다.',
  '이러한 작업을 실제로 수행했거나 검증했다고 주장하지 마세요.',
  '요청이 도구 실행을 요구하면 실행 가능한 절차 또는 초안을 작성하고 미실행 사항을 명시하세요.',
].join('\n');

const PLAN_INSTRUCTIONS = [
  '사용자 요청을 1~8개의 텍스트/코드 초안 작성 및 검토 단계로 나누세요.',
  '실제 도구 호출이나 파일 실행 작업을 계획하지 마세요. 필요하면 해당 작업의 절차 문서를 작성하세요.',
  '다음 구조의 JSON 객체만 반환하세요. 코드 블록, 설명 문장, 주석을 덧붙이지 마세요.',
  '{"tasks":[{"id":"step-1","agent":"pm","task":"구체적인 초안 작성 작업","priority":1,"dependencies":[]}],"reasoning":"짧은 업무 분담 요약"}',
  '허용 역할: ' + Object.values(AgentRole).join(', '),
  'id는 배열 순서대로 step-1, step-2, ... 이어야 합니다.',
  'priority는 0, 1, 2, 3 중 하나의 정수입니다.',
  'dependencies에는 이미 앞에 나온 단계 id만 넣으세요. 첫 단계는 빈 배열입니다.',
  '계획→작성→검토 순서를 권장하며, 검토 단계는 작성 단계에 의존해야 합니다.',
].join('\n');

/** Retained for integrations that consume the public planning schema. */
export const TASK_DECOMPOSITION_TOOLS = [{
  name: 'decompose_tasks',
  description: 'Plan text/code drafts and reviews only; no tool or file execution.',
  input_schema: {
    type: 'object' as const,
    properties: {
      tasks: {
        type: 'array' as const,
        minItems: 1,
        maxItems: MAX_PLAN_TASKS,
        items: {
          type: 'object' as const,
          properties: {
            id: { type: 'string' as const, pattern: '^step-[1-8]$' },
            agent: { type: 'string' as const, enum: Object.values(AgentRole) },
            task: { type: 'string' as const, minLength: 1 },
            priority: { type: 'integer' as const, enum: [0, 1, 2, 3] },
            dependencies: { type: 'array' as const, items: { type: 'string' as const } },
          },
          required: ['id', 'agent', 'task', 'priority', 'dependencies'],
        },
      },
    },
    required: ['tasks'],
  },
}];

export interface LLMServiceConfig {
  provider: 'mock' | 'server' | 'claude' | 'minimax' | 'openai';
  apiKey?: string;
  endpoint?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

type PlannedTask = LLMTaskDecomposition & {
  id: string;
  dependencies: string[];
  priority: TaskPriority;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.trim() || undefined;
}

// A lost response does not tell us whether a provider has already processed a request.
export class UnconfirmedResultError extends Error {}

function cancellationError(name: 'AbortError' | 'TimeoutError'): Error {
  const error = name === 'TimeoutError'
    ? new UnconfirmedResultError('AI 응답이 60초 안에 도착하지 않아 요청을 중단했습니다. 재시도 전에 처리 여부를 확인하세요.')
    : new Error('AI 요청이 취소되었습니다.');
  error.name = name;
  return error;
}

/**
 * Text generation for draft-producing agents.
 * Demo is explicit and deterministic. Live failures never become demo output.
 * Browser builds use the same-origin server provider; keys stay on the server.
 */
export class LLMService {
  private config: LLMServiceConfig = { provider: 'mock' };
  private serverMetadata?: { provider: string; model: string };
  private decisionHistory: { prompt: string; decision: string; timestamp: number }[] = [];

  constructor(config?: LLMServiceConfig) {
    this.configure(config ?? { provider: 'mock' });
  }

  configure(config: LLMServiceConfig): void {
    if (!config || !PROVIDERS.has(config.provider)) {
      throw new Error('지원하지 않는 AI 공급자 설정입니다.');
    }
    if (config.temperature !== undefined && (!Number.isFinite(config.temperature)
      || config.temperature < 0 || config.temperature > 2)) {
      throw new Error('temperature는 0~2 범위의 숫자여야 합니다.');
    }
    if (config.maxTokens !== undefined && (!Number.isInteger(config.maxTokens)
      || config.maxTokens < 1)) {
      throw new Error('maxTokens는 양의 정수여야 합니다.');
    }
    this.config = {
      ...config,
      apiKey: optionalText(config.apiKey)?.replace(/^['"]|['"]$/g, '').trim() || undefined,
      endpoint: optionalText(config.endpoint),
      model: optionalText(config.model),
    };
    this.serverMetadata = undefined;
  }

  /** Mode describes the configured execution path, not a verified connection. */
  getMode(): 'demo' | 'live' {
    return this.config.provider === 'mock' ? 'demo' : 'live';
  }

  getPublicConfig(): { provider: string; model?: string; mode: 'demo' | 'live' } {
    const { provider, model } = this.config;
    const defaultModel = provider === 'claude' || provider === 'openai' || provider === 'minimax'
      ? DEFAULT_MODELS[provider] : undefined;
    return {
      provider: this.serverMetadata?.provider ?? provider,
      model: this.serverMetadata?.model ?? model ?? defaultModel,
      mode: this.getMode(),
    };
  }

  async complete(prompt: string, systemPrompt?: string, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) throw cancellationError('AbortError');
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new Error('AI 요청 내용이 비어 있습니다.');
    }
    if (systemPrompt !== undefined && typeof systemPrompt !== 'string') {
      throw new Error('시스템 지침은 문자열이어야 합니다.');
    }

    const config = this.config;
    if (config.provider === 'mock') return this.demoOutput(prompt);

    const instructions = WORK_SCOPE + (systemPrompt?.trim() ? '\n\n' + systemPrompt.trim() : '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    let endpoint: string;
    let body: Record<string, unknown>;

    if (config.provider === 'server') {
      // No provider key, model selection, or configurable external URL is sent.
      endpoint = '/api/offis/complete';
      body = { prompt, systemPrompt: instructions };
    } else {
      if (!config.apiKey) {
        throw new Error('실제 AI 호출에 필요한 API 키가 설정되지 않았습니다. 서버 연결 설정을 확인하세요.');
      }
      const model = config.model ?? DEFAULT_MODELS[config.provider];
      if (config.provider === 'claude') {
        endpoint = config.endpoint ?? 'https://api.anthropic.com/v1/messages';
        headers['x-api-key'] = config.apiKey;
        headers['anthropic-version'] = '2023-06-01';
        body = {
          model,
          max_tokens: config.maxTokens ?? 2048,
          temperature: config.temperature ?? 0.7,
          system: instructions,
          messages: [{ role: 'user', content: prompt }],
        };
      } else {
        endpoint = config.endpoint ?? (config.provider === 'openai'
          ? 'https://api.openai.com/v1/chat/completions'
          : 'https://api.minimax.io/v1/text/chatcompletion_v2');
        headers.Authorization = 'Bearer ' + config.apiKey;
        body = {
          model,
          messages: [
            { role: 'system', content: instructions },
            { role: 'user', content: prompt },
          ],
          max_completion_tokens: config.maxTokens ?? 2048,
          ...(config.temperature === undefined ? {} : { temperature: config.temperature }),
        };
      }
    }

    const data = await this.requestJSON(endpoint, headers, body, signal);
    if (signal?.aborted) throw cancellationError('AbortError');
    if (!isRecord(data)) throw new Error('AI 응답 객체가 올바르지 않습니다.');

    let text: unknown;
    if (config.provider === 'server') {
      text = data.text;
      if (!optionalText(data.provider) || !optionalText(data.model)) {
        throw new Error('AI 서버 응답에 공급자 또는 모델 정보가 없습니다.');
      }
    } else if (config.provider === 'claude') {
      text = Array.isArray(data.content)
        ? data.content.filter(isRecord)
          .filter(block => block.type === 'text' && typeof block.text === 'string')
          .map(block => block.text).join('\n')
        : undefined;
      if (data.stop_reason === 'max_tokens' || data.stop_reason === 'model_context_window_exceeded') {
        throw new Error('AI 응답이 길이 제한으로 중단되었습니다. 요청을 줄이거나 출력 한도를 늘려주세요.');
      }
      if (data.stop_reason === 'refusal' || data.stop_reason === 'pause_turn' || data.stop_reason === 'tool_use') {
        throw new Error('AI 공급자가 완전한 텍스트 결과를 반환하지 않았습니다. 거부되거나 추가 실행이 필요한 응답은 완료로 처리하지 않습니다.');
      }
    } else {
      const baseResponse = data.base_resp;
      if (isRecord(baseResponse) && baseResponse.status_code !== undefined
        && baseResponse.status_code !== 0) {
        throw new Error('AI 공급자가 요청 오류를 반환했습니다.');
      }
      const choice = Array.isArray(data.choices) ? data.choices[0] : undefined;
      const message = isRecord(choice) ? choice.message : undefined;
      text = isRecord(message) ? message.content : undefined;
      if (isRecord(choice) && choice.finish_reason === 'length') {
        throw new Error('AI 응답이 길이 제한으로 중단되었습니다. 요청을 줄이거나 출력 한도를 늘려주세요.');
      }
      if (isRecord(choice) && (choice.finish_reason === 'content_filter'
        || choice.finish_reason === 'tool_calls' || choice.finish_reason === 'function_call')) {
        throw new Error('AI 공급자가 완전한 텍스트 결과를 반환하지 않았습니다. 거부되거나 추가 실행이 필요한 응답은 완료로 처리하지 않습니다.');
      }
    }

    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('AI가 비어 있거나 올바르지 않은 텍스트 응답을 반환했습니다.');
    }
    // An in-flight request must not overwrite settings selected during the call.
    if (config.provider === 'server' && this.config === config) {
      this.serverMetadata = { provider: (data.provider as string).trim(), model: (data.model as string).trim() };
    }
    return text.trim();
  }

  private async requestJSON(
    endpoint: string,
    headers: Record<string, string>,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (signal?.aborted) throw cancellationError('AbortError');
    const controller = new AbortController();
    let rejectCancellation!: (error: Error) => void;
    const cancelled = new Promise<never>((_, reject) => { rejectCancellation = reject; });
    const cancel = (name: 'AbortError' | 'TimeoutError') => {
      if (controller.signal.aborted) return;
      const error = cancellationError(name);
      controller.abort(error);
      rejectCancellation(error);
    };
    const onAbort = () => cancel('AbortError');
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => cancel('TimeoutError'), REQUEST_TIMEOUT_MS);

    const request = async (): Promise<unknown> => {
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch {
        if (controller.signal.aborted) throw controller.signal.reason;
        // Do not expose raw provider errors, request bodies, or credentials.
        throw new UnconfirmedResultError('네트워크 연결이 중단되어 AI 응답을 확인할 수 없습니다. 재시도 전에 처리 여부를 확인하세요.');
      }
      if (!response.ok) {
        throw new Error('AI 요청 실패 (HTTP ' + response.status + '). 서버 연결 설정을 확인하세요.');
      }
      try {
        return await response.json();
      } catch {
        if (controller.signal.aborted) throw controller.signal.reason;
        throw new Error('AI 서버가 올바르지 않은 JSON 응답을 반환했습니다.');
      }
    };

    try {
      if (signal?.aborted) onAbort();
      return await Promise.race([request(), cancelled]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async decomposeTasks(userPrompt: string, signal?: AbortSignal): Promise<LLMResponse> {
    if (signal?.aborted) throw cancellationError('AbortError');
    if (typeof userPrompt !== 'string' || !userPrompt.trim()) {
      throw new Error('업무 요청 내용이 비어 있습니다.');
    }
    if (this.getMode() === 'demo') return this.demoPlan(userPrompt.trim());

    const output = await this.complete(
      JSON.stringify({ request: userPrompt.trim() }),
      PLAN_INSTRUCTIONS,
      signal,
    );
    let parsed: unknown;
    try {
      // Models often wrap the JSON in a code block despite the instructions.
      parsed = JSON.parse(output.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      throw new Error('AI 업무 계획이 유효한 JSON이 아닙니다.');
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.tasks)
      || parsed.tasks.length < 1 || parsed.tasks.length > MAX_PLAN_TASKS) {
      throw new Error('AI 업무 계획에는 1~8개의 작업이 필요합니다.');
    }
    if (parsed.reasoning !== undefined && typeof parsed.reasoning !== 'string') {
      throw new Error('AI 업무 계획의 분담 요약은 문자열이어야 합니다.');
    }

    const earlierIds = new Set<string>();
    const tasks: PlannedTask[] = parsed.tasks.map((raw: unknown, index: number) => {
      if (!isRecord(raw)) throw new Error('AI 업무 계획에 올바르지 않은 작업이 있습니다.');
      const id = 'step-' + (index + 1);
      if (raw.id !== undefined && raw.id !== id) {
        throw new Error('작업 id는 배열 순서대로 step-1부터 지정해야 합니다.');
      }
      if (typeof raw.agent !== 'string' || !ROLES.has(raw.agent)) {
        throw new Error('AI 업무 계획에 허용되지 않은 직원 역할이 있습니다.');
      }
      if (typeof raw.task !== 'string' || !raw.task.trim()) {
        throw new Error('AI 업무 계획에 비어 있는 작업 내용이 있습니다.');
      }
      const priority = raw.priority === undefined ? TaskPriority.Normal : raw.priority;
      if (typeof priority !== 'number' || !Number.isInteger(priority) || priority < 0 || priority > 3) {
        throw new Error('작업 우선순위는 0~3 범위의 정수여야 합니다.');
      }
      const dependencies: unknown = raw.dependencies === undefined
        ? (index === 0 ? [] : ['step-' + index])
        : raw.dependencies;
      if (!Array.isArray(dependencies)
        || dependencies.some(dependency => typeof dependency !== 'string' || !earlierIds.has(dependency))
        || new Set(dependencies).size !== dependencies.length) {
        throw new Error('작업 의존성에는 중복 없이 앞선 단계 id만 지정할 수 있습니다.');
      }
      earlierIds.add(id);
      return {
        id,
        agent: raw.agent as AgentRole,
        task: raw.task.trim(),
        priority: priority as TaskPriority,
        dependencies: [...dependencies] as string[],
      };
    });
    return {
      tasks,
      reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning.trim() : '문서·코드 초안 작성 및 검토 계획',
      confidence: 0, // No calibrated confidence or execution success is inferred.
    };
  }

  private demoPlan(prompt: string): LLMResponse {
    const tasks: PlannedTask[] = [
      { id: 'step-1', agent: AgentRole.PM, task: '[체험] 요청의 목적·범위·산출물 형식을 정리하는 계획 예시: ' + prompt, priority: TaskPriority.High, dependencies: [] },
      { id: 'step-2', agent: AgentRole.Backend, task: '[체험] 앞 단계의 계획을 바탕으로 문서 또는 코드 초안의 예시 구성 작성', priority: TaskPriority.Normal, dependencies: ['step-1'] },
      { id: 'step-3', agent: AgentRole.QA, task: '[체험] 초안의 누락 항목과 실제 실행이 필요한 사항을 정리하는 검토 예시', priority: TaskPriority.Normal, dependencies: ['step-2'] },
    ];
    return { tasks, reasoning: '[체험] 고정된 계획→작성→검토 흐름입니다. 실제 AI 호출이나 도구 실행이 아닙니다.', confidence: 0 };
  }

  private demoOutput(prompt: string): string {
    return [
      '[체험] 샘플 산출물',
      '',
      '이 내용은 화면과 업무 흐름을 확인하기 위한 고정 예시이며 실제 AI가 생성한 결과가 아닙니다.',
      '웹 검색, 파일 작업, 코드 실행, 테스트, 배포는 수행하지 않았습니다.',
      '',
      '## 요청 내용',
      prompt.slice(0, 1500),
      '',
      '## 예시 구성',
      '1. 계획: 목적, 입력 자료, 산출물 형식과 확인할 내용을 정리합니다.',
      '2. 작성: 계획에 맞는 문서 또는 코드 초안의 구성을 제시합니다.',
      '3. 검토: 요구사항 누락과 사람이 실행·확인할 항목을 남깁니다.',
    ].join('\n');
  }

  async makeDecision(context: string, options: string[]): Promise<string> {
    const decision = await this.complete(
      'Context: ' + context + '\nOptions: ' + options.join(', ') + '\nChoose an option and give a brief explanation.',
    );
    this.decisionHistory.push({ prompt: context, decision, timestamp: Date.now() });
    this.decisionHistory = this.decisionHistory.slice(-100);
    return decision;
  }

  async analyzeCode(code: string, language: string): Promise<string> {
    return this.complete('Review this ' + language + ' code as text. Do not claim it was executed.\n\n' + code.slice(0, 2000));
  }

  /** Legacy synchronous UI acknowledgement; never a generated work result. */
  generateAgentResponse(agentId: string, _message: string, _personality: string): string {
    return (this.getMode() === 'demo' ? '[체험] ' : '[상태 안내] ')
      + agentId + ': 결과 생성 전입니다. 완료 여부는 업무 결과에서 확인하세요.';
  }

  getDecisionHistory(): typeof this.decisionHistory {
    return this.decisionHistory.map(entry => ({ ...entry }));
  }
}
