import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import { applyPartyStats, createBattle, step, tapBalloon, type Battle } from '../src/core/sim';
import { createRng } from '../src/core/rng';
import { BOX, COLS, EMPTY, PILLAR, ROWS, idx } from '../src/core/board';
import { TAP_FUSE_SECONDS, TAP_MAX_CHARGES, TAP_RECHARGE_SECONDS, monsterHp } from '../src/core/balance';
import { isBossStage, stageLabel, chapterOf } from '../src/data/enemies';
import { SIM_STEP } from '../src/config';

function run(state = createInitialState(0), seconds: number, seed = 1, b?: Battle) {
  const rng = createRng(seed);
  const battle = b ?? createBattle(state, rng);
  const events: Battle['events'] = [];
  for (let t = 0; t < seconds; t += SIM_STEP) {
    step(state, battle, SIM_STEP, rng);
    events.push(...battle.events);
    battle.events.length = 0;
  }
  return { state, battle, events };
}

/** 빈 판: 캐릭터 한 명은 구석에 묶어 두고(전멸 판정 방지) 몬스터 하나만 남긴다 */
function bareBattle() {
  const state = createInitialState(0);
  const b = createBattle(state, createRng(1));
  b.cells = new Uint8Array(COLS * ROWS);
  const ch = b.chars[0];
  Object.assign(ch, { c: 0, r: 6, nc: 0, nr: 6, t: 0, speed: 0, balloons: 0 });
  b.chars = [ch];
  const mon = b.mons[0];
  Object.assign(mon, { c: 8, r: 0, nc: 8, nr: 0, t: 0, idle: 1e9, hp: 1e9, maxHp: 1e9 });
  b.mons = [mon];
  b.events.length = 0;
  return { state, b, mon };
}

describe('스테이지', () => {
  it('보스는 10스테이지마다, 표기는 장-번호', () => {
    expect(isBossStage(10)).toBe(true);
    expect(isBossStage(11)).toBe(false);
    expect(stageLabel(1)).toBe('1-1');
    expect(stageLabel(10)).toBe('1-10');
    expect(stageLabel(23)).toBe('3-3');
    expect(chapterOf(23)).toBe(chapterOf(21));
  });
  it('보스 스테이지에는 보스가 하나 있다', () => {
    const state = createInitialState(0);
    state.stage = 10;
    const b = createBattle(state, createRng(1));
    expect(b.mons.filter((m) => m.boss)).toHaveLength(1);
    expect(b.timeLimit).toBeLessThan(60);
  });
  it('같은 시드면 결과가 같다', () => {
    const a = run(undefined, 40, 5);
    const c = run(undefined, 40, 5);
    expect(a.state.gold).toBe(c.state.gold);
    expect(a.events.length).toBe(c.events.length);
  });
  it('새 계정은 1-1을 1분 안에 깨고 다음 스테이지로 간다', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { state, events } = run(undefined, 62, seed);
      const clear = events.find((e) => e.type === 'stageClear');
      expect(clear, `seed ${seed}`).toBeTruthy();
      expect(state.highestStage).toBeGreaterThanOrEqual(2);
      expect(state.gold).toBeGreaterThan(0);
      expect(state.stats.kills).toBeGreaterThanOrEqual(3);
      expect(state.stats.boxes).toBeGreaterThan(0);
    }
  });
  it('첫 클리어 보석은 한 번만', () => {
    const state = createInitialState(0);
    state.autoAdvance = false;
    const gems0 = state.gems;
    const { events } = run(state, 150, 2);
    const clears = events.filter((e) => e.type === 'stageClear');
    expect(clears.length).toBeGreaterThanOrEqual(2);
    expect(clears.filter((e) => e.type === 'stageClear' && e.firstClear)).toHaveLength(1);
    expect(state.stage).toBe(1);
    expect(state.gems).toBeGreaterThanOrEqual(gems0 + 2);
  });
  it('너무 센 스테이지는 실패하고 한 스테이지 뒤로, 자동 진행이 꺼진다', () => {
    const state = createInitialState(0);
    state.stage = 40;
    state.highestStage = 40;
    const { events } = run(state, 30, 1);
    const fails = events.filter((e) => e.type === 'stageFail');
    expect(fails[0]).toMatchObject({ stage: 40 });
    expect(state.stage).toBeLessThan(40);
    expect(state.highestStage).toBe(40);
    expect(state.autoAdvance).toBe(false);
  });
});

