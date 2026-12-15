/**
 * 주사위 보드게임 규칙 엔진(턴제, 2~4팀).
 *
 * - 서버가 이 엔진으로 판을 진행한다(권위 서버). 클라이언트는 결과 이벤트를 받아 그리기만 한다.
 * - 연습 모드(오프라인)는 같은 엔진을 브라우저에서 돌린다.
 * - 난수는 상태 안의 rng 값 하나로만 만든다 → 같은 상태 + 같은 행동 = 같은 결과.
 */
import {
  BOARDS, CHARACTERS, ITEMS, ITEM_IDS, MONSTERS, charStats, parseFace,
  type Board, type CharId, type Face, type ItemId, type MonsterDef, type Tile, handMax,
} from './data.ts';
import { nextRandom, randomInt } from './rng.ts';

export const MAX_ROUNDS = 30;
export const KO_HP_RATIO = 0.6;
export const ATTACKER_BONUS = 1;
/** 자리별 출발 칸(늦게 굴리는 자리 보정) */
export const HEAD_START = [0, 1, 2, 3];

export interface TeamMember { id: CharId; level: number }
export interface PlayerSetup { name: string; bot: boolean; team: TeamMember[] }

export interface PlayerState {
  seat: number;
  name: string;
  bot: boolean;
  team: TeamMember[];
  hp: number;
  maxHp: number;
  tile: number;
  /** 출발부터 지나온 칸(뒤로 밀릴 때 씀) */
  trail: number[];
  checkpoint: number;
  hand: ItemId[];
  /** 남은 쉬는 턴(물풍선에 갇힘 등) */
  skip: number;
  /** 다음 이동 보너스(모스 스킬) */
  moveBonus: number;
  finished: boolean;
  stats: { monsters: number; wins: number; kos: number };
}

export type Phase = 'act' | 'branch' | 'ended';
export interface Trap { tile: number; owner: number; turns: number }

export interface GameState {
  v: 1;
  board: string;
  rng: number;
  round: number;
  turn: number;
  phase: Phase;
  /** 이번 턴에 카드를 썼는지 */
  usedItem: boolean;
  /** 이번 턴 이동 보너스(신발) */
  turnBonus: number;
  /** '한 번 더' 칸을 이미 밟았는지(턴당 1회) */
  extraUsed: boolean;
  /** 턴이 끝나면 한 번 더 굴린다 */
  extraPending: boolean;
  pending: { steps: number; options: number[] } | null;
  traps: Trap[];
  players: PlayerState[];
  /** 끝났을 때 순위(자리 번호) */
  ranking: number[] | null;
}

export type Action =
  | { t: 'roll' }
  | { t: 'item'; slot: number }
  | { t: 'branch'; choice: number };

export interface DieRoll { char?: CharId; face: Face }
export interface BattleSide {
  seat?: number;
  monster?: string;
  dice: DieRoll[];
  atk: number;
  def: number;
  heal: number;
  skills: CharId[];
  /** 받은 피해 */
  damage: number;
  shielded: boolean;
  hpAfter: number;
}

export type GameEvent =
  | { e: 'turn'; seat: number; round: number }
  | { e: 'skip'; seat: number; left: number }
  | { e: 'roll'; seat: number; die: number; total: number }
  | { e: 'move'; seat: number; path: number[] }
  | { e: 'branch'; seat: number; options: number[]; steps: number }
  | { e: 'push'; seat: number; path: number[]; reason: 'slip' | 'banana' | 'lose' }
  | { e: 'boost'; seat: number; steps: number }
  | { e: 'tile'; seat: number; tile: number; heal?: number; extra?: boolean }
  | { e: 'draw'; seat: number; item?: ItemId; full?: boolean }
  | { e: 'item'; seat: number; item: ItemId; target?: number; damage?: number; heal?: number; tile?: number }
  | { e: 'trap'; seat: number; tile: number; owner: number; needle: boolean; turns: number }
  | { e: 'battle'; kind: 'pvp' | 'pve'; tile: number; a: BattleSide; b: BattleSide; winner: 'a' | 'b' | null }
  | { e: 'steal'; from: number; to: number; items: (ItemId | undefined)[] }
  | { e: 'burn'; seat: number; item: ItemId }
  | { e: 'ko'; seat: number; to: number; hp: number }
  | { e: 'finish'; seat: number }
  | { e: 'end'; ranking: number[]; reason: 'goal' | 'rounds' };

