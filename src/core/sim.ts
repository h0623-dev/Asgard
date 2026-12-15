/**
 * 스테이지 전투 시뮬레이션: 렌더링(Phaser)과 완전히 분리된 순수 로직.
 * 같은 시드/입력이면 항상 같은 결과가 나오므로 테스트와 밸런스 검증에 그대로 쓴다.
 *
 * 규칙 요약(크레이지아케이드 방식)
 * - 격자 맵에 기둥(안 부서짐), 상자(부서짐), 몬스터가 있다. 파티는 왼쪽 끝에서 시작한다.
 * - 캐릭터는 몬스터가 물줄기에 닿을 자리로 걸어가 물풍선을 놓고, 터지기 전에 피한다.
 * - 물풍선은 심지 시간이 지나면 십자로 터진다. 물줄기는 기둥에서 멈추고, 상자는 부수고 멈춘다.
 *   다른 물풍선에 닿으면 그 물풍선도 바로 터진다(연쇄).
 * - 물풍선은 캐릭터와 몬스터가 지나갈 수 없는 장애물이다. 캐릭터는 물줄기에 다치지 않는다(방치형 편의).
 * - 몬스터는 가장 가까운 캐릭터를 쫓아와 붙으면 공격한다.
 * - 몬스터를 모두 잡으면 클리어, 캐릭터가 모두 쓰러지거나 시간이 다 되면 실패(한 스테이지 뒤로).
 * - 플레이어는 빈 칸을 터치해 물풍선을 더 놓을 수 있다(충전식).
 */
import {
  BOSS_STAGE_TIME, BOX_GEM_CHANCE, MONSTER_AGGRO, BOX_ITEM_CHANCE, GEAR_DROP_CHANCE, MAX_BALLOONS, MAX_POWER, MONSTER_ATTACK_INTERVAL,
  STAGE_TIME, STREAM_SECONDS, TAP_FUSE_SECONDS, TAP_MAX_CHARGES, TAP_RECHARGE_SECONDS,
  boxCount, boxGold, firstClearGems, monsterCount, monsterDamage, monsterGold, monsterHp, partyStats, stageGoldEstimate,
} from './balance';
import {
  BOSS_SPAWN, BOX, COLS, DIRS, EMPTY, PARTY_SPAWNS, ROWS, blastArms, blastCells, bfsDistances, bfsFirstStep, generateLayout, idx, inBounds,
  type Dir,
} from './board';
import { rollGear, receiveGear } from './gear';
import type { GameState } from './state';
import type { CharacterId } from '../data/characters';
import type { Gear } from '../data/gear';
import { ENEMY_BY_ID, chapterOf, isBossStage, type EnemyDef } from '../data/enemies';

export type Facing = 'left' | 'right' | 'up' | 'down';

interface Mover {
  uid: number;
  /** 지금 칸 */
  c: number;
  r: number;
  /** 가는 중인 칸(멈춰 있으면 c,r 과 같음) */
  nc: number;
  nr: number;
  /** 다음 칸까지 진행도 0~1 */
  t: number;
  speed: number;
  hp: number;
  maxHp: number;
  facing: Facing;
}

export interface CharUnit extends Mover {
  id: CharacterId;
  atk: number;
  balloons: number;
  power: number;
  fuse: number;
  tough: boolean;
  /** 지금 놓여 있는 내 물풍선 수 */
  active: number;
  ko: boolean;
}

export interface MonUnit extends Mover {
  def: EnemyDef;
  /** 다음 판단까지 쉬는 시간 */
  idle: number;
  damage: number;
  reward: number;
  attackCd: number;
  boss: boolean;
}

export interface Balloon {
  id: number;
  c: number;
  r: number;
  timer: number;
  power: number;
  damage: number;
  /** 놓은 캐릭터 uid, 터치 물풍선은 -1 */
  owner: number;
}

export interface Stream {
  cells: number[];
  timeLeft: number;
  damage: number;
  hit: Set<number>;
}

export type StageItem = 'balloon' | 'power' | 'speed';

