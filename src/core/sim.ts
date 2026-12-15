/**
 * 전투 시뮬레이션 — 렌더링(Phaser)과 완전히 분리된 순수 로직.
 * 같은 시드/입력이면 항상 같은 결과가 나오므로 테스트와 밸런스 검증에 그대로 쓴다.
 */
import {
  CRIT_MULTIPLIER, ENEMY_ATTACK_INTERVAL, SPAWN_INTERVAL, SPAWN_X, WALL_X,
  attackSpeedMultiplier, critChance, enemyBaseDamage, enemyBaseHp, enemyBaseReward,
  fortressMaxHp, goldMultiplier, heroDamage, isBossWave, priestDamageBonus, priestHealRatio, waveComposition,
} from './balance';
import type { GameState } from './state';
import { HEROES, HERO_BY_ID, HERO_IDS, type HeroId } from '../data/heroes';
import type { EnemyDef } from '../data/enemies';

export interface Enemy {
  uid: number;
  def: EnemyDef;
  x: number;
  /** 화면 표시용 세로 줄(0~2) */
  lane: number;
  hp: number;
  maxHp: number;
  damage: number;
  reward: number;
  attackCd: number;
}

export type BattleEvent =
  | { type: 'attack'; hero: HeroId; uid: number; x: number; lane: number; damage: number; crit: boolean }
  | { type: 'kill'; uid: number; x: number; lane: number; gold: number; boss: boolean }
  | { type: 'fortressHit'; damage: number }
  | { type: 'heal'; amount: number }
  | { type: 'waveStart'; wave: number; boss: boolean }
  | { type: 'waveClear'; wave: number }
  | { type: 'waveFail'; wave: number };

export type Phase = 'fighting' | 'cleared' | 'failed';

export interface Battle {
  wave: number;
  phase: Phase;
  phaseTimer: number;
  fortressHp: number;
  fortressMaxHp: number;
  enemies: Enemy[];
  queue: EnemyDef[];
  spawnTimer: number;
  heroCd: Record<HeroId, number>;
  healTimer: number;
  nextUid: number;
  /** 렌더러가 매 프레임 소비하고 비운다 */
  events: BattleEvent[];
}

const CLEAR_DELAY = 1.0;
const FAIL_DELAY = 2.0;
const FIRST_SPAWN_DELAY = 0.6;

export function createBattle(state: GameState): Battle {
  const b: Battle = {
    wave: state.wave,
    phase: 'fighting',
    phaseTimer: 0,
    fortressHp: 0,
    fortressMaxHp: 0,
    enemies: [],
    queue: [],
    spawnTimer: 0,
    heroCd: Object.fromEntries(HERO_IDS.map((id) => [id, 0])) as Record<HeroId, number>,
    healTimer: 0,
    nextUid: 1,
    events: [],
  };
  resetWave(state, b);
  return b;
}

export function resetWave(state: GameState, b: Battle): void {
  b.wave = state.wave;
  b.phase = 'fighting';
  b.phaseTimer = 0;
  b.fortressMaxHp = fortressMaxHp(state.upgrades.fortress);
  b.fortressHp = b.fortressMaxHp;
  b.enemies = [];
  b.queue = waveComposition(state.wave);
  b.spawnTimer = FIRST_SPAWN_DELAY;
  for (const id of HERO_IDS) b.heroCd[id] = 0;
  b.healTimer = HERO_BY_ID.priest.attackInterval;
  b.events.push({ type: 'waveStart', wave: state.wave, boss: isBossWave(state.wave) });
}

function spawn(state: GameState, b: Battle, def: EnemyDef, rng: () => number): void {
  const w = state.wave;
  const maxHp = enemyBaseHp(w) * def.hpMul;
  b.enemies.push({
    uid: b.nextUid++,
    def,
    x: SPAWN_X,
    lane: def.boss ? 1 : Math.floor(rng() * 3),
    hp: maxHp,
    maxHp,
    damage: enemyBaseDamage(w) * def.dmgMul,
    reward: enemyBaseReward(w) * def.rewardMul,
    attackCd: 0,
  });
}

/** 사거리 안에서 성채에 가장 가까운(맨 앞) 적 */
function frontTarget(b: Battle, range: number): Enemy | undefined {
  let best: Enemy | undefined;
  for (const e of b.enemies) {
    if (e.hp <= 0 || e.x - WALL_X > range) continue;
    if (!best || e.x < best.x) best = e;
  }
  return best;
}

