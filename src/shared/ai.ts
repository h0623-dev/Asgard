/**
 * 봇(AI) 행동. 온라인 판의 빈자리, 연결이 끊긴 사람, 시간 초과, 연습 모드에서 쓴다.
 * 게임 난수를 쓰지 않는 결정적 규칙이라 서버와 클라이언트에서 같은 판단을 한다.
 */
import { BOARDS, CHARACTERS, ITEMS, type TileType } from './data.ts';
import {
  areFoes, battleBase, itemBlockReason, leaderFoe, moveDir, pickBlockReason, skillBlockReason, teamPower,
  type Action, type AnyState, type GameState, type Pick,
} from './rules.ts';

/** 정규분포 근사로 덤빈 팀(a)이 이길 확률. extraA/extraB: 주사위 추가 개수, addA/addB: 최종 값에 더할 값(기대치) */
export function battleOdds(s: AnyState, a: number, b: number, extraA = 0, extraB = 0, addA = 0, addB = 0): number {
  const A = battleBase(s, a, 'atk');
  const B = battleBase(s, b, 'def');
  const nA = A.dice + extraA;
  const nB = B.dice + extraB;
  const mean = 3.5 * (nA - nB) + (A.add + addA - B.add - addB);
  const sd = Math.sqrt(((nA + nB) * 35) / 12);
  // 같으면 막는 쪽이 이기므로 0.5만큼 막는 쪽으로
  const z = (mean - 0.5) / sd;
  return 1 / (1 + Math.exp(-1.7 * z));
}

const TILE_SCORE: Partial<Record<TileType, number>> = {
  item: 1, bless: 2, gauge: 1, lucky: 0.5, boost: 1.5, joker: 0.2,
  curse: -2, jail: -2.5, fate: -1, unlucky: -0.5,
};

/** 갈림길 점수: 그 길 앞쪽 몇 칸의 발판 */
function routeScore(s: GameState, first: number): number {
  const b = BOARDS[s.board];
  let score = 0;
  let id = first;
  for (let i = 0; i < 5 && id !== undefined; i++) {
    const t = b.tiles[id];
    score += (TILE_SCORE[t.type] ?? 0) / (1 + i * 0.3);
    if (t.type === 'warp' && t.pair !== undefined) score += (b.dist[t.id] - b.dist[t.pair]) / 4;
    if (t.next.length !== 1) break;
    id = t.next[0];
  }
  return score;
}

/** 주사위 n개 가운데 2개를 바꿀 때 평균이 움직이는 양(슈퍼스타: 낮은 2개 → 6, 저격: 높은 2개 → 1) */
const twoDiceSwing = (n: number) => Math.min(n, 2) * 2.5 + Math.max(0, n - 2) * 1.5;
/** 카드·기술을 써도 이길 확률이 이만큼이 안 되면 아낀다 */
export const HOPELESS = 0.25;

function battlePick(s: GameState, seat: number): Pick {
  const bt = s.battle!;
  const me = s.players[seat];
  const attacker = bt.a === seat;
  const foe = s.players[attacker ? bt.b : bt.a];
  /** 내 쪽에 주사위 dice개·값 add 를 더했을 때 내가 이길 확률 */
  const oddsWith = (dice = 0, add = 0) => attacker
    ? battleOdds(s, bt.a, bt.b, dice, 0, add, 0)
    : 1 - battleOdds(s, bt.a, bt.b, 0, dice, 0, add);
  const odds = oddsWith();
  const myDice = battleBase(s, seat, attacker ? 'atk' : 'def').dice;
  const foeDice = battleBase(s, attacker ? bt.b : bt.a, attacker ? 'def' : 'atk').dice;
  /** 이 카드·기술로 올릴 수 있는 확률(대략). 써도 HOPELESS 아래면 아낀다(예전엔 1% 전투에도 슈퍼스타를 버렸다) */
  const lift: Record<string, number> = {
    dao: oddsWith(2), potion: oddsWith(1), dizni: oddsWith(0, 7),
    marid: oddsWith(0, 0.56 * Math.sqrt((myDice * 35) / 12)),
    star: oddsWith(0, twoDiceSwing(myDice)), ethi: oddsWith(0, twoDiceSwing(foeDice)),
  };
  const worth = (id: string) => (lift[id] ?? 1) >= HOPELESS;
  const cards = me.hand.map((item, slot) => ({ item, slot })).filter(({ item }) => ITEMS[item].use === 'battle');
  const card = (id: string) => cards.find((c) => c.item === id);
  const skills = me.team.map((m, idx) => ({ id: m.id, idx }))
    .filter(({ idx }) => pickBlockReason(s, seat, { k: 'skill', idx }) === null);
  const skill = (id: string) => skills.find((x) => x.id === id);
  // 피해는 공격력 + 차이의 절반: 보통 차이(4 안팎)의 절반인 2를 더해 본다
  const lethal = me.hp <= teamPower(foe) + 2;

  if (odds < 0.3) {
    if (card('devil')) return { k: 'card', slot: card('devil')!.slot };
    if (skill('kephi')) return { k: 'skill', idx: skill('kephi')!.idx };
    if (card('shield') && (lethal || me.hp <= me.maxHp * 0.5)) return { k: 'card', slot: card('shield')!.slot };
  }
  if (odds < 0.75) {
    for (const id of ['ethi', 'dao', 'dizni', 'marid']) if (skill(id) && worth(id)) return { k: 'skill', idx: skill(id)!.idx };
    for (const id of ['star', 'potion']) if (card(id) && worth(id)) return { k: 'card', slot: card(id)!.slot };
    if (card('shield') && lethal) return { k: 'card', slot: card('shield')!.slot };
    if (skill('kephi') && lethal) return { k: 'skill', idx: skill('kephi')!.idx };
  }
  if (odds >= 0.5 && skill('lodumani') && foe.hand.length) return { k: 'skill', idx: skill('lodumani')!.idx };
  return { k: 'none' };
}