export type BattleEvent =
  | { type: 'stageStart'; stage: number; boss: boolean }
  | { type: 'place'; id: number; c: number; r: number; tap: boolean }
  | { type: 'explode'; id: number; c: number; r: number; power: number; arms: Record<Dir, number>; chain: boolean }
  | { type: 'hit'; uid: number; damage: number }
  | { type: 'kill'; uid: number; c: number; r: number; gold: number; boss: boolean }
  | { type: 'box'; c: number; r: number; gold: number; gems: number; item?: StageItem }
  | { type: 'charHit'; uid: number; damage: number }
  | { type: 'ko'; uid: number }
  | { type: 'stageClear'; stage: number; firstClear: boolean; gems: number; gear?: Gear; gearEquipped?: boolean }
  | { type: 'stageFail'; stage: number; reason: 'ko' | 'time' };

export type Phase = 'fighting' | 'cleared' | 'failed';

export interface Battle {
  stage: number;
  phase: Phase;
  phaseTimer: number;
  timeLeft: number;
  timeLimit: number;
  cells: Uint8Array;
  chars: CharUnit[];
  mons: MonUnit[];
  balloons: Balloon[];
  streams: Stream[];
  goldMul: number;
  chainBonus: number;
  healRate: number;
  tapCharges: number;
  tapRecharge: number;
  tapDamage: number;
  tapPower: number;
  /** 상자에서 주운 이번 스테이지 한정 아이템 */
  stageBuff: Record<StageItem, number>;
  nextUid: number;
  nextBalloonId: number;
  /** 렌더러가 매 프레임 소비하고 비운다 */
  events: BattleEvent[];
}

const CLEAR_DELAY = 1.4;
const FAIL_DELAY = 2.0;

export function createBattle(state: GameState, rng: () => number): Battle {
  const b: Battle = {
    stage: state.stage, phase: 'fighting', phaseTimer: 0, timeLeft: 0, timeLimit: 0,
    cells: new Uint8Array(COLS * ROWS), chars: [], mons: [], balloons: [], streams: [],
    goldMul: 1, chainBonus: 0, healRate: 0,
    tapCharges: TAP_MAX_CHARGES, tapRecharge: 0, tapDamage: 0, tapPower: 1,
    stageBuff: { balloon: 0, power: 0, speed: 0 },
    nextUid: 1, nextBalloonId: 1, events: [],
  };
  resetStage(state, b, rng);
  return b;
}

/** 현재 state.stage 로 맵과 유닛을 새로 깐다 */
export function resetStage(state: GameState, b: Battle, rng: () => number): void {
  const stage = state.stage;
  const boss = isBossStage(stage);
  const chapter = chapterOf(stage);
  const layout = generateLayout(boxCount(stage), monsterCount(stage), boss, rng);
  b.stage = stage;
  b.phase = 'fighting';
  b.phaseTimer = 0;
  b.timeLimit = boss ? BOSS_STAGE_TIME : STAGE_TIME;
  b.timeLeft = b.timeLimit;
  b.cells = layout.cells;
  b.balloons = [];
  b.streams = [];
  b.stageBuff = { balloon: 0, power: 0, speed: 0 };
  b.tapCharges = TAP_MAX_CHARGES;
  b.tapRecharge = 0;
  applyPartyStats(state, b, true);

  b.mons = [];
  let minionIndex = 0;
  for (const [c, r] of layout.monsterSpawns) {
    const isBoss = boss && c === BOSS_SPAWN[0] && r === BOSS_SPAWN[1] && !b.mons.some((m) => m.boss);
    let def: EnemyDef;
    if (isBoss) def = ENEMY_BY_ID[chapter.boss];
    else {
      // 장 안 순서에 따라 기본 → 빠름 → 단단함이 섞인다
      const inChapter = ((stage - 1) % 10) + 1;
      const pool = inChapter >= 6 ? [0, 1, 2] : inChapter >= 3 ? [0, 0, 1] : [0];
      def = ENEMY_BY_ID[chapter.minions[pool[minionIndex++ % pool.length]]];
    }
    const hp = monsterHp(stage) * def.hpMul;
    b.mons.push({
      uid: b.nextUid++, c, r, nc: c, nr: r, t: 0, speed: def.speed, hp, maxHp: hp, facing: 'left',
      def, idle: 0.5 + rng(), damage: monsterDamage(stage) * def.dmgMul, reward: monsterGold(stage) * def.rewardMul, attackCd: MONSTER_ATTACK_INTERVAL, boss: isBoss,
    });
  }
  b.events.push({ type: 'stageStart', stage, boss });
}

