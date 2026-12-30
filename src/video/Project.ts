import { FORMAT, importShots, scenes, validateShots, type Shot } from './Storyboard';
import { sources, type Source, type Recording } from './Recording';

export const PROJECT = 'offis-storyboard-v2';
export type Binding = { index: number; kind: Source; start: number; digest: string };
export type Project = {
  format: typeof PROJECT; id: string; revision: number; wide: boolean;
  shots: Shot[]; bindings: Binding[];
};

export function newProject(shots: Shot[], wide = false): Project {
  return { format: PROJECT, id: crypto.randomUUID(), revision: 1, wide, shots, bindings: [] };
}

export function snapshot(project: Project, linked: ReadonlyMap<number, Recording>, pending: ReadonlyMap<number, Binding>): Project {
  const bindings = [...pending.values()];
  for (const [index, { kind, start, digest }] of linked) bindings.push({ index, kind, start, digest });
  return { ...project, shots: validateShots(project.shots), bindings: bindings.sort((a,b) => a.index - b.index) };
}

export function loadProject(text: string): Project {
  if (new TextEncoder().encode(text).length > 8192) throw new Error('8 KB 초과');
  const doc = JSON.parse(text);
  if (doc?.format === FORMAT) return newProject(importShots(text));
  const invalid = () => { throw new Error('프로젝트 정보가 잘못되었습니다.'); };
  if (doc?.format !== PROJECT || Object.keys(doc).length !== 6 || typeof doc.wide !== 'boolean' ||
      typeof doc.id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(doc.id) ||
      !Number.isSafeInteger(doc.revision) || doc.revision < 1 || doc.revision > 1e9 ||
      !Array.isArray(doc.bindings) || doc.bindings.length > 5) invalid();
  const shots = validateShots(doc.shots);
  const seen = new Set<number>();
  for (const b of doc.bindings) {
    if (!b || Object.keys(b).length !== 4 || !Number.isInteger(b.index) || seen.has(b.index)
      || b.index < 0 || b.index >= scenes.length - 1 || typeof b.kind !== 'string' || !Object.hasOwn(sources, b.kind)
      || !Number.isFinite(b.start) || b.start < 0 || !Number.isSafeInteger(b.start * 10)
      || (b.kind === 'still' && b.start !== 0) || typeof b.digest !== 'string' || !/^[a-f0-9]{64}$/.test(b.digest)) invalid();
    seen.add(b.index);
  }
  return { ...doc, shots };
}

export type Receipt = {
  role: 'pm' | 'research' | 'writer' | 'designer' | 'editor' | 'qa';
  sceneId: string;
  phase: 'edit' | 'attach' | 'approve' | 'confirm' | 'start' | 'finish' | 'cancel' | 'fail';
  relativeMs: number;
  mode: 'manual' | 'actual' | 'mock';
  version: number;
};

export const sceneId = (i: number) => scenes[i]?.[0] ?? (i === 6 ? 'opening' : i === 7 ? 'ending' : 'master');
