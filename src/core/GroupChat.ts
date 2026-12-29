import { getProfile } from '../agent/Directory';
import { AgentRole } from '../types';

export interface ChatMember {
  id: string;
  name: string;
  role: AgentRole;
}

export interface GroupChatDeps {
  members: readonly ChatMember[];
  complete: (prompt: string, systemPrompt: string, signal: AbortSignal) => Promise<string>;
  getMode: () => 'demo' | 'live';
  onMessage: (member: ChatMember | null, text: string) => void;
  onNotice: (text: string) => void;
  /** Who is composing a reply right now, or null when the room is idle. */
  onTyping?: (member: ChatMember | null) => void;
}

interface Entry { speaker: string; text: string; mode: 'demo' | 'live' }

/** Each reply is one paid request in live mode, so a round is always bounded. */
export const MAX_REPLIES_PER_ROUND = 8;
const MAX_REPLIES_PER_MEMBER = 2;
const MAX_HISTORY = 40;
const MAX_ENTRY_CHARS = 3000;
const MAX_TRANSCRIPT_CHARS = 24_000;

/** @all calls one representative of each of these roles, in this order. */
const ROOM_ROLES = [AgentRole.PM, AgentRole.Designer, AgentRole.Frontend, AgentRole.Backend, AgentRole.QA];
const USER = '사용자';
const ALL_ALIASES = ['all', '모두', '전체'];

export const ROLE_LABELS: Record<AgentRole, string> = {
  [AgentRole.Frontend]: '프론트', [AgentRole.Backend]: '백엔드', [AgentRole.Designer]: '디자인',
  [AgentRole.PM]: '기획', [AgentRole.QA]: '검토', [AgentRole.DevOps]: '운영',
  [AgentRole.Architect]: '설계', [AgentRole.SecurityEngineer]: '보안', [AgentRole.PerformanceEngineer]: '성능',
};

/** Names such as "🔒 보안/QA 엔지니어" are typed and shown without the icon. */
function plainName(name: string): string {
  return name.replace(/^[^\p{L}\p{N}]+/u, '').trim();
}

/** One conversation shared by the user and the AI staff: everyone sees every message. */
export class GroupChat {
  private readonly members: ChatMember[];
  private readonly room: ChatMember[];
  private readonly aliases: Array<[string, ChatMember[]]>;
  private history: Entry[] = [];
  private controller: AbortController | null = null;

  constructor(private deps: GroupChatDeps) {
    this.members = deps.members.map(member => ({ ...member, name: plainName(member.name) }));
    const representative = (role: AgentRole) => this.members.find(member => member.role === role);
    this.room = ROOM_ROLES.map(representative).filter((member): member is ChatMember => !!member);

    const aliases = new Map<string, ChatMember[]>();
    for (const alias of ALL_ALIASES) aliases.set(alias, this.room);
    for (const role of Object.values(AgentRole)) {
      const member = representative(role);
      if (member) for (const alias of [role, ROLE_LABELS[role]]) aliases.set(alias.toLowerCase(), [member]);
    }
    for (const member of this.members) {
      for (const alias of [member.id, member.name, member.name.replace(/\s+/g, '')]) {
        aliases.set(alias.toLowerCase(), [member]);
      }
    }
    // Longest first, so "@보안/QA 엔지니어" is not read as "@보안".
    this.aliases = [...aliases].sort((a, b) => b[0].length - a[0].length);
  }

  get busy(): boolean {
    return this.controller !== null;
  }

  /** Mentioned members in the order they were called, without duplicates. */
  mentions(text: string, allowAll = true): ChatMember[] {
    const found = new Set<ChatMember>();
    const lower = text.toLowerCase();
    for (let at = lower.indexOf('@'); at !== -1; at = lower.indexOf('@', at + 1)) {
      // "user@all.com" is an address, not a call.
      if (at > 0 && /[a-z0-9._%+-]/.test(lower[at - 1])) continue;
      const rest = lower.slice(at + 1);
      const match = this.aliases.find(([alias]) => rest.startsWith(alias)
        // Korean particles may follow directly ("@김철수님"); Latin aliases need a boundary.
        && !(/[a-z0-9]$/.test(alias) && /^[a-z0-9_./-]*[a-z0-9_/]/.test(rest.slice(alias.length))));
      if (!match || (!allowAll && ALL_ALIASES.includes(match[0]))) continue;
      for (const member of match[1]) found.add(member);
    }
    return [...found];
  }

  /** Post a user message; called members answer one by one and may call each other. */
  async send(text: string): Promise<void> {
    const message = text.trim();
    const queue = this.mentions(message);
    if (!queue.length) {
      throw new Error('부를 직원을 찾지 못했습니다. @all, @기획, @김철수처럼 입력하세요.');
    }
    await this.round(async signal => {
      this.post(null, message);
      const replies = new Map<string, number>();
      let total = 0;
      while (queue.length) {
        if (total >= MAX_REPLIES_PER_ROUND) {
          this.deps.onNotice(`한 번에 받을 수 있는 답변 ${MAX_REPLIES_PER_ROUND}개를 채워 대화를 멈췄습니다. 이어가려면 다시 불러주세요.`);
          return;
        }
        const member = queue.shift()!;
        const answer = await this.ask(member, signal, this.replyInstructions(member),
          () => this.demoReply(member, total === 0));
        total++;
        replies.set(member.id, (replies.get(member.id) ?? 0) + 1);
        this.post(member, answer);
        // An AI may call colleagues by name, but never the whole room.
        for (const called of this.mentions(answer, false)) {
          if (called !== member && !queue.includes(called)
            && (replies.get(called.id) ?? 0) < MAX_REPLIES_PER_MEMBER) queue.push(called);
        }
      }
    });
  }

