import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INITIAL_AGENTS, REVIEW_AGENTS } from '../agent/AgentData';
import { categories, directory, findProfiles, getProfile } from '../agent/Directory';

describe('agent directory', () => {
  it('lists all 42 roles once, with a matching role and a task example', () => {
    const staff = [...INITIAL_AGENTS, ...REVIEW_AGENTS];
    expect(directory).toHaveLength(42);
    expect(new Set(directory.map(entry => entry.title))).toHaveLength(42);
    expect(new Set(directory.map(entry => entry.id))).toHaveLength(42);
    for (const { id } of directory) {
      const { role } = staff.find(employee => employee.id === id)!;
      const profile = getProfile(id);
      expect(profile).toMatchObject({ role, example: expect.stringMatching(/\S/), title: expect.stringMatching(/\S/) });
      expect(categories.slice(1)).toContain(profile?.category);
    }
  });

  it('keeps the public template metadata separate from executable instructions', () => {
    expect(new Set(directory.map(agent => agent.reference.slug))).toHaveLength(42);
    for (const agent of directory) {
      expect(agent.input).toBeTruthy();
      expect(agent.review).toBeTruthy();
      expect(agent.brief).toContain(agent.input);
      expect(agent.brief).toContain(agent.review);
      expect(agent.reference.skills.length).toBeGreaterThan(0);
      for (const schedule of agent.reference.schedules) expect(agent.brief).not.toContain(schedule);
    }
    expect(findProfiles('전체', 'Google Calendar')).toContain(getProfile('sunwoo'));
    expect(findProfiles('전체', '평일 아침 브리핑')).toEqual([getProfile('sunwoo')]);
    expect(getProfile('plants')?.reference.apps).toEqual([]);
  });

  it('matches the 42 cited roles including input, result, skills, apps and reminders', () => {
    const comparison = readFileSync(new URL('../../docs/MYCLAW-ROLES.md', import.meta.url), 'utf8');
    const rows = comparison.split(/\r?\n/).filter(line => line.startsWith('| ['))
      .map(line => line.slice(2, -2).split(' | '));
    expect(rows).toHaveLength(42);
    for (const { title, input, deliverable, reference } of directory) {
      const source = '[' + title + '](https://myclaw.ai/ko/agents/' + reference.slug + ')';
      expect(rows.find(row => row[0] === source), title).toEqual([
        source, input + ' → ' + deliverable, reference.skills.join(' · '),
        reference.apps.join(' · ') || '—', reference.schedules.join('<br>') || '—',
      ]);
    }
  });

  it('combines role filters with Korean names, keywords and IDs', () => {
    expect(findProfiles('비서·기획', ' 선 우 ')).toEqual([getProfile('sunwoo')]);
    expect(findProfiles('전체', '일일 실행 브리핑')).toContain(getProfile('sunwoo'));
    expect(findProfiles('디자인', '선우')).toEqual([]);
    expect(findProfiles('개발', 'FE-1')).toEqual([getProfile('fe-1')]);
    expect(findProfiles('전체', '')).toEqual(directory);
  });
});