/** 읽기만 하는 함수는 서버 상태(GameState)와 클라이언트가 받은 보기(GameView) 모두 받는다 */
export type AnyState = GameState | GameView;
export const boardOf = (s: AnyState): Board => BOARDS[s.board];
const tileOf = (s: AnyState, id: number): Tile => boardOf(s).tiles[id];
const leaderOf = (p: PlayerState): CharId => p.team[0].id;

export function teamMaxHp(team: TeamMember[]): number {
  return team.reduce((sum, m) => sum + charStats(m.id, m.level).hp, 0);
}

export function createGame(setups: PlayerSetup[], seed: number, board = 'village'): GameState {
  if (setups.length < 2 || setups.length > 4) throw new Error('2~4명이 필요합니다');
  const b = BOARDS[board];
  const players: PlayerState[] = setups.map((su, seat) => {
    if (su.team.length !== 3) throw new Error('팀은 3명입니다');
    const maxHp = teamMaxHp(su.team);
    return {
      seat, name: su.name, bot: su.bot, team: su.team.map((m) => ({ ...m })),
      hp: maxHp, maxHp, tile: b.start, trail: [b.start], checkpoint: b.start,
      hand: [], skip: 0, moveBonus: 0, finished: false, stats: { monsters: 0, wins: 0, kos: 0 },
    };
  });
  const s: GameState = {
    v: 1, board, rng: seed >>> 0, round: 1, turn: 0, phase: 'act', usedItem: false, turnBonus: 0,
    extraUsed: false, extraPending: false, pending: null, traps: [], players, ranking: null,
  };
  for (const p of players) {
    // 늦게 굴리는 자리 보정: 자리 번호만큼 앞에서 출발
    for (let i = 0; i < HEAD_START[p.seat]; i++) { p.tile = b.tiles[p.tile].next[0]; p.trail.push(p.tile); }
    if (leaderOf(p) === 'uni') p.hand.push('shoe', 'shoe');
  }
  return s;
}

/** 지금 이 자리가 할 수 있는 일인지 */
export function canAct(s: GameState, seat: number): boolean {
  return s.phase !== 'ended' && s.turn === seat;
}

/** 카드를 지금 쓸 수 있는지(못 쓰면 이유) */
export function itemBlockReason(s: AnyState, seat: number, slot: number): string | null {
  const p = s.players[seat];
  const item = p.hand[slot];
  if (!item) return '카드가 없습니다';
  if (s.phase !== 'act' || s.turn !== seat) return '내 차례에 주사위를 굴리기 전에만 쓸 수 있습니다';
  if (s.usedItem) return '카드는 한 턴에 한 장만 쓸 수 있습니다';
  if (ITEMS[item].auto) return '이 카드는 필요할 때 저절로 쓰입니다';
  if (item === 'dart' && dartTarget(s, seat) === null) return '앞쪽 8칸 안에 상대가 없습니다';
  if (item === 'banana' && bananaTarget(s, seat) === null) return '미끄러뜨릴 상대가 없습니다';
  if (item === 'ginseng' && p.hp >= p.maxHp) return '체력이 가득 찼습니다';
  if (item === 'balloon') {
    const t = tileOf(s, p.tile);
    if (t.type === 'start' || t.type === 'goal') return '출발·골 칸에는 놓을 수 없습니다';
  }
  return null;
}

export function dartTarget(s: AnyState, seat: number): number | null {
  const b = boardOf(s);
  const me = b.dist[s.players[seat].tile];
  let best: number | null = null;
  let bestGap = Infinity;
  for (const o of s.players) {
    if (o.seat === seat || o.finished) continue;
    const gap = me - b.dist[o.tile];
    if (gap > 0 && gap <= 8 && gap < bestGap) { best = o.seat; bestGap = gap; }
  }
  return best;
}

export function bananaTarget(s: AnyState, seat: number): number | null {
  const b = boardOf(s);
  let best: number | null = null;
  for (const o of s.players) {
    if (o.seat === seat || o.finished || o.trail.length <= 1) continue;
    if (best === null || b.dist[o.tile] < b.dist[s.players[best].tile]) best = o.seat;
  }
  return best;
}