/** 파티 구성/강화가 바뀌면 능력치를 다시 계산한다. spawn=true 면 캐릭터를 새로 세운다. */
export function applyPartyStats(state: GameState, b: Battle, spawn = false): void {
  const ps = partyStats(state);
  b.goldMul = ps.goldMul;
  b.chainBonus = ps.chainBonus;
  b.healRate = ps.healRate;
  b.tapDamage = ps.tapDamage;
  b.tapPower = Math.min(MAX_POWER, ps.tapPower + b.stageBuff.power);
  const makeUnit = (f: (typeof ps.fighters)[number], c: number, r: number): CharUnit => ({
    uid: b.nextUid++, id: f.id, c, r, nc: c, nr: r, t: 0, speed: f.speed, hp: f.maxHp, maxHp: f.maxHp, facing: 'right',
    atk: f.atk, balloons: f.balloons, power: f.power, fuse: f.fuse, tough: f.tough, active: 0, ko: false,
  });
  if (spawn) {
    b.chars = ps.fighters.map((f, i) => {
      const [c, r] = PARTY_SPAWNS[i % PARTY_SPAWNS.length];
      return makeUnit(f, c, r);
    });
    return;
  }
  // 전투 중 파티가 바뀌면 빠진 캐릭터는 내보내고 새 캐릭터는 왼쪽 빈 칸에서 들어온다
  b.chars = b.chars.filter((ch) => ps.fighters.some((f) => f.id === ch.id));
  for (const f of ps.fighters) {
    if (b.chars.some((ch) => ch.id === f.id)) continue;
    const taken = new Set(b.chars.map((ch) => occCell(ch)));
    const free = (c: number, r: number) => b.cells[idx(c, r)] === EMPTY && !balloonAt(b, idx(c, r)) && !taken.has(idx(c, r));
    let spot = PARTY_SPAWNS.find(([c, r]) => free(c, r));
    for (let c = 0; !spot && c < COLS; c++) for (let r = 0; !spot && r < ROWS; r++) if (free(c, r)) spot = [c, r];
    if (spot) b.chars.push(makeUnit(f, spot[0], spot[1]));
  }
  // 같은 캐릭터는 수치만 갱신(체력 비율 유지)
  for (const ch of b.chars) {
    const f = ps.fighters.find((x) => x.id === ch.id);
    if (!f) continue;
    const ratio = ch.maxHp > 0 ? ch.hp / ch.maxHp : 1;
    ch.atk = f.atk;
    ch.maxHp = f.maxHp;
    if (!ch.ko) ch.hp = Math.max(1, f.maxHp * ratio);
    ch.speed = f.speed * (1 + 0.1 * b.stageBuff.speed);
    ch.balloons = Math.min(MAX_BALLOONS, f.balloons + b.stageBuff.balloon);
    ch.power = Math.min(MAX_POWER, f.power + b.stageBuff.power);
    ch.fuse = f.fuse;
    ch.tough = f.tough;
  }
}

// ── 보조 함수 ───────────────────────────────────
/** 판정용 칸: 이동 절반을 넘으면 다음 칸 */
const occCell = (m: Mover) => (m.t < 0.5 ? idx(m.c, m.r) : idx(m.nc, m.nr));
const moving = (m: Mover) => m.c !== m.nc || m.r !== m.nr;

/** 몬스터가 차지하는 칸들(보스는 3x3). 칸 사이를 걷는 중이면 양쪽 칸 모두 맞는다 */
function monsterCells(m: MonUnit, out: number[]): void {
  const center = occCell(m);
  if (!m.boss) {
    out.push(idx(m.c, m.r));
    if (moving(m)) out.push(idx(m.nc, m.nr));
    return;
  }
  const c = center % COLS;
  const r = (center - c) / COLS;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (inBounds(c + dc, r + dr)) out.push(idx(c + dc, r + dr));
}

