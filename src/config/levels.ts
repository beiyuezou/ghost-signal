import { validateLevel, type LevelConfig } from './levelSchema';
import tutorial from './levels/tutorial.json';
import level1 from './levels/level1.json';
import level2 from './levels/level2.json';
import level3 from './levels/level3.json';
import endless from './levels/endless.json';
import missionVerify from './levels/missionVerify.json';
import missionSupply from './levels/missionSupply.json';
import missionExtract from './levels/missionExtract.json';

const RAW: unknown[] = [tutorial, level1, level2, level3, endless, missionVerify, missionSupply, missionExtract];

function loadAll(): LevelConfig[] {
  const out: LevelConfig[] = [];
  for (const raw of RAW) {
    const r = validateLevel(raw);
    if (!r.ok) {
      const id = (raw as { id?: string }).id ?? '?';
      throw new Error(`Invalid level config "${id}": ${r.errors.join('; ')}`);
    }
    out.push(r.value);
  }
  return out.sort((a, b) => a.order - b.order);
}

/** Validated at module load (startup). */
export const LEVELS: readonly LevelConfig[] = loadAll();

export function getLevel(id: string): LevelConfig {
  const l = LEVELS.find((x) => x.id === id);
  if (!l) throw new Error(`Unknown level: ${id}`);
  return l;
}
