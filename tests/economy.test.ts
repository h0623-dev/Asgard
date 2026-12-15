import { describe, expect, it } from 'vitest';
import { createInitialState, deserialize, serialize } from '../src/core/state';
import {
  buyItem, buyLevel, canRebirth, canStarUp, quoteItem, rebirth, starUp, summon, summonRates, togglePartyMember,
} from '../src/core/economy';
import { itemCost, partyStats, rebirthStarsFor, REBIRTH_MIN_STAGE } from '../src/core/balance';
import { createRng } from '../src/core/rng';
import { CHARACTER_IDS, PARTY_SIZE, RARITY_RATE, SHARDS_FOR_NEXT_STAR, SUMMON_COST_1, SUMMON_COST_10 } from '../src/data/characters';
import { ITEM_BY_ID } from '../src/data/items';
import { rollGear, receiveGear, equipGear, salvageGear } from '../src/core/gear';
import { GEAR_GRADE_RATE, GEAR_INVENTORY_MAX } from '../src/data/gear';
import { SAVE_VERSION } from '../src/config';

describe('아이템 강화', () => {
  it('골드가 있으면 사고, 비용만큼 줄어든다', () => {
    const s = createInitialState(0);
    expect(buyItem(s, 'damage', 1)).toBe(false);
    s.gold = 1000;
    const cost = itemCost('damage', 0);
    expect(buyItem(s, 'damage', 1)).toBe(true);
    expect(s.items.damage).toBe(1);
    expect(s.gold).toBe(1000 - cost);
  });
  it('최대 레벨을 넘지 않는다', () => {
    const s = createInitialState(0);
    s.gold = 1e30;
    expect(buyItem(s, 'balloon', 'max')).toBe(true);
    expect(s.items.balloon).toBe(ITEM_BY_ID.balloon.maxLevel);
    expect(quoteItem(s, 'balloon', 1).maxed).toBe(true);
    expect(buyItem(s, 'balloon', 1)).toBe(false);
  });
  it('x10은 전액이 있어야 하고 max는 살 수 있는 만큼', () => {
    const s = createInitialState(0);
    s.gold = itemCost('damage', 0) + itemCost('damage', 1);
    expect(buyItem(s, 'damage', 10)).toBe(false);
    expect(buyItem(s, 'damage', 'max')).toBe(true);
    expect(s.items.damage).toBe(2);
    expect(s.gold).toBe(0);
  });
  it('강화하면 파티 능력치가 오른다', () => {
    const s = createInitialState(0);
    const before = partyStats(s);
    s.items.damage = 5;
    s.items.balloon = 2;
    s.items.power = 3;
    s.roster.dao.level = 10;
    const after = partyStats(s);
    expect(after.fighters[0].atk).toBeGreaterThan(before.fighters[0].atk * 5);
    expect(after.fighters[0].balloons).toBe(before.fighters[0].balloons + 2);
    expect(after.fighters[0].power).toBe(before.fighters[0].power + 3);
  });
});