function balloonAt(b: Battle, i: number): Balloon | undefined {
  return b.balloons.find((x) => idx(x.c, x.r) === i);
}

/** 칸마다 가장 먼저 터질 시각(없으면 Infinity) */
function dangerMap(b: Battle): Float32Array {
  const map = new Float32Array(COLS * ROWS).fill(Infinity);
  const tmp: number[] = [];
  // 연쇄를 감안해 여러 번 전파
  const timers = new Map(b.balloons.map((x) => [x.id, x.timer]));
  for (let pass = 0; pass < 3; pass++) {
    for (const bl of b.balloons) {
      const t = timers.get(bl.id)!;
      for (const i of blastCells(b.cells, bl.c, bl.r, bl.power, tmp)) {
        if (t < map[i]) map[i] = t;
        const other = balloonAt(b, i);
        if (other && t < timers.get(other.id)!) timers.set(other.id, t);
      }
    }
  }
  for (const s of b.streams) for (const i of s.cells) map[i] = 0;
  return map;
}

function passableFor(b: Battle, i: number): boolean {
  return b.cells[i] === EMPTY && !balloonAt(b, i);
}

function faceToward(m: Mover, nc: number, nr: number): void {
  if (nc < m.c) m.facing = 'left';
  else if (nc > m.c) m.facing = 'right';
  else if (nr < m.r) m.facing = 'up';
  else if (nr > m.r) m.facing = 'down';
}

function startMove(m: Mover, target: number): void {
  const nc = target % COLS;
  const nr = (target - nc) / COLS;
  if (nc === m.c && nr === m.r) return;
  faceToward(m, nc, nr);
  m.nc = nc;
  m.nr = nr;
  m.t = 0;
}

function advanceMove(m: Mover, dt: number): void {
  if (!moving(m)) return;
  m.t += m.speed * dt;
  if (m.t >= 1) {
    m.c = m.nc;
    m.r = m.nr;
    m.t = 0;
  }
}

// ── 물풍선 ─────────────────────────────────────
function placeBalloon(b: Battle, c: number, r: number, power: number, damage: number, fuse: number, owner: number, tap: boolean): void {
  const bl: Balloon = { id: b.nextBalloonId++, c, r, timer: fuse, power, damage, owner };
  b.balloons.push(bl);
  b.events.push({ type: 'place', id: bl.id, c, r, tap });
}

/** 플레이어 터치. 성공하면 true */
export function tapBalloon(b: Battle, c: number, r: number): boolean {
  if (b.phase !== 'fighting' || b.tapCharges < 1 || !inBounds(c, r)) return false;
  const i = idx(c, r);
  if (b.cells[i] !== EMPTY || balloonAt(b, i)) return false;
  b.tapCharges -= 1;
  placeBalloon(b, c, r, b.tapPower, b.tapDamage, TAP_FUSE_SECONDS, -1, true);
  return true;
}

function explodeDue(state: GameState, b: Battle, rng: () => number): void {
  const queue = b.balloons.filter((x) => x.timer <= 0);
  const chained = new Set<number>();
  const tmp: number[] = [];
  while (queue.length > 0) {
    const bl = queue.shift()!;
    const at = b.balloons.indexOf(bl);
    if (at < 0) continue;
    b.balloons.splice(at, 1);
    const owner = b.chars.find((ch) => ch.uid === bl.owner);
    if (owner) owner.active = Math.max(0, owner.active - 1);
    const chain = chained.has(bl.id);
    const arms = blastArms(b.cells, bl.c, bl.r, bl.power);
    const cells = [...blastCells(b.cells, bl.c, bl.r, bl.power, tmp)];
    b.events.push({ type: 'explode', id: bl.id, c: bl.c, r: bl.r, power: bl.power, arms, chain });
    b.streams.push({ cells, timeLeft: STREAM_SECONDS, damage: bl.damage * (chain ? 1 + b.chainBonus : 1), hit: new Set() });
    for (const i of cells) {
      if (b.cells[i] === BOX) breakBox(state, b, i, rng);
      const other = balloonAt(b, i);
      if (other && !queue.includes(other)) {
        other.timer = 0;
        chained.add(other.id);
        queue.push(other);
      }
    }
  }
}