describe('파티', () => {
  it('전투 중 파티가 바뀌면 바로 들어오고 빠진다', () => {
    const state = createInitialState(0);
    const b = createBattle(state, createRng(1));
    expect(b.chars.map((c) => c.id)).toEqual(['dao', 'bazzi']);
    state.roster.ethi.owned = true;
    state.party.push('ethi');
    applyPartyStats(state, b);
    expect(b.chars.map((c) => c.id)).toEqual(['dao', 'bazzi', 'ethi']);
    const cells = new Set(b.chars.map((c) => idx(c.c, c.r)));
    expect(cells.size).toBe(3);
    state.party = ['ethi'];
    applyPartyStats(state, b);
    expect(b.chars.map((c) => c.id)).toEqual(['ethi']);
  });
  it('강화하면 싸우는 중인 캐릭터 능력치가 바로 오른다(체력 비율 유지)', () => {
    const state = createInitialState(0);
    const b = createBattle(state, createRng(1));
    const dao = b.chars[0];
    dao.hp = dao.maxHp / 2;
    const atk = dao.atk;
    state.items.damage = 10;
    state.roster.dao.level = 20;
    applyPartyStats(state, b);
    expect(dao.atk).toBeGreaterThan(atk * 5);
    expect(dao.hp / dao.maxHp).toBeCloseTo(0.5, 5);
  });
});

describe('물풍선', () => {
  it('터치 물풍선: 빈 칸에만, 충전 수만큼, 시간이 지나면 충전', () => {
    const { state, b } = bareBattle();
    b.cells[idx(3, 3)] = PILLAR;
    expect(tapBalloon(b, 3, 3)).toBe(false);
    expect(tapBalloon(b, 2, 2)).toBe(true);
    expect(tapBalloon(b, 2, 2)).toBe(false);
    for (let i = 1; i < TAP_MAX_CHARGES; i++) expect(tapBalloon(b, i * 2, 4)).toBe(true);
    expect(b.tapCharges).toBe(0);
    expect(tapBalloon(b, 8, 6)).toBe(false);
    expect(tapBalloon(b, -1, 0)).toBe(false);
    const rng = createRng(1);
    for (let t = 0; t < TAP_RECHARGE_SECONDS + 0.05; t += SIM_STEP) step(state, b, SIM_STEP, rng);
    expect(b.tapCharges).toBe(1);
  });
  it('물줄기가 몬스터를 맞히고, 상자를 부수고 골드를 준다', () => {
    const { state, b, mon } = bareBattle();
    Object.assign(mon, { c: 4, nc: 4, hp: 1000, maxHp: 1000 });
    b.cells[idx(2, 2)] = BOX;
    b.tapDamage = 7;
    b.tapPower = 3;
    expect(tapBalloon(b, 2, 0)).toBe(true);
    const rng = createRng(1);
    for (let t = 0; t < TAP_FUSE_SECONDS + 0.1; t += SIM_STEP) step(state, b, SIM_STEP, rng);
    expect(mon.hp).toBe(993);
    expect(b.cells[idx(2, 2)]).toBe(EMPTY);
    expect(state.stats.boxes).toBe(1);
    expect(state.gold).toBeGreaterThan(0);
  });
  it('연쇄: 물줄기에 닿은 물풍선은 바로 터진다', () => {
    const { state, b } = bareBattle();
    b.tapPower = 2;
    tapBalloon(b, 0, 2);
    tapBalloon(b, 2, 2);
    tapBalloon(b, 4, 2);
    b.balloons[1].timer = 99;
    b.balloons[2].timer = 99;
    const rng = createRng(1);
    const seen: string[] = [];
    for (let t = 0; t < TAP_FUSE_SECONDS + 0.1; t += SIM_STEP) {
      step(state, b, SIM_STEP, rng);
      for (const e of b.events) if (e.type === 'explode') seen.push(`${e.c}:${e.chain}`);
      b.events.length = 0;
    }
    expect(seen).toEqual(['0:false', '2:true', '4:true']);
    expect(b.balloons).toHaveLength(0);
  });
  it('몬스터 체력은 스테이지마다 오른다', () => {
    expect(monsterHp(2)).toBeGreaterThan(monsterHp(1));
    expect(monsterHp(50) / monsterHp(40)).toBeGreaterThan(5);
  });
});
