import { TASK_LIFECYCLE_TYPES, TaskStatus } from '../types';

export const REPLAY_LIMIT = 4 * 1024 * 1024;
export const REPLAY_FORMAT = 'offis-task-replay-v1';
type Kind = typeof TASK_LIFECYCLE_TYPES[number];
type Mode = 'actual' | 'demo';
type Entry = { kind: Kind; relativeMs: number };
type ReplayTask = { id: number; mode: Mode; status: TaskStatus; events: Entry[] };
export type TaskReplay = { format: typeof REPLAY_FORMAT; tasks: ReplayTask[] };

const invalid = (): never => { throw new Error('업무 기록 형식, 이벤트 순서 또는 시간 범위를 확인하세요.'); };
const obj = (x: unknown): Record<string, unknown> => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return invalid();
  return x as Record<string, unknown>;
};
const keys = (x: Record<string, unknown>, allowed: string[]) =>
  Object.keys(x).length === allowed.length && allowed.every(k => Object.hasOwn(x,k));
const ms = (x: unknown) => {
  if (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)) {
    const parsed = Date.parse(x);
    if (Number.isFinite(parsed) && new Date(parsed).toISOString() === x) return parsed;
  }
  if (typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x <= 8.64e15) return x;
  return invalid();
};
const status = (x: unknown): TaskStatus => {
  if (Object.values(TaskStatus).includes(x as TaskStatus)) return x as TaskStatus;
  return invalid();
};
const kind = (x: unknown): Kind => {
  if (TASK_LIFECYCLE_TYPES.includes(x as Kind)) return x as Kind;
  return invalid();
};

function entries(input: unknown, raw: boolean): Entry[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 2000) return invalid();
  const seen = new Set<string>();
  let preceding = -1;
  return input.map(item => {
    const e = obj(item);
    if (!raw && !keys(e,['kind','relativeMs'])) return invalid();
    const k = kind(raw ? e.type : e.kind);
    const t = raw ? ms(e.at) : e.relativeMs;
    if (typeof t !== 'number' || !Number.isSafeInteger(t) || t < preceding || t < 0 || t > 8.64e15) return invalid();
    const fingerprint = k + ':' + t;
    if (seen.has(fingerprint)) return invalid();
    seen.add(fingerprint);
    preceding = t;
    return {kind:k,relativeMs:t};
  });
}

export function parseReplay(text: string): TaskReplay {
  if (new TextEncoder().encode(text).length > REPLAY_LIMIT) return invalid();
  const doc = obj(JSON.parse(text));
  const companion = doc.format === REPLAY_FORMAT;
  if (companion && !keys(doc,['format','tasks'])) return invalid();
  const input = companion || doc.format === 'offis-tasks-v1' ? doc.tasks :
    doc.format === undefined ? [doc] : undefined;
  if (!Array.isArray(input) || !input.length || input.length > 50) return invalid();
  const ids = new Set<unknown>();
  let count = 0;
  let origin = Infinity;
  const tasks = input.map((item,i): ReplayTask => {
    const task = obj(item);
    if (companion ? (!keys(task,['id','mode','status','events']) || task.id !== i+1) :
      (typeof task.id !== 'string' || !task.id.length || task.id.length > 1024)) return invalid();
    if (ids.has(task.id)) return invalid();
    ids.add(task.id);
    const mode = companion ? task.mode : task.executionMode === 'live' ? 'actual' :
      task.executionMode === 'demo' ? 'demo' : undefined;
    if (mode !== 'actual' && mode !== 'demo') return invalid();
    const events = entries(companion ? task.events : task.history, !companion);
    if (events[0].kind !== 'registered' || events.slice(1).some(e=>e.kind === 'registered')) return invalid();
    if (!companion && ms(task.createdAt) !== events[0].relativeMs) return invalid();
    const finalStatus = status(task.status);
    const lastKind = events.at(-1)!.kind;
    const expectedStatus: Record<Kind,TaskStatus> = {
      registered:TaskStatus.Pending, assigned:TaskStatus.Assigned, started:TaskStatus.InProgress,
      completed:TaskStatus.Completed, failed:TaskStatus.Failed, cancelled:TaskStatus.Failed,
      interrupted:TaskStatus.Failed, retried:TaskStatus.Pending,
    };
    if (finalStatus !== expectedStatus[lastKind]) return invalid();
    for (let j=1;j<events.length;j++) {
      const before=events[j-1].kind, after=events[j].kind;
      const terminal = ['completed','failed','cancelled','interrupted'].includes(before);
      if ((terminal && (before==='completed' || after!=='retried')) ||
          (!terminal && after==='retried') ||
          (after==='assigned' && !['registered','retried'].includes(before)) ||
          (after==='started' && before!=='assigned')) return invalid();
    }
    if ((count += events.length) > 2000) return invalid();
    origin = Math.min(origin,events[0].relativeMs);
    return {id:i+1,mode,status:status(task.status),events};
  });
  if (companion && origin !== 0) return invalid();
  return {format:REPLAY_FORMAT,tasks:tasks.map(task => ({...task,
    events:task.events.map(e=>({...e,relativeMs:e.relativeMs-origin}))}))};
}