describe('캐릭터', () => {
  it('보유하지 않은 캐릭터는 레벨업할 수 없다', () => {
    const s = createInitialState(0);
    s.gold = 1e6;
    expect(buyLevel(s, 'ethi', 1)).toBe(false);
    expect(buyLevel(s, 'dao', 10)).toBe(true);
    expect(s.roster.dao.level).toBe(11);
  });
  it('공개 확률표: 합이 1, 등급 확률과 일치', () => {
    const rates = summonRates();
    expect(rates.reduce((a, r) => a + r.rate, 0)).toBeCloseTo(1, 10);
    for (const rarity of ['common', 'rare', 'legend'] as const) {
      expect(rates.filter((r) => r.rarity === rarity).reduce((a, r) => a + r.rate, 0)).toBeCloseTo(RARITY_RATE[rarity], 10);
    }
  });
  it('뽑기: 보석 소모, 새 캐릭터는 파티에, 중복은 조각', () => {
    const s = createInitialState(0);
    s.gems = SUMMON_COST_10 * 20 + SUMMON_COST_1;
    expect(summon(s, 1, createRng(1))).toHaveLength(1);
    expect(s.gems).toBe(SUMMON_COST_10 * 20);
    const rng = createRng(9);
    for (let i = 0; i < 20; i++) summon(s, 10, rng);
    expect(s.gems).toBe(0);
    expect(summon(s, 1, rng)).toBeNull();
    expect(CHARACTER_IDS.filter((id) => s.roster[id].owned).length).toBeGreaterThanOrEqual(8);
    expect(s.party.length).toBe(PARTY_SIZE);
    const shards = CHARACTER_IDS.reduce((a, id) => a + s.roster[id].shards, 0);
    const owned = CHARACTER_IDS.filter((id) => s.roster[id].owned).length;
    expect(shards + owned - 2).toBe(201);
    expect(s.stats.summons).toBe(201);
  });
  it('뽑기 분포가 공개 확률과 맞는다', () => {
    const s = createInitialState(0);
    s.gems = SUMMON_COST_1 * 20000;
    const rng = createRng(3);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 20000; i++) for (const r of summon(s, 1, rng)!) counts[r.id] = (counts[r.id] ?? 0) + 1;
    for (const r of summonRates()) expect(Math.abs((counts[r.id] ?? 0) / 20000 - r.rate)).toBeLessThan(0.01);
  });
  it('조각으로 별을 올린다', () => {
    const s = createInitialState(0);
    expect(canStarUp(s, 'dao')).toBe(false);
    s.roster.dao.shards = SHARDS_FOR_NEXT_STAR[1];
    const before = partyStats(s).fighters[0].atk;
    expect(starUp(s, 'dao')).toBe(true);
    expect(s.roster.dao.star).toBe(2);
    expect(s.roster.dao.shards).toBe(0);
    expect(partyStats(s).fighters[0].atk).toBeGreaterThan(before);
  });
  it('파티: 보유 캐릭터만, 최대 인원, 마지막 한 명은 못 뺀다', () => {
    const s = createInitialState(0);
    expect(togglePartyMember(s, 'ethi')).toBe(false);
    expect(togglePartyMember(s, 'dao')).toBe(true);
    expect(togglePartyMember(s, 'bazzi')).toBe(false);
    expect(s.party).toEqual(['bazzi']);
    for (const id of CHARACTER_IDS) s.roster[id].owned = true;
    for (const id of CHARACTER_IDS) togglePartyMember(s, id);
    expect(s.party.length).toBe(PARTY_SIZE);
  });
});

describe('환생', () => {
  it('기준 스테이지 전에는 불가', () => {
    const s = createInitialState(0);
    s.highestStage = REBIRTH_MIN_STAGE - 1;
    expect(canRebirth(s)).toBe(false);
    expect(rebirth(s)).toBe(0);
  });
  it('진행을 초기화하고 별을 주며, 캐릭터·장비·보석은 남는다', () => {
    const s = createInitialState(0);
    s.highestStage = 60;
    s.stage = 58;
    s.gold = 1e9;
    s.gems = 77;
    s.items.damage = 40;
    s.roster.dao.level = 50;
    s.roster.ethi.owned = true;
    s.gear.equipped.hat = rollGear(s, 50, createRng(1));
    const before = partyStats(s).fighters[0].atk / (50 / 1);
    const stars = rebirth(s);
    expect(stars).toBe(rebirthStarsFor(60));
    expect(stars).toBeGreaterThan(0);
    expect(s.rebirthStars).toBe(stars);
    expect(s.stage).toBe(1);
    expect(s.highestStage).toBe(1);
    expect(s.gold).toBe(0);
    expect(s.items.damage).toBe(0);
    expect(s.roster.dao.level).toBe(1);
    expect(s.roster.ethi.owned).toBe(true);
    expect(s.gems).toBe(77);
    expect(s.gear.equipped.hat).not.toBeNull();
    expect(before).toBeGreaterThan(0);
  });
  it('환생 별은 더 멀리 갈수록 많다', () => {
    expect(rebirthStarsFor(REBIRTH_MIN_STAGE)).toBeGreaterThan(0);
    expect(rebirthStarsFor(80)).toBeGreaterThan(rebirthStarsFor(50));
  });
});