/** 행동 하나를 처리한다. 상태를 직접 바꾸고 일어난 일을 이벤트로 돌려준다. */
export function act(s: GameState, seat: number, a: Action): { ok: true; events: GameEvent[] } | { ok: false; error: string } {
  if (s.phase === 'ended') return { ok: false, error: '판이 끝났습니다' };
  if (s.turn !== seat) return { ok: false, error: '내 차례가 아닙니다' };
  const ev: GameEvent[] = [];
  const p = s.players[seat];

  if (a.t === 'item') {
    const why = itemBlockReason(s, seat, a.slot);
    if (why) return { ok: false, error: why };
    useItem(s, p, a.slot, ev);
    return { ok: true, events: ev };
  }

  if (a.t === 'roll') {
    if (s.phase !== 'act') return { ok: false, error: '갈림길을 먼저 골라 주세요' };
    const die = 1 + randomInt(s, 6);
    const lead = leaderOf(p);
    const leaderBonus = lead === 'dao' && die === 1 ? 1 : lead === 'bazzi' && die === 6 ? 1 : 0;
    const total = die + leaderBonus + s.turnBonus + p.moveBonus;
    p.moveBonus = 0;
    s.turnBonus = 0;
    ev.push({ e: 'roll', seat, die, total });
    const r = moveSteps(s, p, total, undefined, ev, false);
    afterMove(s, p, r, ev);
    return { ok: true, events: ev };
  }

  // branch
  if (s.phase !== 'branch' || !s.pending) return { ok: false, error: '지금은 고를 갈림길이 없습니다' };
  const { steps, options } = s.pending;
  if (!Number.isInteger(a.choice) || a.choice < 0 || a.choice >= options.length) return { ok: false, error: '잘못된 선택입니다' };
  s.pending = null;
  s.phase = 'act';
  const r = moveSteps(s, p, steps, options[a.choice], ev, false);
  afterMove(s, p, r, ev);
  return { ok: true, events: ev };
}

type MoveResult = 'landed' | 'stopped' | 'paused' | 'finished';

/**
 * 한 칸씩 이동. 갈림길에서 남은 칸이 있으면 멈추고 선택을 기다린다(auto면 본길).
 * 지나가는 칸: 쉼터는 부활 지점 갱신, 상대 물풍선 함정은 멈춤, 문지기 몬스터는 싸워서 이기면 계속.
 */
function moveSteps(s: GameState, p: PlayerState, steps: number, firstNext: number | undefined, ev: GameEvent[], auto: boolean): MoveResult {
  let path: number[] = [];
  const flush = () => { if (path.length) { ev.push({ e: 'move', seat: p.seat, path }); path = []; } };
  let remaining = steps;
  let forced = firstNext;
  while (remaining > 0) {
    const here = tileOf(s, p.tile);
    if (here.next.length === 0) break;
    let nxt: number;
    if (forced !== undefined) { nxt = forced; forced = undefined; }
    else if (here.next.length === 1 || auto) nxt = here.next[0];
    else {
      flush();
      s.phase = 'branch';
      s.pending = { steps: remaining, options: [...here.next] };
      ev.push({ e: 'branch', seat: p.seat, options: [...here.next], steps: remaining });
      return 'paused';
    }
    p.tile = nxt;
    p.trail.push(nxt);
    path.push(nxt);
    remaining--;
    const t = tileOf(s, nxt);
    if (t.type === 'checkpoint') {
      p.checkpoint = nxt;
      if (leaderOf(p) === 'sue') {
        flush();
        const healed = heal(p, Math.ceil(p.maxHp * 0.3));
        ev.push({ e: 'tile', seat: p.seat, tile: nxt, heal: healed });
        draw(s, p, ev);
      }
    }
    if (t.type === 'goal') { flush(); finish(s, p, ev); return 'finished'; }
    const trap = s.traps.find((tr) => tr.tile === nxt && tr.owner !== p.seat);
    if (trap && leaderOf(p) !== 'ethi') {
      flush();
      springTrap(s, p, trap, ev);
      return 'stopped';
    }
    if (t.type === 'gate' && remaining > 0) {
      flush();
      const win = monsterBattle(s, p, MONSTERS[t.monster!], ev);
      if (p.hp <= 0) { knockOut(s, p, ev); return 'stopped'; }
      if (!win) { pushBack(s, p, 2, 'lose', ev); return 'stopped'; }
    }
  }
  flush();
  return 'landed';
}