export function replayFrame(replay: TaskReplay, t: number) {
  const ordered = replay.tasks.flatMap(task=>task.events.map((e, index)=>({...e,id:task.id,mode:task.mode,index})))
    .sort((a,b)=>a.relativeMs-b.relativeMs || a.id-b.id || a.index-b.index);
  const durationMs = ordered.at(-1)!.relativeMs;
  const elapsedMs = Math.round(Math.min(1,Math.max(0,t)) * durationMs);
  const visible = ordered.filter(e=>e.relativeMs <= elapsedMs);
  return {elapsedMs,durationMs,total:ordered.length,visible,
    actual:replay.tasks.filter(task=>task.mode==='actual').length,
    demo:replay.tasks.filter(task=>task.mode==='demo').length};
}

const labels: Record<Kind,string> = {
  registered:'등록',assigned:'배정',started:'시작',completed:'완료',failed:'실패',
  cancelled:'취소',interrupted:'중단',retried:'재시도',
};
export function drawTaskReplay(c: CanvasRenderingContext2D,t: number,replay: TaskReplay) {
  const f = replayFrame(replay,t);
  c.fillStyle='#0c172b'; c.fillRect(0,0,1280,720);
  c.fillStyle='#d6e6fb'; c.font='bold 30px sans-serif';
  c.fillText('업무 기록 재현 · 원본 영상 아님',64,115);
  c.font='20px sans-serif'; c.fillText('최종 기록 모드: 실제 AI '+f.actual+'건 · 모의 분류 '+f.demo+'건 · 독립 검증 아님',64,151);
  c.fillText('시간 압축 재생 · 상대 시간 '+(f.elapsedMs/1000).toFixed(1)+' / '+(f.durationMs/1000).toFixed(1)+'초',64,185);
  c.fillText('표시 이벤트 '+f.visible.length+' / '+f.total,64,219);
  c.fillStyle='#293e59'; c.fillRect(64,239,1152,8);
  c.fillStyle='#6ee3bd'; c.fillRect(64,239,1152*f.visible.length/f.total,8);
  for (const [i,e] of f.visible.slice(-6).entries()) {
    const y=282+i*43;
    c.fillStyle='#172943'; c.fillRect(64,y-25,1152,36);
    c.fillStyle=e.mode==='actual'?'#6ee3bd':'#f9d991';
    c.font='bold 22px sans-serif';
    c.fillText('업무 '+String(e.id).padStart(2,'0')+'    '+(e.mode==='actual'?'최종 모드 실제 AI':'최종 모드 모의')+'    '+labels[e.kind],82,y);
    c.fillStyle='#d6e6fb'; c.font='20px monospace'; c.fillText('+'+(e.relativeMs/1000).toFixed(1)+'s',1000,y);
  }
}