/** 둥근 판에서 from 칸에서 앞으로 몇 칸 가야 to 칸인지(칸 번호가 길 순서) */
function ringGap(n: number, from: number, to: number): number {
  return (((to - from) % n) + n) % n;
}

export function botAction(s: GameState, seat: number): Action {
  const p = s.players[seat];
  const b = BOARDS[s.board];
  const ring = !!b.ring;
  /** 앞으로 갈 길이 넉넉한지(골이 가까우면 이동 카드·기술을 아낀다. 둥근 판은 늘 넉넉) */
  const longWay = (n: number) => ring || b.dist[p.tile] > n;

  if (s.phase === 'battle' && s.battle) return { t: 'battle', pick: battlePick(s, seat) };

  if (s.phase === 'branch' && s.pending) {
    const scores = s.pending.options.map((o) => routeScore(s, o));
    const best = scores.indexOf(Math.max(...scores));
    return { t: 'branch', choice: Math.max(0, best) };
  }

  if (s.phase === 'challenge' && s.challenge) {
    const foe = s.players[s.challenge.foe];
    const odds = battleOdds(s, seat, foe.seat);
    const safe = p.hp > teamPower(foe) * 1.5;
    // 앞선 상대일수록 덤빌 가치가 크다
    const ahead = ring || b.dist[foe.tile] <= b.dist[p.tile] + 2;
    return { t: 'challenge', fight: odds >= 0.6 && safe && (ahead || odds >= 0.75) };
  }

  // 내 차례: 카드 → 기술 → 굴리기
  if (!s.usedItem) {
    const usable = p.hand.map((item, slot) => ({ item, slot })).filter(({ slot }) => itemBlockReason(s, seat, slot) === null);
    const pick = (id: string) => usable.find((o) => o.item === id);
    const lead = leaderFoe(s, seat);
    const leadGap = lead === null ? 0 : b.dist[p.tile] - b.dist[s.players[lead].tile];
    if (pick('ginseng') && p.hp <= p.maxHp - 10) return { t: 'item', slot: pick('ginseng')!.slot };
    if (pick('banana') && leadGap >= -2) return { t: 'item', slot: pick('banana')!.slot };
    if (pick('turtle') && leadGap >= 0 && lead !== null && s.players[lead].luck !== 'lo') return { t: 'item', slot: pick('turtle')!.slot };
    if (pick('owl') && p.hp <= p.maxHp * 0.4) return { t: 'item', slot: pick('owl')!.slot };
    if (pick('balloon')) {
      // 둥근 판: 그 상대가 자기 방향으로 몇 칸 가면 내 칸에 닿는지
      const behind = (o: { seat: number; tile: number }) => (ring
        ? (moveDir(s, o.seat) > 0 ? ringGap(b.tiles.length, o.tile, p.tile) : ringGap(b.tiles.length, p.tile, o.tile))
        : b.dist[o.tile] - b.dist[p.tile]);
      const chasers = s.players.filter((o) => areFoes(s, seat, o.seat) && !o.out && !o.finished && behind(o) > 0 && behind(o) <= 6);
      if (chasers.length) return { t: 'item', slot: pick('balloon')!.slot };
    }
    if (pick('shoe') && longWay(4)) return { t: 'item', slot: pick('shoe')!.slot };
  }
  if (!s.usedSkill) {
    for (const [idx, m] of p.team.entries()) {
      if (skillBlockReason(s, seat, idx) !== null) continue;
      const sk = CHARACTERS[m.id].skill;
      // 전투 기술이 있는 팀은 게이지를 아낀다
      const saver = p.team.some((o) => CHARACTERS[o.id].skill.when === 'battle');
      if ((m.id === 'uni' || m.id === 'sue') && p.hp <= p.maxHp - 8) return { t: 'skill', idx };
      if ((m.id === 'bazzi' || m.id === 'mos') && longWay(5) && (!saver || p.gauge >= sk.cost + 50)) return { t: 'skill', idx };
    }
  }
  return { t: 'roll' };
}

/** 봇 행동이 실패했을 때 판이 멈추지 않도록 하는 가장 단순한 행동 */
export function fallbackAction(s: GameState): Action {
  switch (s.phase) {
    case 'battle': return { t: 'battle', pick: { k: 'none' } };
    case 'branch': return { t: 'branch', choice: 0 };
    case 'challenge': return { t: 'challenge', fight: false };
    default: return { t: 'roll' };
  }
}