  /** Condense the conversation into decisions, to-dos and open questions. */
  async summarize(): Promise<void> {
    if (!this.visibleHistory().length) throw new Error('정리할 대화가 없습니다. 먼저 @all로 직원을 불러보세요.');
    const member = this.room[0];
    if (!member) throw new Error('대화를 정리할 직원이 없습니다.');
    await this.round(async signal => {
      const answer = await this.ask(member, signal, [
        `당신은 ${member.name}입니다. 아래 단체 대화를 정리하세요.`,
        '결정된 것 / 할 일(담당자 포함) / 아직 정해지지 않은 것 순서로 짧게 쓰세요.',
        '대화에 없는 내용은 추가하지 말고, 해당 항목이 없으면 "없음"이라고 쓰세요.',
      ].join('\n'), () => `[체험] 대화 ${this.visibleHistory().length}건이 있습니다. 실제 AI 모드에서는 결정된 것, 할 일, 남은 질문으로 정리합니다.`);
      this.post(member, answer);
    });
  }

  stop(): void {
    this.controller?.abort();
  }

  private async round(run: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (this.controller) throw new Error('직원들이 답하고 있습니다. 끝난 뒤 보내거나 중단하세요.');
    const controller = new AbortController();
    this.controller = controller;
    try {
      await run(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) this.deps.onNotice('대화를 중단했습니다.');
      // Stop at the first failure: the remaining calls would most likely fail and cost money too.
      else this.deps.onNotice(`답변을 받지 못해 대화를 멈췄습니다. ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.controller = null;
      this.deps.onTyping?.(null);
    }
  }

  private async ask(member: ChatMember, signal: AbortSignal, instructions: string, demo: () => string): Promise<string> {
    signal.throwIfAborted();
    this.deps.onTyping?.(member);
    const answer = this.deps.getMode() === 'demo'
      ? demo()
      : await this.deps.complete(`지금까지의 단체 대화:\n\n${this.transcript()}`, instructions, signal);
    signal.throwIfAborted();
    return answer;
  }

  private post(member: ChatMember | null, text: string): void {
    this.history.push({ speaker: member ? `${member.name}(${ROLE_LABELS[member.role]})` : USER, text, mode: this.deps.getMode() });
    this.history = this.history.slice(-MAX_HISTORY);
    this.deps.onMessage(member, text);
  }

  /** Canned demo replies must not become context for a real model. */
  private visibleHistory(): Entry[] {
    const mode = this.deps.getMode();
    return this.history.filter(entry => entry.mode === mode);
  }

  /** Older entries are shortened or dropped to fit; the request being answered never is. */
  private transcript(): string {
    const entries = this.visibleHistory().reverse();
    const request = entries.find(entry => entry.speaker === USER);
    const lines: string[] = [];
    let size = request?.text.length ?? 0;
    let full = false;
    for (const entry of entries) {
      if (entry === request) {
        lines.unshift(`[${entry.speaker}] ${entry.text}`);
        continue;
      }
      if (full) continue;
      const text = entry.text.length > MAX_ENTRY_CHARS ? `${entry.text.slice(0, MAX_ENTRY_CHARS)}… (이하 생략)` : entry.text;
      const line = `[${entry.speaker}] ${text}`;
      full = size + line.length > MAX_TRANSCRIPT_CHARS;
      if (full) continue;
      size += line.length;
      lines.unshift(line);
    }
    return lines.join('\n\n');
  }

  private replyInstructions(member: ChatMember): string {
    const colleagues = this.room.filter(other => other !== member).map(other => `@${other.name}(${ROLE_LABELS[other.role]})`);
    return [
      `당신은 단체 대화방의 ${ROLE_LABELS[member.role]} 담당 ${member.name}입니다. 사용자의 마지막 요청에 담당 역할의 관점으로 답하세요.`,
      getProfile(member.id)?.brief ?? '',
      '메신저 답장처럼 짧게 쓰고, 앞에서 나온 말을 반복하지 마세요. 이름 머리말은 붙이지 마세요.',
      `동료의 의견이 꼭 필요할 때만 @이름으로 부르세요. 부르면 그 동료가 이어서 답합니다. 동료: ${colleagues.join(', ')}`,
      '단순히 동료를 언급할 때는 @를 쓰지 마세요.',
    ].join('\n');
  }

  private demoReply(member: ChatMember, first: boolean): string {
    if (member.id === 'sunwoo') return '[체험] 업무 비서 선우입니다. 오늘 할 일을 마감이 가까운 일, 다른 사람의 답이 필요한 일, 나중에 해도 되는 일로 나눠 보세요.';
    const reviewer = this.room.find(other => other.role === AgentRole.QA);
    const base = `[체험] ${ROLE_LABELS[member.role]} 담당 ${member.name}입니다. 고정된 예시 답변이며 실제 AI가 아닙니다.`;
    return first && reviewer && reviewer !== member ? `${base} @${reviewer.name} 확인 부탁해요.` : base;
  }
}
