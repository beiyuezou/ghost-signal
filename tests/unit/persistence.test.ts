import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { openDB } from 'idb';
import { _resetForTests, DB_NAME, defaultProgress, listReplays, loadAll, MAX_REPLAYS, migrateProgress, saveProgress, saveReplay, saveSettings } from '../../src/persistence/db';
import { defaultSettings, sanitizeSettings } from '../../src/config/settings';

beforeEach(async () => {
  await _resetForTests();
  await new Promise<void>((res) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = () => res();
  });
});

describe('persistence (R18)', () => {
  it('R18.1 saves and loads progress + settings', async () => {
    const p = { ...defaultProgress(), unlocked: ['tutorial', 'level1', 'level2'], best: { level1: { score: 1234, stars: 2, rate: 0.7 } }, warningAck: true };
    await saveProgress(p);
    await saveSettings({ ...defaultSettings(), lang: 'en', uiScale: 1.3 });
    await _resetForTests();
    const r = await loadAll();
    expect(r.progress.best.level1?.score).toBe(1234);
    expect(r.progress.unlocked).toContain('level2');
    expect(r.settings.lang).toBe('en');
    expect(r.settings.uiScale).toBe(1.3);
    expect(r.notice).toBeNull();
  });

  it('R18.1 keeps only the latest 10 black-box replays', async () => {
    for (let i = 0; i < 13; i++) {
      await saveReplay({ id: `r${i}`, levelId: 'level1', seed: i, createdAt: new Date(2026, 0, 1, 0, i).toISOString(), score: i, status: 'won', json: '{}' });
    }
    const list = await listReplays();
    expect(list.length).toBe(MAX_REPLAYS);
    expect(list[0]?.seed).toBe(12);
  });

  it('R18.2 migrates v1 saves', () => {
    const m = migrateProgress({ schemaVersion: 1, levels: { level2: { unlocked: true, best: 900 } }, tutorialDone: true });
    expect(m.migrated).toBe(true);
    expect(m.progress.unlocked).toContain('level2');
    expect(m.progress.best.level2?.score).toBe(900);
  });

  it('R18.2 resets corrupted or unknown-version saves without crashing', async () => {
    const db = await openDB(DB_NAME, 1, { upgrade: (d) => { d.createObjectStore('kv'); d.createObjectStore('replays', { keyPath: 'id' }); d.createObjectStore('errors', { keyPath: 'id' }); } });
    await db.put('kv', { schemaVersion: 99, garbage: true }, 'progress');
    await db.put('kv', 'not-an-object', 'settings');
    db.close();
    await _resetForTests();
    const r = await loadAll();
    expect(r.notice).toBe('saveReset');
    expect(r.progress).toEqual(defaultProgress());
    expect(r.settings.quality).toBe(defaultSettings().quality);
  });

  it('sanitizes bad settings values', () => {
    const s = sanitizeSettings({ quality: 'ultra', musicVolume: 7, uiScale: 0.2, keys: { pause: 'KeyP', bogus: 'X' } });
    expect(s.quality).toBe('medium');
    expect(s.musicVolume).toBe(1);
    expect(s.uiScale).toBe(1);
    expect(s.keys.pause).toBe('KeyP');
  });
});
