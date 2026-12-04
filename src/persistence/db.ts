/** IndexedDB persistence with schema versions, migration and corruption reset (R18). */
import { openDB, type IDBPDatabase } from 'idb';
import { sanitizeSettings, type Settings } from '../config/settings';

export const DB_NAME = 'ghost-signal';
export const DB_VERSION = 1;
export const PROGRESS_VERSION = 2;
export const MAX_REPLAYS = 10;

export interface BestRecord {
  score: number;
  stars: number;
  rate: number;
}

export interface Progress {
  schemaVersion: number;
  unlocked: string[];
  best: Record<string, BestRecord>;
  tutorialDone: boolean;
  warningAck: boolean;
}

export interface StoredReplay {
  id: string;
  levelId: string;
  seed: number;
  createdAt: string;
  score: number;
  status: string;
  json: string;
}

export interface LoadResult {
  progress: Progress;
  settings: Settings;
  notice: string | null;
}

export function defaultProgress(): Progress {
  return { schemaVersion: PROGRESS_VERSION, unlocked: ['tutorial', 'level1'], best: {}, tutorialDone: false, warningAck: false };
}

/** v1 stored `levels: {id: {unlocked, best}}`; v2 flattens it. */
export function migrateProgress(raw: unknown): { progress: Progress; migrated: boolean; reset: boolean } {
  if (typeof raw !== 'object' || raw === null) return { progress: defaultProgress(), migrated: false, reset: raw !== undefined };
  const o = raw as Record<string, unknown>;
  if (o.schemaVersion === PROGRESS_VERSION) {
    const p = o as unknown as Progress;
    const ok = Array.isArray(p.unlocked) && typeof p.best === 'object' && p.best !== null;
    if (!ok) return { progress: defaultProgress(), migrated: false, reset: true };
    return {
      progress: {
        schemaVersion: PROGRESS_VERSION,
        unlocked: Array.from(new Set(['tutorial', 'level1', ...p.unlocked.filter((x) => typeof x === 'string')])),
        best: p.best,
        tutorialDone: !!p.tutorialDone,
        warningAck: !!p.warningAck,
      },
      migrated: false,
      reset: false,
    };
  }
  if (o.schemaVersion === 1 && typeof o.levels === 'object' && o.levels !== null) {
    const levels = o.levels as Record<string, { unlocked?: boolean; best?: number }>;
    const p = defaultProgress();
    for (const [id, l] of Object.entries(levels)) {
      if (l.unlocked) p.unlocked.push(id);
      if (typeof l.best === 'number') p.best[id] = { score: l.best, stars: 0, rate: 0 };
    }
    p.unlocked = Array.from(new Set(p.unlocked));
    p.tutorialDone = !!o.tutorialDone;
    p.warningAck = !!o.warningAck;
    return { progress: p, migrated: true, reset: false };
  }
  return { progress: defaultProgress(), migrated: false, reset: true };
}

type Stores = 'kv' | 'replays' | 'errors';
let dbp: Promise<IDBPDatabase> | null = null;
let memory: Map<string, unknown> | null = null; // fallback when IndexedDB is unavailable
const memReplays: StoredReplay[] = [];

function db(): Promise<IDBPDatabase> {
  if (!dbp) {
    dbp = openDB(DB_NAME, DB_VERSION, {
      upgrade(d) {
        const names: Stores[] = ['kv', 'replays', 'errors'];
        for (const n of names) {
          if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, n === 'kv' ? undefined : { keyPath: 'id' });
        }
      },
    });
  }
  return dbp;
}

async function safe<T>(fn: () => Promise<T>, fallback: () => T): Promise<T> {
  if (memory) return fallback();
  try {
    return await fn();
  } catch {
    memory = memory ?? new Map();
    return fallback();
  }
}

export async function loadAll(): Promise<LoadResult> {
  let notice: string | null = null;
  const rawProgress = await safe(async () => (await db()).get('kv', 'progress') as Promise<unknown>, () => memory?.get('progress'));
  const rawSettings = await safe(async () => (await db()).get('kv', 'settings') as Promise<unknown>, () => memory?.get('settings'));
  const m = migrateProgress(rawProgress);
  if (m.reset) notice = 'saveReset';
  else if (m.migrated) notice = 'saveMigrated';
  const settings = sanitizeSettings(rawSettings);
  if (m.reset || m.migrated) await saveProgress(m.progress);
  return { progress: m.progress, settings, notice };
}

export async function saveProgress(p: Progress): Promise<void> {
  await safe(async () => void (await (await db()).put('kv', p, 'progress')), () => void memory?.set('progress', p));
}

export async function saveSettings(s: Settings): Promise<void> {
  await safe(async () => void (await (await db()).put('kv', s, 'settings')), () => void memory?.set('settings', s));
}

export async function saveReplay(r: StoredReplay): Promise<void> {
  await safe(
    async () => {
      const d = await db();
      await d.put('replays', r);
      const all = (await d.getAll('replays')) as StoredReplay[];
      all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      for (const old of all.slice(MAX_REPLAYS)) await d.delete('replays', old.id);
    },
    () => {
      memReplays.unshift(r);
      memReplays.splice(MAX_REPLAYS);
    },
  );
}

export async function listReplays(): Promise<StoredReplay[]> {
  return safe(
    async () => {
      const all = (await (await db()).getAll('replays')) as StoredReplay[];
      return all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, MAX_REPLAYS);
    },
    () => memReplays.slice(),
  );
}

export async function logError(message: string, stack: string | undefined): Promise<void> {
  const rec = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, message, stack: stack ?? '', at: new Date().toISOString() };
  await safe(async () => void (await (await db()).put('errors', rec)), () => undefined);
}

/** Test hook: forget the cached connection. */
export async function _resetForTests(): Promise<void> {
  if (dbp) {
    try {
      (await dbp).close();
    } catch {
      /* never opened */
    }
  }
  dbp = null;
  memory = null;
  memReplays.length = 0;
}
