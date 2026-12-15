/**
 * 봇(AI) 행동. 온라인 판의 빈자리, 연결이 끊긴 사람, 시간 초과, 연습 모드에서 쓴다.
 * 게임 난수를 쓰지 않는 결정적 규칙이라 서버와 클라이언트에서 같은 판단을 한다.
 */
import { BOARDS, MONSTERS, charStats, parseFace } from './data.ts';
import { bananaTarget, dartTarget, itemBlockReason, type Action, type GameState, type PlayerState } from './rules.ts';

/** 팀 주사위 공격 기댓값(★는 3으로 침) */
export function expectedAttack(p: PlayerState): number {
  let sum = 0;
  for (const m of p.team) {
    const faces = charStats(m.id, m.level).faces;
    for (const f of faces) {
      const pf = parseFace(f);
      sum += (pf.kind === 'atk' ? pf.value : pf.kind === 'star' ? 3 : 0) / faces.length;
    }
  }
  return sum + 1;
}

export function botAction(s: GameState, seat: number): Action {
  const p = s.players[seat];
  const b = BOARDS[s.board];

  if (s.phase === 'branch' && s.pending) {
    const shortcut = s.pending.options[1];
    if (shortcut === undefined) return { t: 'branch', choice: 0 };
    const gate = b.tiles[shortcut];
    const m = gate.monster ? MONSTERS[gate.monster] : null;
    const strong = m ? expectedAttack(p) >= m.hp * 0.85 : true;
    const healthy = p.hp >= p.maxHp * 0.45;
    return { t: 'branch', choice: strong && healthy ? 1 : 0 };
  }

  if (!s.usedItem) {
    const order = p.hand.map((item, slot) => ({ item, slot })).filter(({ slot }) => itemBlockReason(s, seat, slot) === null);
    const pick = (id: string) => order.find((o) => o.item === id);
    const ginseng = pick('ginseng');
    if (ginseng && p.hp <= p.maxHp - 8) return { t: 'item', slot: ginseng.slot };
    const banana = pick('banana');
    if (banana) {
      const t = bananaTarget(s, seat);
      if (t !== null && b.dist[s.players[t].tile] + 2 < b.dist[p.tile]) return { t: 'item', slot: banana.slot };
    }
    const dart = pick('dart');
    if (dart && dartTarget(s, seat) !== null) return { t: 'item', slot: dart.slot };
    const balloon = pick('balloon');
    if (balloon) {
      const chasers = s.players.filter((o) => o.seat !== seat && !o.finished && b.dist[o.tile] > b.dist[p.tile] && b.dist[o.tile] - b.dist[p.tile] <= 6);
      if (chasers.length) return { t: 'item', slot: balloon.slot };
    }
    const shoe = pick('shoe');
    if (shoe) return { t: 'item', slot: shoe.slot };
  }
  return { t: 'roll' };
}