function breakBox(state: GameState, b: Battle, i: number, rng: () => number): void {
  b.cells[i] = EMPTY;
  const gold = boxGold(b.stage) * b.goldMul;
  const gems = rng() < BOX_GEM_CHANCE ? 1 : 0;
  let item: StageItem | undefined;
  if (rng() < BOX_ITEM_CHANCE) item = (['balloon', 'power', 'speed'] as const)[Math.floor(rng() * 3)];
  addGold(state, gold);
  state.gems += gems;
  state.stats.boxes += 1;
  if (item) {
    b.stageBuff[item] += 1;
    applyPartyStats(state, b);
  }
  const c = i % COLS;
  b.events.push({ type: 'box', c, r: (i - c) / COLS, gold, gems, item });
}

function addGold(state: GameState, gold: number): void {
  state.gold += gold;
  state.stats.totalGold += gold;
}

// ── 캐릭터 판단 ─────────────────────────────────
function charThink(b: Battle, ch: CharUnit, danger: Float32Array, monCells: Set<number>): void {
  const here = idx(ch.c, ch.r);
  const tmp: number[] = [];
  const passable = (i: number) => passableFor(b, i);

  // 1) 곧 터질 자리면 피한다(물줄기에 다치지는 않지만 크아처럼 보이도록)
  if (danger[here] < Infinity) {
    const escape = bfsFirstStep(here, (i) => passable(i) && danger[i] > 0.25, (i) => danger[i] === Infinity);
    if (escape && escape.first !== here) startMove(ch, escape.first);
    return;
  }

  const hitsMonster = (i: number, power: number) => {
    const c = i % COLS;
    return blastCells(b.cells, c, (i - c) / COLS, power, tmp).some((x) => monCells.has(x));
  };
  const hitsBox = (i: number, power: number) => {
    const c = i % COLS;
    return blastCells(b.cells, c, (i - c) / COLS, power, tmp).some((x) => b.cells[x] === BOX);
  };
  // 피할 곳이 있는 자리에만 놓는다
  const canEscapeFrom = (i: number) => {
    const c = i % COLS;
    const zone = new Set(blastCells(b.cells, c, (i - c) / COLS, ch.power, tmp));
    return !!bfsFirstStep(i, (n) => passable(n), (n) => !zone.has(n) && danger[n] === Infinity);
  };

  const safeStep = (i: number) => passable(i) && danger[i] > 1.0;
  const toMonster = bfsFirstStep(here, safeStep, (i) => hitsMonster(i, ch.power) && !balloonAt(b, i));

  // 2) 지금 자리에서 터뜨리면 몬스터가 맞는다 → 놓는다
  if (ch.active < ch.balloons && !balloonAt(b, here)) {
    const monsterHere = hitsMonster(here, ch.power);
    const boxHere = !toMonster && hitsBox(here, ch.power);
    if ((monsterHere || boxHere) && canEscapeFrom(here)) {
      placeBalloon(b, ch.c, ch.r, ch.power, ch.atk, ch.fuse, ch.uid, false);
      ch.active += 1;
      return;
    }
  }
  // 3) 몬스터를 맞힐 자리로 간다
  if (toMonster) {
    if (toMonster.first !== here) startMove(ch, toMonster.first);
    return;
  }
  // 4) 길이 막혔으면 몬스터 쪽 상자를 부술 자리로 간다(가까운 상자 중 몬스터에 가까운 것)
  const dist = bfsDistances(here, safeStep);
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] < 0 || balloonAt(b, i)) continue;
    const c = i % COLS;
    const boxes = blastCells(b.cells, c, (i - c) / COLS, ch.power, tmp).filter((x) => b.cells[x] === BOX);
    if (boxes.length === 0) continue;
    let near = Infinity;
    for (const x of boxes) for (const m of monCells) near = Math.min(near, manhattan(x, m));
    const score = dist[i] + (near === Infinity ? 0 : near * 1.5) - boxes.length * 0.5;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  if (best < 0 || best === here) return;
  const route = bfsFirstStep(here, safeStep, (i) => i === best);
  if (route && route.first !== here) startMove(ch, route.first);
}