function afterMove(s: GameState, p: PlayerState, r: MoveResult, ev: GameEvent[]): void {
  if (r === 'paused' || r === 'finished') return;
  if (r === 'landed') land(s, p, ev, 0);
  endTurn(s, ev);
}

/** 도착한 칸 처리: 상대가 있으면 배틀 → 살아 있으면 칸 효과 */
function land(s: GameState, p: PlayerState, ev: GameEvent[], depth: number): void {
  const t = tileOf(s, p.tile);
  if (t.type !== 'start') {
    const foe = s.players.find((o) => o.seat !== p.seat && !o.finished && o.tile === p.tile);
    if (foe) {
      pvpBattle(s, p, foe, ev);
      if (foe.hp <= 0) knockOut(s, foe, ev);
      if (p.hp <= 0) { knockOut(s, p, ev); return; }
      // 해적 두목에게 져서 밀려났으면 칸 효과 없음
      if (p.tile !== t.id) return;
    }
  }
  const leader = leaderOf(p);
  switch (t.type) {
    case 'item': {
      draw(s, p, ev);
      ev.push({ e: 'tile', seat: p.seat, tile: t.id });
      break;
    }
    case 'monster':
    case 'gate': {
      const win = monsterBattle(s, p, MONSTERS[t.monster!], ev);
      if (p.hp <= 0) knockOut(s, p, ev);
      else if (!win) pushBack(s, p, 2, 'lose', ev);
      break;
    }
    case 'heal': {
      const ratio = 0.5;
      const healed = heal(p, Math.ceil(p.maxHp * ratio));
      ev.push({ e: 'tile', seat: p.seat, tile: t.id, heal: healed });
      break;
    }
    case 'checkpoint': {
      const ratio = 0.2;
      const healed = heal(p, Math.ceil(p.maxHp * ratio));
      ev.push({ e: 'tile', seat: p.seat, tile: t.id, heal: healed });
      break;
    }
    case 'boost': {
      if (depth > 0) break;
      const steps = leader === 'mos' ? 4 : 3;
      ev.push({ e: 'boost', seat: p.seat, steps });
      const r = moveSteps(s, p, steps, undefined, ev, true);
      if (r === 'landed') land(s, p, ev, depth + 1);
      break;
    }
    case 'slip': {
      if (leader === 'kephi') { ev.push({ e: 'tile', seat: p.seat, tile: t.id }); break; }
      pushBack(s, p, 2, 'slip', ev);
      break;
    }
    case 'dice': {
      if (!s.extraUsed) { s.extraUsed = true; s.extraPending = true; }
      ev.push({ e: 'tile', seat: p.seat, tile: t.id, extra: s.extraPending });
      break;
    }
    case 'water': {
      springTrap(s, p, null, ev);
      break;
    }
    default:
      break;
  }
}

function heal(p: PlayerState, amount: number): number {
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + Math.max(0, amount));
  return p.hp - before;
}

function draw(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  drawOne(s, p, ev);
  if (leaderOf(p) === 'marid') drawOne(s, p, ev);
}

function drawOne(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  if (p.hand.length >= handMax(leaderOf(p))) { ev.push({ e: 'draw', seat: p.seat, full: true }); return; }
  const total = ITEM_IDS.reduce((sum, id) => sum + ITEMS[id].weight, 0);
  let r = nextRandom(s) * total;
  let pick: ItemId = ITEM_IDS[0];
  for (const id of ITEM_IDS) { r -= ITEMS[id].weight; if (r < 0) { pick = id; break; } }
  p.hand.push(pick);
  ev.push({ e: 'draw', seat: p.seat, item: pick });
}

function takeCard(p: PlayerState, item: ItemId): boolean {
  const i = p.hand.indexOf(item);
  if (i < 0) return false;
  p.hand.splice(i, 1);
  return true;
}

