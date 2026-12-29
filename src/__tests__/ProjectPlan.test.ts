import { describe, expect, it } from 'vitest';
import { directory } from '../agent/Directory';
import { demoProjectPlan, parseProjectPlan, projectPlanInstructions } from '../services/ProjectPlan';

const work = { agentId: 'research', task: '근거 표 작성', after: [] };
const plan = { brief: '조사 요약', steps: [work] };

describe('project planning', () => {
  it('accepts plain or fully fenced JSON and normalizes surrounding whitespace', () => {
    const raw = JSON.stringify({ brief: ' 조사 요약 ', steps: [{ ...work, task: ' 근거 표 작성\n' }] });
    for (const text of [raw, '```json\n' + raw + '\n```', '  ```\n' + raw + '\n```  ']) {
      expect(parseProjectPlan(text)).toEqual(plan);
    }
  });

  it('lists and accepts every local specialist, without third-party metadata', () => {
    expect(directory).toHaveLength(42);
    for (const { id, title } of directory) {
      const assigned = { ...plan, steps: [{ ...work, agentId: id }] };
      expect(parseProjectPlan(JSON.stringify(assigned))).toEqual(assigned);
      expect(projectPlanInstructions.split('\n')).toContain(`${id} · ${title}`);
    }
    expect(projectPlanInstructions).not.toContain('Cold Email for MyClaw');
    expect(projectPlanInstructions).toContain('선우');
  });

  it('enforces the complete schema, count and text limits before returning work', () => {
    const valid = { brief: '요'.repeat(1200), steps: [{ ...work, task: '하'.repeat(300) }] };
    expect(parseProjectPlan(JSON.stringify(valid))).toEqual(valid);
    for (const bad of [
      null, {}, [], { ...plan, extra: 1 }, { ...plan, brief: false }, { ...plan, brief: ' ' },
      { ...plan, brief: '요'.repeat(1201) }, { ...plan, steps: [] }, { ...plan, steps: Array(5).fill(work) },
      ...[null, {}, { ...work, extra: 1 }, { ...work, after: undefined }, { ...work, agentId: 'unknown' },
        { ...work, agentId: 123 }, { ...work, task: ' ' }, { ...work, task: '하'.repeat(301) },
      ].map(step => ({ ...plan, steps: [work, step] })),
    ]) expect(() => parseProjectPlan(JSON.stringify(bad))).toThrow(/[가-힣]/);
    for (const bad of ['invalid', '머리말 ' + JSON.stringify(plan), '```json\n' + JSON.stringify(plan)]) {
      expect(() => parseProjectPlan(bad)).toThrow(/JSON/);
    }
  });

  it('rejects self, forward, non-integer, repeated and zero-based dependency numbers', () => {
    for (const after of [null, '1', {}, [0], [-1], [1, 1], [3], [4], [1.5], ['2'], [false]]) {
      const invalid = { ...plan, steps: [work, work, { ...work, after }] };
      expect(() => parseProjectPlan(JSON.stringify(invalid))).toThrow(/선행 단계/);
    }
  });

  it('prepares design and copy in parallel, then hands both to the site agent', () => {
    const site = demoProjectPlan('우리 카페의 반응형 웹 사이트를 제작해 줘');
    expect(site.steps.map(({ agentId, after }) => [agentId, after])).toEqual([
      ['ds-1', []], ['ds-3', []], ['fe-1', [1, 2]],
    ]);
    expect(parseProjectPlan(JSON.stringify(site))).toEqual(site);
  });

  it('distinguishes the product to build from its subject', () => {
    const app = demoProjectPlan('식물 관리 앱을 만들어 줘');
    expect(app.steps.map(({ agentId, after }) => [agentId, after])).toEqual([
      ['pm-3', []], ['ds-1', [1]], ['be-2', [1]], ['be-1', [2, 3]],
    ]);
    expect(demoProjectPlan('채용 사이트 구축').steps.at(-1)?.agentId).toBe('fe-1');
    expect(demoProjectPlan('현재 웹사이트의 접근성 점검').steps[0].agentId).toBe('fe-4');
  });

  it('matches varied goals deterministically and reaches all specialists with valid plans', () => {
    const samples = [
      '웹사이트 제작', '모바일 앱 개발', '홍보 콘텐츠', '마케팅 캠페인', '경영 보고서', '영상 편집',
      'SEO 개선', '잠재 고객 영업', '화면 접근성', '디자인 평가', '아바타', '썸네일', '게임 아트', 'PR 검토',
      '인수 테스트', '사용 가이드', '회의록', '일일 브리핑', '후속 조치', 'AI 팀 구성', '가설 검증', '가격 변화',
      '경쟁사 분석', '시장 동향', '브랜드 언급', '제휴 제안', '영업 코칭', '비품 주문', '강연 초청', '지출',
      '인재 소싱', '면접 준비', '가족 일정', '화분 관리', '기타 요청',
    ];
    const seen = new Set<string>();
    for (const goal of samples) {
      const result = demoProjectPlan(goal);
      expect(result).toEqual(demoProjectPlan(goal));
      expect(parseProjectPlan(JSON.stringify(result))).toEqual(result);
      result.steps.forEach(({ agentId }) => seen.add(agentId));
    }
    expect(seen).toEqual(new Set(directory.map(agent => agent.id)));
  });
});