function manhattan(a: number, bCell: number): number {
  const ac = a % COLS, ar = (a - ac) / COLS;
  const bc = bCell % COLS, br = (bCell - bc) / COLS;
  return Math.abs(ac - bc) + Math.abs(ar - br);
}

// ── 몬스터 판단 ─────────────────────────────────
function monThink(b: Battle, m: MonUnit, rng: () => number): void {
  const here = idx(m.c, m.r);
  const alive = b.chars.filter((ch) => !ch.ko);
  if (alive.length === 0) return;
  // 캐릭터와 붙어 있으면 멈춰서 공격한다
  if (alive.some((ch) => (m.boss ? chebyshev(here, occCell(ch)) <= 1 : adjacent(here, occCell(ch))))) return;
  const passable = (i: number) => passableFor(b, i);
  // 가까이 온 캐릭터만 쫓는다(단단한 캐릭터를 먼저 노림)
  const targets = new Set(alive.map((ch) => occCell(ch)));
  const tough = new Set(alive.filter((ch) => ch.tough).map((ch) => occCell(ch)));
  const route = (tough.size > 0 ? bfsFirstStep(here, passable, (i) => tough.has(i)) : null) ?? bfsFirstStep(here, passable, (i) => targets.has(i));
  if (route && route.dist <= MONSTER_AGGRO + (m.boss ? 4 : 0)) {
    if (route.first !== here) startMove(m, route.first);
    // 크아 몬스터처럼 한 칸 가고 잠깐 멈칫한다
    m.idle = 0.15 + rng() * 0.35;
    return;
  }
  // 아니면 어슬렁거리다 쉰다
  m.idle = 0.4 + rng() * 0.8;
  const opts = DIRS.map(({ dc, dr }) => [m.c + dc, m.r + dr]).filter(([c, r]) => inBounds(c, r) && passable(idx(c, r)));
  if (opts.length > 0 && rng() < 0.6) {
    const [c, r] = opts[Math.floor(rng() * opts.length)];
    startMove(m, idx(c, r));
  }
}

function adjacent(a: number, bCell: number): boolean {
  if (a === bCell) return true;
  const ac = a % COLS, ar = (a - ac) / COLS;
  const bc = bCell % COLS, br = (bCell - bc) / COLS;
  return Math.abs(ac - bc) + Math.abs(ar - br) === 1;
}

