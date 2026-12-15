import { CHARACTER_IDS, PARTY_SIZE, STARTER_CHARACTERS, MAX_STAR, type CharacterId } from '../data/characters';
import { ITEM_IDS, ITEM_BY_ID, type ItemId } from '../data/items';
import { GEAR_SLOTS, GEAR_INVENTORY_MAX, type Gear, type GearSlot } from '../data/gear';
import { SAVE_VERSION, STARTING_GEMS } from '../config';

export interface CharacterState {
  owned: boolean;
  level: number;
  /** 별 등급 1~5 */
  star: number;
  /** 중복 획득 조각 */
  shards: number;
}

/** 저장되는 영구 진행 상태 */
export interface GameState {
  version: number;
  gold: number;
  /** 뽑기 재화 */
  gems: number;
  /** 환생 재화(영구 보너스) */
  rebirthStars: number;
  rebirths: number;
  stage: number;
  highestStage: number;
  /** 스테이지 클리어 시 다음 스테이지로 자동 진행(끄면 같은 스테이지 반복) */
  autoAdvance: boolean;
  items: Record<ItemId, number>;
  roster: Record<CharacterId, CharacterState>;
  party: CharacterId[];
  gear: { equipped: Record<GearSlot, Gear | null>; inventory: Gear[]; nextId: number };
  lastSavedAt: number;
  stats: { kills: number; boxes: number; totalGold: number; playTimeSec: number; summons: number };
}

export function createInitialState(now: number = Date.now()): GameState {
  const roster = Object.fromEntries(CHARACTER_IDS.map((id) => [id, { owned: false, level: 1, star: 1, shards: 0 }])) as Record<CharacterId, CharacterState>;
  for (const id of STARTER_CHARACTERS) roster[id].owned = true;
  return {
    version: SAVE_VERSION,
    gold: 0,
    gems: STARTING_GEMS,
    rebirthStars: 0,
    rebirths: 0,
    stage: 1,
    highestStage: 1,
    autoAdvance: true,
    items: Object.fromEntries(ITEM_IDS.map((id) => [id, 0])) as Record<ItemId, number>,
    roster,
    party: [...STARTER_CHARACTERS],
    gear: { equipped: { hat: null, outfit: null, trinket: null }, inventory: [], nextId: 1 },
    lastSavedAt: now,
    stats: { kills: 0, boxes: 0, totalGold: 0, playTimeSec: 0, summons: 0 },
  };
}

const finiteNum = (v: unknown, fallback: number, min = 0) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min ? v : fallback;
const intNum = (v: unknown, fallback: number, min = 0) => Math.floor(finiteNum(v, fallback, min));
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

function readGear(v: unknown): Gear | null {
  const g = obj(v);
  if (!GEAR_SLOTS.includes(g.slot as GearSlot)) return null;
  const grade = intNum(g.grade, 0);
  return {
    id: intNum(g.id, 0),
    slot: g.slot as GearSlot,
    grade: Math.min(4, grade) as Gear['grade'],
    tier: intNum(g.tier, 0),
    value: finiteNum(g.value, 0),
  };
}

/** 저장 문자열 → 상태. 손상되었거나 알 수 없는 값은 기본값으로 대체한다. 이전 버전(1, 디펜스 시제품)은 새로 시작한다. */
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
  if (data.version !== SAVE_VERSION) return base;

  const stats = obj(data.stats);
  const stage = intNum(data.stage, 1, 1);
  const state: GameState = {
    ...base,
    gold: finiteNum(data.gold, 0),
    gems: finiteNum(data.gems, 0),
    rebirthStars: intNum(data.rebirthStars, 0),
    rebirths: intNum(data.rebirths, 0),
    stage,
    highestStage: Math.max(stage, intNum(data.highestStage, 1, 1)),
    autoAdvance: typeof data.autoAdvance === 'boolean' ? data.autoAdvance : true,
    lastSavedAt: finiteNum(data.lastSavedAt, now),
    stats: {
      kills: intNum(stats.kills, 0),
      boxes: intNum(stats.boxes, 0),
      totalGold: finiteNum(stats.totalGold, 0),
      playTimeSec: finiteNum(stats.playTimeSec, 0),
      summons: intNum(stats.summons, 0),
    },
  };
  const items = obj(data.items);
  for (const id of ITEM_IDS) state.items[id] = Math.min(ITEM_BY_ID[id].maxLevel, intNum(items[id], 0));

  const roster = obj(data.roster);
  for (const id of CHARACTER_IDS) {
    const c = obj(roster[id]);
    state.roster[id] = {
      owned: c.owned === true || STARTER_CHARACTERS.includes(id),
      level: intNum(c.level, 1, 1),
      star: Math.min(MAX_STAR, intNum(c.star, 1, 1)),
      shards: intNum(c.shards, 0),
    };
  }
  const party = Array.isArray(data.party) ? data.party : [];
  state.party = [...new Set(party.filter((id): id is CharacterId => CHARACTER_IDS.includes(id as CharacterId) && state.roster[id as CharacterId].owned))].slice(0, PARTY_SIZE);
  if (state.party.length === 0) state.party = [...STARTER_CHARACTERS];

  const gear = obj(data.gear);
  const equipped = obj(gear.equipped);
  for (const slot of GEAR_SLOTS) {
    const g = readGear(equipped[slot]);
    state.gear.equipped[slot] = g && g.slot === slot ? g : null;
  }
  state.gear.inventory = (Array.isArray(gear.inventory) ? gear.inventory : []).map(readGear).filter((g): g is Gear => !!g).slice(0, GEAR_INVENTORY_MAX);
  const maxId = Math.max(0, ...state.gear.inventory.map((g) => g.id), ...GEAR_SLOTS.map((s) => state.gear.equipped[s]?.id ?? 0));
  state.gear.nextId = Math.max(intNum(gear.nextId, 1, 1), maxId + 1);
  return state;
}

export function serialize(state: GameState, now: number = Date.now()): string {
  return JSON.stringify({ ...state, lastSavedAt: now });
}
