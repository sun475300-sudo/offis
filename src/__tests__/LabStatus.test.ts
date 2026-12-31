import { describe, expect, it } from 'vitest';
import { labRow, labScore } from '../ui/LabStatus';

const base = {
  id: 7, gameTitle: '피아노', methodTitle: '지도학습', characters: 16,
  gen: 40, targetGens: 100, isRate: true, scoreName: '정답률', unit: '문제',
  score: 0.864, best: 0.9, practice: 512000, startedAt: '2026-12-30 12:00:00',
};

describe('Lab row formatting', () => {
  it('shows a rate as a percentage and a score as a number with its unit', () => {
    expect(labScore(base)).toBe('86.4%');
    expect(labScore({ ...base, isRate: false, scoreName: '평균 점수', unit: '수', score: 18648 })).toBe('18,648 수');
  });

  it('says unmeasured instead of printing zero or NaN for a missing score', () => {
    expect(labScore({ ...base, score: null })).toBe('미측정');
    expect(labRow({ ...base, score: null })).toContain('미측정');
  });

  it('keeps the run identity, progress and target in the line', () => {
    const line = labRow(base);
    expect(line).toContain('#7 피아노 · 지도학습 · 캐릭터 16개 · 40세대');
    expect(line).toContain('목표 100세대');
    expect(line).toContain('정답률 86.4%');
  });
});