/** 물풍선 함정(trap) 또는 물웅덩이(trap=null)에 걸림. 바늘이 있으면 저절로 빠져나온다. */
function springTrap(s: GameState, p: PlayerState, trap: Trap | null, ev: GameEvent[]): void {
  const needle = takeCard(p, 'needle');
  const turns = trap ? trap.turns : 1;
  if (trap) s.traps = s.traps.filter((t) => t !== trap);
  if (!needle) p.skip += turns;
  ev.push({ e: 'trap', seat: p.seat, tile: p.tile, owner: trap ? trap.owner : -1, needle, turns: needle ? 0 : turns });
}

function pushBack(s: GameState, p: PlayerState, n: number, reason: 'slip' | 'banana' | 'lose', ev: GameEvent[]): void {
  const idx = Math.max(0, p.trail.length - 1 - n);
  const path = p.trail.slice(idx, p.trail.length - 1).reverse();
  if (!path.length) return;
  p.trail = p.trail.slice(0, idx + 1);
  p.tile = p.trail[p.trail.length - 1];
  // 밀려서 쉼터 앞으로 돌아가면 부활 지점도 되돌린다
  if (!p.trail.includes(p.checkpoint)) p.checkpoint = [...p.trail].reverse().find((id) => tileOf(s, id).type === 'checkpoint') ?? boardOf(s).start;
  ev.push({ e: 'push', seat: p.seat, path, reason });
}

function knockOut(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  const idx = p.trail.lastIndexOf(p.checkpoint);
  p.trail = idx >= 0 ? p.trail.slice(0, idx + 1) : [boardOf(s).start];
  p.tile = p.trail[p.trail.length - 1];
  p.hp = Math.ceil(p.maxHp * KO_HP_RATIO);
  p.skip += 1;
  p.stats.kos++;
  ev.push({ e: 'ko', seat: p.seat, to: p.tile, hp: p.hp });
}

function finish(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  p.finished = true;
  ev.push({ e: 'finish', seat: p.seat });
  endGame(s, 'goal', ev);
}

/** 순위: 골인한 팀 → 골까지 남은 칸이 적은 순 → 체력이 많은 순 → 자리 순 */
export function standings(s: AnyState): number[] {
  const b = boardOf(s);
  return [...s.players].sort((x, y) =>
    Number(y.finished) - Number(x.finished)
    || b.dist[x.tile] - b.dist[y.tile]
    || y.hp / y.maxHp - x.hp / x.maxHp
    || x.seat - y.seat,
  ).map((p) => p.seat);
}

function endGame(s: GameState, reason: 'goal' | 'rounds', ev: GameEvent[]): void {
  s.phase = 'ended';
  s.pending = null;
  s.ranking = standings(s);
  ev.push({ e: 'end', ranking: [...s.ranking], reason });
}

function endTurn(s: GameState, ev: GameEvent[]): void {
  if (s.phase === 'ended' || s.phase === 'branch') return;
  const me = s.players[s.turn];
  if (s.extraPending && !me.finished && me.skip === 0) {
    s.extraPending = false;
    s.phase = 'act';
    ev.push({ e: 'turn', seat: s.turn, round: s.round });
    return;
  }
  s.extraPending = false;
  // 함정은 놓은 사람의 다음 턴이 오면 사라진다
  const n = s.players.length;
  for (let guard = 0; guard < n * 8; guard++) {
    s.turn = (s.turn + 1) % n;
    if (s.turn === 0) {
      s.round++;
      if (s.round > MAX_ROUNDS) { endGame(s, 'rounds', ev); return; }
    }
    s.traps = s.traps.filter((t) => t.owner !== s.turn);
    const p = s.players[s.turn];
    if (p.finished) continue;
    if (p.skip > 0) {
      p.skip--;
      ev.push({ e: 'skip', seat: p.seat, left: p.skip });
      continue;
    }
    break;
  }
  s.phase = 'act';
  s.usedItem = false;
  s.turnBonus = 0;
  s.extraUsed = false;
  ev.push({ e: 'turn', seat: s.turn, round: s.round });
}

