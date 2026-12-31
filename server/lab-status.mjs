/**
 * Read-only view of an AI Training Lab status file (results/lab-status.json).
 * The Lab owns the file; Offis only displays a bounded snapshot of it.
 */
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MAX_BYTES = 128 * 1024;
const MAX_RUNS = 20;
const GAMES = new Set(['piano', 'typing', '2048']);
const METHODS = new Set(['random', 'supervised', 'rl']);

const number = (value, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const maybeNumber = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const text = (value, fallback = '') =>
  typeof value === 'string' ? value.slice(0, 120) : fallback;

function cleanRun(run) {
  if (!run || typeof run !== 'object' || Array.isArray(run)) return null;
  if (!GAMES.has(run.game) || !METHODS.has(run.method)) return null;
  if (!Number.isInteger(run.id) || run.id < 1) return null;
  const gen = Math.max(0, Math.floor(number(run.gen)));
  const targetGens = Math.max(0, Math.floor(number(run.targetGens)));
  const score = maybeNumber(run.score);
  // A rate outside 0..1 cannot come from the Lab's own tables; keep the row but do not show it as a rate.
  const isRate = run.isRate === true && score !== null && score >= 0 && score <= 1;
  return {
    id: run.id,
    game: run.game,
    gameTitle: text(run.gameTitle, run.game),
    method: run.method,
    methodTitle: text(run.methodTitle, run.method),
    characters: Math.max(0, Math.floor(number(run.characters))),
    gen, targetGens, isRate,
    scoreName: text(run.scoreName),
    unit: text(run.unit),
    score, best: maybeNumber(run.best),
    practice: Math.max(0, Math.floor(number(run.practice))),
    startedAt: text(run.startedAt),
    elapsed: Math.max(0, number(run.elapsed)),
  };
}

/** Turn raw file text into a display model, or report why it cannot be used. */
export function parseLabStatus(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { return { available: false, reason: 'invalid-json' }; }
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.schemaVersion !== 1) {
    return { available: false, reason: 'unsupported-version' };
  }
  if (!Array.isArray(data.runs)) return { available: false, reason: 'invalid-runs' };
  const runs = [];
  for (const run of data.runs.slice(0, MAX_RUNS)) {
    const cleaned = cleanRun(run);
    if (cleaned) runs.push(cleaned);
  }
  return {
    available: true,
    publishedAt: text(data.publishedAt),
    runs,
    skipped: data.runs.length - runs.length,
  };
}

/** Turn the configured path into an absolute one. `~/` means the home folder; relative paths use `baseDir` (default: working directory). */
export function resolveStatusPath(statusPath, baseDir) {
  const value = typeof statusPath === 'string' ? statusPath.trim() : '';
  if (!value) return null;
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2));
  return path.resolve(baseDir || process.cwd(), value);
}

/**
 * Read the Lab status file. `statusPath` comes from server config only, never from a request.
 * Resolves to a model even when the file is missing or unreadable.
 */
export async function readLabStatus(statusPath, { baseDir } = {}) {
  const file = resolveStatusPath(statusPath, baseDir);
  if (!file) return { available: false, reason: 'not-configured' };
  let info;
  try { info = await readFile(file, { encoding: 'utf8' }); }
  catch (error) {
    if (error?.code === 'ENOENT') return { available: false, reason: 'missing' };
    return { available: false, reason: 'unreadable' };
  }
  if (Buffer.byteLength(info) > MAX_BYTES) return { available: false, reason: 'too-large' };
  return parseLabStatus(info);
}
