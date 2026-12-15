import { HERO_IDS, type HeroId } from '../data/heroes';
import { UPGRADE_IDS, type UpgradeId } from '../data/upgrades';
import { SAVE_VERSION } from '../config';

/** 저장되는 영구 진행 상태 */
export interface GameState {
  version: number;
  gold: number;
  wave: number;
  highestWave: number;
  heroLevels: Record<HeroId, number>;
  upgrades: Record<UpgradeId, number>;
  /** 웨이브 클리어 시 다음 웨이브로 자동 진행 */
  autoAdvance: boolean;
  lastSavedAt: number;
  stats: { kills: number; totalGold: number; playTimeSec: number };
}

export function createInitialState(now: number = Date.now()): GameState {
  const heroLevels = Object.fromEntries(HERO_IDS.map((id) => [id, 0])) as Record<HeroId, number>;
  heroLevels.warrior = 1;
  const upgrades = Object.fromEntries(UPGRADE_IDS.map((id) => [id, 0])) as Record<UpgradeId, number>;
  return {
    version: SAVE_VERSION,
    gold: 0,
    wave: 1,
    highestWave: 1,
    heroLevels,
    upgrades,
    autoAdvance: true,
    lastSavedAt: now,
    stats: { kills: 0, totalGold: 0, playTimeSec: 0 },
  };
}

const finiteNum = (v: unknown, fallback: number, min = 0) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min ? v : fallback;
const intNum = (v: unknown, fallback: number, min = 0) => Math.floor(finiteNum(v, fallback, min));

/** 저장 문자열 → 상태. 손상되었거나 알 수 없는 값은 기본값으로 대체한다. */
export function deserialize(raw: string | null | undefined, now: number = Date.now()): GameState {
  const base = createInitialState(now);
  if (!raw) return base;
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    data = parsed as Record<string, unknown>;
  } catch {
    return base;
  }
  const heroes = (data.heroLevels ?? {}) as Record<string, unknown>;
  const ups = (data.upgrades ?? {}) as Record<string, unknown>;
  const stats = (data.stats ?? {}) as Record<string, unknown>;
  const wave = intNum(data.wave, 1, 1);
  const state: GameState = {
    version: SAVE_VERSION,
    gold: finiteNum(data.gold, 0),
    wave,
    highestWave: Math.max(wave, intNum(data.highestWave, 1, 1)),
    heroLevels: { ...base.heroLevels },
    upgrades: { ...base.upgrades },
    autoAdvance: typeof data.autoAdvance === 'boolean' ? data.autoAdvance : true,
    lastSavedAt: finiteNum(data.lastSavedAt, now),
    stats: {
      kills: intNum(stats.kills, 0),
      totalGold: finiteNum(stats.totalGold, 0),
      playTimeSec: finiteNum(stats.playTimeSec, 0),
    },
  };
  for (const id of HERO_IDS) state.heroLevels[id] = intNum(heroes[id], base.heroLevels[id]);
  state.heroLevels.warrior = Math.max(1, state.heroLevels.warrior);
  for (const id of UPGRADE_IDS) state.upgrades[id] = intNum(ups[id], 0);
  return state;
}

export function serialize(state: GameState, now: number = Date.now()): string {
  return JSON.stringify({ ...state, lastSavedAt: now });
}
