import { describe, expect, it, vi } from 'vitest';
import { INITIAL_AGENTS, REVIEW_AGENTS } from '../agent/AgentData';
import { GroupChat, MAX_REPLIES_PER_ROUND } from '../core/GroupChat';

type Complete = (prompt: string, system: string, signal: AbortSignal) => Promise<string>;

function room(complete: Complete = async () => '네', startMode: 'demo' | 'live' = 'live') {
  const state = { mode: startMode };
  const said: Array<[string, string]> = [];
  const notices: string[] = [];
  const spy = vi.fn(complete);
  const chat = new GroupChat({
    members: [...INITIAL_AGENTS, ...REVIEW_AGENTS],
    complete: spy,
    getMode: () => state.mode,
    onMessage: (member, text) => said.push([member?.name ?? '나', text]),
    onNotice: text => notices.push(text),
  });
  return { chat, said, notices, spy, state };
}
const names = (text: string) => room().chat.mentions(text).map(member => member.name);

describe('group chat mentions', () => {
  it('resolves names, roles, ids and the whole room', () => {
    expect(names('@김철수 @백엔드 이거 봐줘')).toEqual(['김철수', '최민호']);
    expect(names('@qa-2님 확인')).toEqual(['문소연']);
    expect(names('@all 안녕')).toEqual(['임정호', '한지민', '김철수', '최민호', '황보경']);
    expect(names('@모두 안녕')).toHaveLength(5);
  });

  it('accepts attached Korean particles and prefers the longest name', () => {
    expect(names('@김철수님이 해주세요')).toEqual(['김철수']);
    expect(names('@보안/QA 엔지니어 봐줘')).toEqual(['보안/QA 엔지니어']);
    expect(names('@수석아키텍트 봐줘')).toEqual(['수석 아키텍트']);
  });

  it('ignores addresses, packages, unknown names and duplicates', () => {
    for (const text of ['user@all.com', '@types/node', '@allison', '@pm2/io', '@fe-12', '@없는사람', '메일 @ 주소']) {
      expect(names(text), text).toEqual([]);
    }
    expect(names('@김철수 @fe-1')).toEqual(['김철수']);
    expect(names('끝나면 @pm.')).toEqual(['임정호']);
  });
});

describe('group chat rounds', () => {
  it('calls Sunwoo as the work assistant by name in both modes', async () => {
    const demo = room(undefined, 'demo');
    await demo.chat.send('@선우 오늘 할 일은?');
    expect(demo.said[1]).toEqual(['선우', expect.stringContaining('업무 비서')]);
    expect(demo.spy).not.toHaveBeenCalled();
    const live = room();
    await live.chat.send('@선우 오늘 할 일은?');
    expect(live.spy.mock.calls[0][1]).toContain('업무 비서');
  });

  it('answers in order and gives later speakers the earlier replies', async () => {
    let n = 0;
    const { chat, said, spy } = room(async () => `답변${++n}`);
    await chat.send('@기획 @백엔드 일정은?');
    expect(said).toEqual([['나', '@기획 @백엔드 일정은?'], ['임정호', '답변1'], ['최민호', '답변2']]);
    expect(spy.mock.calls[1][0]).toContain('[임정호(기획)] 답변1');
    await chat.send('@검토 정리');
    expect(spy.mock.calls[2][0]).toContain('답변2');
  });

  it('lets an AI call a colleague but not the whole room or itself', async () => {
    const { chat, said } = room(async (_p, system) => system.includes('담당 김철수') ? '@all @김철수 @최민호 API 확인해줘' : '확인했어요');
    await chat.send('@김철수 화면 만들자');
    expect(said.map(([name]) => name)).toEqual(['나', '김철수', '최민호']);
  });

  it('bounds AIs that keep calling each other', async () => {
    const pair = room(async (_p, system) => system.includes('담당 김철수') ? '@최민호 ?' : '@김철수 ?');
    await pair.chat.send('@김철수 시작');
    expect(pair.spy).toHaveBeenCalledTimes(4);

    const everyone = room(async () => '@임정호 @한지민 @김철수 @최민호 @황보경 ?');
    await everyone.chat.send('@all 시작');
    expect(everyone.spy).toHaveBeenCalledTimes(MAX_REPLIES_PER_ROUND);
    expect(everyone.notices[0]).toContain('대화를 멈췄습니다');
  });

  it('stops the round at the first failure and stays usable', async () => {
    const { chat, notices, spy } = room(async () => { throw new Error('HTTP 502'); });
    await chat.send('@all 안녕');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(notices[0]).toContain('HTTP 502');
    expect(chat.busy).toBe(false);
  });

  it('discards a late reply after stop and rejects overlapping messages', async () => {
    let finish!: (text: string) => void;
    const { chat, said, notices, spy } = room(() => new Promise(resolve => { finish = resolve; }));
    const running = chat.send('@all 안녕');
    await expect(chat.send('@all 또')).rejects.toThrow('답하고 있습니다');
    chat.stop();
    finish('늦은 답');
    await running;
    expect(said).toHaveLength(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(notices).toEqual(['대화를 중단했습니다.']);
  });

  it('rejects a message that calls nobody', async () => {
    const { chat, said } = room();
    await expect(chat.send('@없는사람 안녕')).rejects.toThrow('찾지 못했습니다');
    expect(said).toEqual([]);
  });

  it('never calls the provider in demo mode nor leaks demo replies into live context', async () => {
    const { chat, said, spy, state } = room(async () => '실제', 'demo');
    await chat.send('@백엔드 예시질문');
    expect(spy).not.toHaveBeenCalled();
    expect(said.map(([name]) => name)).toEqual(['나', '최민호', '황보경']);
    expect(said.slice(1).every(([, text]) => text.startsWith('[체험]'))).toBe(true);
    state.mode = 'live';
    await chat.send('@백엔드 진짜질문');
    expect(spy.mock.calls[0][0]).toContain('진짜질문');
    expect(spy.mock.calls[0][0]).not.toMatch(/체험|예시질문/);
  });

  it('summarizes the shared conversation once, and refuses an empty one', async () => {
    const { chat, said, spy } = room(async (_p, system) => system.includes('정리하세요') ? '결정: 금요일' : '금요일 어때요');
    await expect(chat.summarize()).rejects.toThrow('정리할 대화가 없습니다');
    await chat.send('@기획 언제?');
    await chat.summarize();
    expect(spy.mock.calls[1][0]).toContain('금요일 어때요');
    expect(said.at(-1)).toEqual(['임정호', '결정: 금요일']);
  });

  it('gives every speaker the whole current request, however long the replies get', async () => {
    const { chat, spy } = room(async () => `${'가'.repeat(5000)} @임정호 @한지민 @김철수 @최민호 @황보경`);
    const request = `@all ${'나'.repeat(11_900)} 마지막조건`;
    await chat.send(request);
    expect(spy).toHaveBeenCalledTimes(MAX_REPLIES_PER_ROUND);
    for (const [prompt] of spy.mock.calls) expect(prompt).toContain(request);
  });

  it('keeps the prompt within the gateway limit for long conversations', async () => {
    const { chat, spy } = room(async () => '가'.repeat(12_000));
    for (let i = 0; i < 5; i++) await chat.send(`@all ${'나'.repeat(11_000)} ${i}`);
    expect(Math.max(...spy.mock.calls.map(([prompt]) => prompt.length))).toBeLessThan(30_000);
  });
});
