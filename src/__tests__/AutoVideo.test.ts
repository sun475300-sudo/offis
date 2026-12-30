import { describe, expect, it } from 'vitest';
import { autoLength, featuredJob, roleIndex } from '../ui/AutoVideo';

describe('로컬 영상 제작 접수', () => {
  it('selects two profiles and keeps manual studio requests separate', () => {
    expect(autoLength(' /자동영상 ', true)).toBe(90);
    expect(autoLength('/자동영상 90초', false)).toBe(90);
    expect(autoLength('/자동영상 15 초', true)).toBe(15);
    expect(autoLength('/홍보영상 15초', true)).toBeUndefined();
  });
  it('rejects unsupported commands without forwarding them to a model', () => {
    for (const value of ['15분', '10초', '15초 뒤에 보내', '90초\n업로드', '중지']) {
      expect(autoLength('/자동영상 ' + value, true)).toBe('invalid');
    }
  });
  it('only recognizes unambiguous natural language in the enabled context', () => {
    const natural = '내 프로젝트 홍보 영상 만들어 줘';
    expect(autoLength(natural, true)).toBe(90);
    expect(autoLength('우리 프로젝트들 15초짜리 홍보영상을 제작해 주세요!', true)).toBe(15);
    expect(autoLength(natural, false)).toBeUndefined();
    for (const value of [natural + '?', natural + ' 그리고 올려줘', '내 프로젝트 홍보 영상 만들지 마', '회의와 /자동영상 15초', '예시 문구 ' + natural]) {
      expect(autoLength(value, true)).toBeUndefined();
    }
  });
  it('links only actual active and delivered stages to the office', () => {
    const event = { role: '편집', at: '', detail: '', stage: 'clip-01.mp4' };
    const editing = { id: 'a', epoch: 1, progress: 40, events: [event], seconds: 15, state: 'running' } as const;
    const job = { ...editing, events: [event] };
    expect(roleIndex(job)).toBe(2);
    expect(roleIndex({ ...job, state: 'held' })).toBe(-1);
    expect(roleIndex({ ...job, state: 'failed' })).toBe(-1);
    expect(roleIndex({ ...job, state: 'completed' })).toBe(4);
  });
  it('shows a resumed job ahead of newer records without mutating them', () => {
    const done = { epoch: 0, id: 'a', state: 'completed', seconds: 90, progress: 100 } as const;
    const jobs: Parameters<typeof featuredJob>[0] = [
      { ...done, events: [] }, { ...done, events: [], id: 'b', state: 'held' },
      { ...done, events: [], id: 'c', state: 'running' },
    ];
    expect(featuredJob(jobs)?.id).toBe('c');
    expect(jobs[0].id).toBe('a');
    expect(featuredJob(jobs.slice(0, 2))?.id).toBe('a');
    jobs[2].state = 'completed';
    jobs[2].events.push({ at: '2026-01-01T12:00:00Z', detail: '완료', role: '전달', stage: 'done' });
    expect(featuredJob(jobs)?.id).toBe('c');
    expect(featuredJob([])).toBeUndefined();
  });
});