describe('장비', () => {
  it('등급 확률 합 1', () => {
    expect(GEAR_GRADE_RATE.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
  it('더 좋은 장비는 자동 장착, 가방이 차면 약한 것부터 분해', () => {
    const s = createInitialState(0);
    const rng = createRng(4);
    let equipped = 0;
    for (let i = 0; i < GEAR_INVENTORY_MAX + 20; i++) if (receiveGear(s, rollGear(s, 1 + i, rng), 100)) equipped++;
    expect(equipped).toBeGreaterThan(0);
    expect(s.gear.inventory.length).toBe(GEAR_INVENTORY_MAX);
    expect(s.gold).toBeGreaterThan(0);
    for (const g of s.gear.inventory) {
      const cur = s.gear.equipped[g.slot];
      expect(cur).not.toBeNull();
    }
  });
  it('직접 장착과 분해', () => {
    const s = createInitialState(0);
    const rng = createRng(2);
    const a = rollGear(s, 1, rng);
    const b = { ...rollGear(s, 1, rng), slot: a.slot, value: a.value / 2 };
    receiveGear(s, a, 10);
    receiveGear(s, b, 10);
    expect(s.gear.equipped[a.slot]?.id).toBe(a.id);
    expect(equipGear(s, b.id)).toBe(true);
    expect(s.gear.equipped[a.slot]?.id).toBe(b.id);
    expect(s.gear.inventory.map((g) => g.id)).toEqual([a.id]);
    expect(salvageGear(s, [a.id], 10)).toBeGreaterThan(0);
    expect(s.gear.inventory).toHaveLength(0);
  });
});

describe('저장', () => {
  it('저장 → 불러오기가 같다', () => {
    const s = createInitialState(0);
    s.gold = 123.5;
    s.stage = 7;
    s.highestStage = 9;
    s.roster.mos.owned = true;
    s.roster.mos.star = 3;
    s.party.push('mos');
    receiveGear(s, rollGear(s, 3, createRng(1)), 10);
    const back = deserialize(serialize(s, 5000), 6000);
    expect(back).toEqual({ ...s, lastSavedAt: 5000 });
  });
  it('손상 데이터는 기본값으로 고친다', () => {
    const raw = JSON.stringify({
      version: SAVE_VERSION, gold: -5, gems: 'x', stage: 0, highestStage: 3,
      items: { balloon: 99, damage: 3.7 }, roster: { dao: { level: -1, star: 99 } },
      party: ['ethi', 'dao', 'dao', 'nobody'], gear: { equipped: { hat: { slot: 'outfit', grade: 2 } }, inventory: [{ slot: 'hat', grade: 9, id: 40 }] },
    });
    const s = deserialize(raw, 0);
    expect(s.gold).toBe(0);
    expect(s.gems).toBe(0);
    expect(s.stage).toBe(1);
    expect(s.highestStage).toBe(3);
    expect(s.items.balloon).toBe(ITEM_BY_ID.balloon.maxLevel);
    expect(s.items.damage).toBe(3);
    expect(s.roster.dao).toEqual({ owned: true, level: 1, star: 5, shards: 0 });
    expect(s.party).toEqual(['dao']);
    expect(s.gear.equipped.hat).toBeNull();
    expect(s.gear.inventory[0].grade).toBe(4);
    expect(s.gear.nextId).toBe(41);
  });
  it('이전 버전(디펜스 시제품)과 깨진 문자열은 새로 시작', () => {
    expect(deserialize(JSON.stringify({ version: 1, gold: 999, wave: 30 }), 0)).toEqual(createInitialState(0));
    expect(deserialize('{oops', 0)).toEqual(createInitialState(0));
    expect(deserialize(null, 0)).toEqual(createInitialState(0));
  });
});