// ── 카드 ──
function useItem(s: GameState, p: PlayerState, slot: number, ev: GameEvent[]): void {
  const item = p.hand[slot];
  p.hand.splice(slot, 1);
  s.usedItem = true;
  switch (item) {
    case 'shoe':
      s.turnBonus += 3;
      ev.push({ e: 'item', seat: p.seat, item });
      break;
    case 'ginseng': {
      const healed = heal(p, 8);
      ev.push({ e: 'item', seat: p.seat, item, heal: healed });
      break;
    }
    case 'balloon': {
      const turns = 1;
      s.traps = s.traps.filter((t) => t.tile !== p.tile);
      s.traps.push({ tile: p.tile, owner: p.seat, turns });
      ev.push({ e: 'item', seat: p.seat, item, tile: p.tile });
      break;
    }
    case 'dart': {
      const target = s.players[dartTarget(s, p.seat)!];
      const blocked = takeCard(target, 'shield');
      const damage = blocked ? 0 : 4;
      target.hp -= damage;
      ev.push({ e: 'item', seat: p.seat, item, target: target.seat, damage });
      if (target.hp <= 0) knockOut(s, target, ev);
      break;
    }
    case 'banana': {
      const target = s.players[bananaTarget(s, p.seat)!];
      ev.push({ e: 'item', seat: p.seat, item, target: target.seat });
      if (leaderOf(target) !== 'kephi') pushBack(s, target, 2, 'banana', ev);
      break;
    }
    default:
      break;
  }
}

// ── 배틀 ──
interface Totals { atk: number; def: number; heal: number; ignoreDef: boolean; burn: number; steal: number; moveBonus: number; skills: CharId[] }

function rollFace(s: GameState, faces: Face[]): Face {
  return faces[randomInt(s, faces.length)];
}

function teamRoll(s: GameState, p: PlayerState): DieRoll[] {
  return p.team.map((m) => ({ char: m.id, face: rollFace(s, charStats(m.id, m.level).faces) }));
}

function totals(rolls: DieRoll[]): Totals {
  const t: Totals = { atk: 0, def: 0, heal: 0, ignoreDef: false, burn: 0, steal: 0, moveBonus: 0, skills: [] };
  const atkDice = rolls.filter((r) => parseFace(r.face).kind === 'atk').length;
  for (const r of rolls) {
    const f = parseFace(r.face);
    if (f.kind === 'atk') t.atk += f.value;
    else if (f.kind === 'def') t.def += f.value;
    else if (r.char) {
      t.skills.push(r.char);
      switch (r.char) {
        case 'dao': t.atk += 4; break;
        case 'bazzi': t.ignoreDef = true; break;
        case 'dizni': t.atk += 5; break;
        case 'marid': t.atk += atkDice; break;
        case 'uni': t.heal += 3; break;
        case 'kephi': t.def += 5; break;
        case 'sue': t.heal += 4; break;
        case 'mos': t.atk += 2; t.moveBonus += 2; break;
        case 'ethi': t.atk += 2; t.burn += 1; break;
        case 'lodumani': t.atk += 3; t.steal += 1; break;
      }
    }
  }
  return t;
}

function side(seat: number | undefined, monster: string | undefined, dice: DieRoll[], t: Totals): BattleSide {
  return { seat, monster, dice, atk: t.atk, def: t.def, heal: t.heal, skills: t.skills, damage: 0, shielded: false, hpAfter: 0 };
}