export function step(state: GameState, b: Battle, dt: number, rng: () => number): void {
  state.stats.playTimeSec += dt;

  // 전투 중 성벽 강화 시 늘어난 최대 체력만큼 즉시 반영
  const maxHp = fortressMaxHp(state.upgrades.fortress);
  if (maxHp !== b.fortressMaxHp) {
    if (b.phase === 'fighting') b.fortressHp = Math.max(1, b.fortressHp + (maxHp - b.fortressMaxHp));
    b.fortressMaxHp = maxHp;
  }

  if (b.phase !== 'fighting') {
    b.phaseTimer -= dt;
    if (b.phaseTimer <= 0) {
      if (b.phase === 'cleared') {
        if (state.autoAdvance) {
          state.wave += 1;
          state.highestWave = Math.max(state.highestWave, state.wave);
        }
      } else {
        // 실패: 한 단계 뒤로 물러나 반복 사냥(파밍) 모드로 전환
        state.wave = Math.max(1, state.wave - 1);
        state.autoAdvance = false;
      }
      resetWave(state, b);
    }
    return;
  }

  // 1) 스폰
  b.spawnTimer -= dt;
  while (b.queue.length > 0 && b.spawnTimer <= 0) {
    spawn(state, b, b.queue.shift()!, rng);
    b.spawnTimer += SPAWN_INTERVAL;
  }

  // 2) 적 이동 / 성채 공격
  for (const e of b.enemies) {
    if (e.x > WALL_X) {
      e.x = Math.max(WALL_X, e.x - e.def.speed * dt);
    } else {
      e.attackCd -= dt;
      if (e.attackCd <= 0) {
        e.attackCd += ENEMY_ATTACK_INTERVAL;
        b.fortressHp -= e.damage;
        b.events.push({ type: 'fortressHit', damage: e.damage });
      }
    }
  }

  // 3) 영웅 공격
  const priestLv = state.heroLevels.priest;
  const dmgMul = 1 + priestDamageBonus(priestLv);
  const speedMul = attackSpeedMultiplier(state.upgrades.haste);
  const crit = critChance(state.upgrades.crit);
  for (const def of HEROES) {
    const level = state.heroLevels[def.id];
    if (level <= 0 || def.kind === 'support') continue;
    b.heroCd[def.id] -= dt * speedMul;
    if (b.heroCd[def.id] > 0) continue;
    const target = frontTarget(b, def.range);
    if (!target) { b.heroCd[def.id] = 0; continue; }
    b.heroCd[def.id] += def.attackInterval;
    const isCrit = crit > 0 && rng() < crit;
    const damage = heroDamage(def.id, level) * dmgMul * (isCrit ? CRIT_MULTIPLIER : 1);
    if (def.kind === 'splash') {
      const r = def.splashRadius ?? 0;
      for (const e of b.enemies) if (e.hp > 0 && Math.abs(e.x - target.x) <= r) e.hp -= damage;
    } else {
      target.hp -= damage;
    }
    b.events.push({ type: 'attack', hero: def.id, uid: target.uid, x: target.x, lane: target.lane, damage, crit: isCrit });
  }

  // 4) 사제 치유
  if (priestLv > 0) {
    b.healTimer -= dt * speedMul;
    if (b.healTimer <= 0) {
      const interval = HERO_BY_ID.priest.attackInterval;
      b.healTimer += interval;
      const amount = Math.min(b.fortressMaxHp - b.fortressHp, b.fortressMaxHp * priestHealRatio(priestLv) * interval);
      if (amount > 0) {
        b.fortressHp += amount;
        b.events.push({ type: 'heal', amount });
      }
    }
  }

  // 5) 처치 정산
  if (b.enemies.some((e) => e.hp <= 0)) {
    const gm = goldMultiplier(state.upgrades.gold);
    b.enemies = b.enemies.filter((e) => {
      if (e.hp > 0) return true;
      const gold = e.reward * gm;
      state.gold += gold;
      state.stats.totalGold += gold;
      state.stats.kills += 1;
      b.events.push({ type: 'kill', uid: e.uid, x: e.x, lane: e.lane, gold, boss: !!e.def.boss });
      return false;
    });
  }

  // 6) 승패 판정
  if (b.fortressHp <= 0) {
    b.fortressHp = 0;
    b.phase = 'failed';
    b.phaseTimer = FAIL_DELAY;
    b.events.push({ type: 'waveFail', wave: b.wave });
  } else if (b.queue.length === 0 && b.enemies.length === 0) {
    b.phase = 'cleared';
    b.phaseTimer = CLEAR_DELAY;
    b.events.push({ type: 'waveClear', wave: b.wave });
  }
}