// ── 한 스텝 ────────────────────────────────────
export function step(state: GameState, b: Battle, dt: number, rng: () => number): void {
  state.stats.playTimeSec += dt;

  if (b.phase !== 'fighting') {
    b.phaseTimer -= dt;
    if (b.phaseTimer <= 0) {
      if (b.phase === 'cleared') {
        if (state.autoAdvance) state.stage += 1;
      } else {
        state.stage = Math.max(1, state.stage - 1);
        state.autoAdvance = false;
      }
      resetStage(state, b, rng);
    }
    return;
  }

  // 시간
  b.timeLeft -= dt;
  if (b.tapCharges < TAP_MAX_CHARGES) {
    b.tapRecharge += dt;
    if (b.tapRecharge >= TAP_RECHARGE_SECONDS) {
      b.tapRecharge -= TAP_RECHARGE_SECONDS;
      b.tapCharges += 1;
    }
  } else b.tapRecharge = 0;

  // 1) 물풍선
  for (const bl of b.balloons) bl.timer -= dt;
  if (b.balloons.some((x) => x.timer <= 0)) explodeDue(state, b, rng);

  // 2) 물줄기 피해
  const cellsTmp: number[] = [];
  for (const s of b.streams) {
    s.timeLeft -= dt;
    for (const m of b.mons) {
      if (m.hp <= 0 || s.hit.has(m.uid)) continue;
      cellsTmp.length = 0;
      monsterCells(m, cellsTmp);
      if (!cellsTmp.some((i) => s.cells.includes(i))) continue;
      s.hit.add(m.uid);
      m.hp -= s.damage;
      b.events.push({ type: 'hit', uid: m.uid, damage: s.damage });
    }
  }
  b.streams = b.streams.filter((s) => s.timeLeft > 0);

  // 3) 처치
  if (b.mons.some((m) => m.hp <= 0)) {
    b.mons = b.mons.filter((m) => {
      if (m.hp > 0) return true;
      const gold = m.reward * b.goldMul;
      addGold(state, gold);
      state.stats.kills += 1;
      b.events.push({ type: 'kill', uid: m.uid, c: m.t < 0.5 ? m.c : m.nc, r: m.t < 0.5 ? m.r : m.nr, gold, boss: m.boss });
      return false;
    });
  }

  // 4) 캐릭터
  const danger = dangerMap(b);
  const monCells = new Set<number>();
  for (const m of b.mons) {
    cellsTmp.length = 0;
    monsterCells(m, cellsTmp);
    for (const i of cellsTmp) monCells.add(i);
  }
  for (const ch of b.chars) {
    if (ch.ko) continue;
    if (b.healRate > 0) ch.hp = Math.min(ch.maxHp, ch.hp + ch.maxHp * b.healRate * dt);
    if (moving(ch)) advanceMove(ch, dt);
    else charThink(b, ch, danger, monCells);
  }

  // 5) 몬스터
  for (const m of b.mons) {
    if (moving(m)) advanceMove(m, dt);
    else if (m.idle > 0) m.idle -= dt;
    else monThink(b, m, rng);
    m.attackCd -= dt;
    if (m.attackCd > 0) continue;
    const mc = occCell(m);
    const near = b.chars.filter((ch) => !ch.ko && (m.boss ? chebyshev(mc, occCell(ch)) <= 1 : adjacent(mc, occCell(ch))));
    if (near.length === 0) { m.attackCd = 0; continue; }
    m.attackCd = MONSTER_ATTACK_INTERVAL;
    const target = near.find((ch) => ch.tough) ?? near[0];
    target.hp -= m.damage;
    b.events.push({ type: 'charHit', uid: target.uid, damage: m.damage });
    if (target.hp <= 0) {
      target.hp = 0;
      target.ko = true;
      b.events.push({ type: 'ko', uid: target.uid });
    }
  }

  // 6) 승패
  if (b.mons.length === 0) finishClear(state, b, rng);
  else if (b.chars.every((ch) => ch.ko)) fail(b, 'ko');
  else if (b.timeLeft <= 0) fail(b, 'time');
}

function chebyshev(a: number, bCell: number): number {
  const ac = a % COLS, ar = (a - ac) / COLS;
  const bc = bCell % COLS, br = (bCell - bc) / COLS;
  return Math.max(Math.abs(ac - bc), Math.abs(ar - br));
}

function fail(b: Battle, reason: 'ko' | 'time'): void {
  b.phase = 'failed';
  b.phaseTimer = FAIL_DELAY;
  b.balloons = [];
  b.events.push({ type: 'stageFail', stage: b.stage, reason });
}

function finishClear(state: GameState, b: Battle, rng: () => number): void {
  b.phase = 'cleared';
  b.phaseTimer = CLEAR_DELAY;
  const firstClear = b.stage >= state.highestStage;
  const gems = firstClear ? firstClearGems(b.stage) : 0;
  state.gems += gems;
  if (firstClear) state.highestStage = b.stage + 1;
  let gear: Gear | undefined;
  let gearEquipped: boolean | undefined;
  if (isBossStage(b.stage) || rng() < GEAR_DROP_CHANCE) {
    gear = rollGear(state, b.stage, rng);
    gearEquipped = receiveGear(state, gear, stageGoldEstimate(b.stage, b.goldMul));
  }
  b.events.push({ type: 'stageClear', stage: b.stage, firstClear, gems, gear, gearEquipped });
}

/** 렌더링용: 유닛의 칸 좌표(소수) */
export function unitPos(m: { c: number; r: number; nc: number; nr: number; t: number }): { x: number; y: number } {
  return { x: m.c + (m.nc - m.c) * m.t, y: m.r + (m.nr - m.r) * m.t };
}

export { ROWS, COLS };