function pvpBattle(s: GameState, a: PlayerState, b: PlayerState, ev: GameEvent[]): void {
  const ra = teamRoll(s, a);
  const rb = teamRoll(s, b);
  const ta = totals(ra);
  const tb = totals(rb);
  ta.atk += ATTACKER_BONUS;
  const sa = side(a.seat, undefined, ra, ta);
  const sb = side(b.seat, undefined, rb, tb);
  sb.damage = Math.max(0, ta.atk - (ta.ignoreDef ? 0 : tb.def));
  sa.damage = Math.max(0, tb.atk - (tb.ignoreDef ? 0 : ta.def));
  const dealtA = sb.damage;
  const dealtB = sa.damage;
  for (const [p, sd, t] of [[a, sa, ta], [b, sb, tb]] as const) {
    if (sd.damage > 0 && takeCard(p, 'shield')) { sd.shielded = true; sd.damage = 0; }
    p.hp = Math.min(p.maxHp, p.hp - sd.damage + t.heal);
    p.moveBonus += t.moveBonus;
    sd.hpAfter = p.hp;
  }
  const winner = dealtA > dealtB ? 'a' : dealtB > dealtA ? 'b' : null;
  ev.push({ e: 'battle', kind: 'pvp', tile: a.tile, a: sa, b: sb, winner });
  // 에띠: 상대 카드 터뜨리기
  for (const [o, t] of [[b, ta], [a, tb]] as const) {
    for (let i = 0; i < t.burn && o.hand.length; i++) {
      const item = o.hand.splice(randomInt(s, o.hand.length), 1)[0];
      ev.push({ e: 'burn', seat: o.seat, item });
    }
  }
  if (winner) {
    const [w, l, tw] = winner === 'a' ? [a, b, ta] : [b, a, tb];
    w.stats.wins++;
    const n = 1 + tw.steal;
    const taken: ItemId[] = [];
    for (let i = 0; i < n && l.hand.length && w.hand.length < handMax(leaderOf(w)); i++) {
      const item = l.hand.splice(randomInt(s, l.hand.length), 1)[0];
      w.hand.push(item);
      taken.push(item);
    }
    if (taken.length) ev.push({ e: 'steal', from: l.seat, to: w.seat, items: taken });
    if (leaderOf(w) === 'lodumani' && l.hp > 0) pushBack(s, l, 2, 'lose', ev);
  }
}

/** 몬스터와 한 번 겨룬다. 몬스터 체력만큼 피해를 주면 승리(아이템 1장). */
function monsterBattle(s: GameState, p: PlayerState, m: MonsterDef, ev: GameEvent[]): boolean {
  const rp = teamRoll(s, p);
  const rm: DieRoll[] = Array.from({ length: m.dice }, () => ({ face: rollFace(s, m.faces) }));
  const tp = totals(rp);
  const tm = totals(rm);
  tp.atk += ATTACKER_BONUS + (leaderOf(p) === 'dizni' ? 1 : 0);
  const sp = side(p.seat, undefined, rp, tp);
  const sm = side(undefined, m.id, rm, tm);
  sm.damage = Math.max(0, tp.atk - (tp.ignoreDef ? 0 : tm.def));
  sp.damage = Math.max(0, tm.atk - tp.def);
  if (sp.damage > 0 && takeCard(p, 'shield')) { sp.shielded = true; sp.damage = 0; }
  p.hp = Math.min(p.maxHp, p.hp - sp.damage + tp.heal);
  p.moveBonus += tp.moveBonus;
  sp.hpAfter = p.hp;
  const win = sm.damage >= m.hp;
  sm.hpAfter = Math.max(0, m.hp - sm.damage);
  ev.push({ e: 'battle', kind: 'pve', tile: p.tile, a: sp, b: sm, winner: win ? 'a' : 'b' });
  if (win && p.hp > 0) {
    p.stats.monsters++;
    draw(s, p, ev);
  }
  return win;
}

// ── 보기(숨긴 정보 가리기) ──
export interface PlayerView extends Omit<PlayerState, 'hand'> { hand: (ItemId | null)[] }
export interface GameView extends Omit<GameState, 'rng' | 'players'> { players: PlayerView[] }

/** seat 자리에서 보이는 상태: 다른 팀의 카드는 장수만 보인다. seat=-1은 관전(모두 가림) */
export function viewFor(s: GameState, seat: number): GameView {
  const { rng: _rng, players, ...rest } = s;
  void _rng;
  return {
    ...structuredClone(rest),
    players: players.map((p) => ({ ...structuredClone(p), hand: p.seat === seat ? [...p.hand] : p.hand.map(() => null) })),
  };
}

/** seat 자리에 보낼 이벤트: 남이 뽑거나 뺏은 카드 종류는 가린다 */
export function eventFor(e: GameEvent, seat: number): GameEvent {
  if (e.e === 'draw' && e.seat !== seat && e.item) return { ...e, item: undefined };
  if (e.e === 'steal' && e.from !== seat && e.to !== seat) return { ...e, items: e.items.map(() => undefined) };
  return e;
}

export function charName(id: CharId): string { return CHARACTERS[id].name; }
