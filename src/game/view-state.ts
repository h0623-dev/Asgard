/**
 * 화면용 상태 갱신. 서버가 보낸 이벤트를 하나씩 보여 주는 동안 HUD(체력·카드 수·위치)를
 * 애니메이션에 맞춰 바꾸는 데 쓴다. 이벤트 묶음이 끝나면 서버가 보낸 상태로 덮어쓴다.
 */
import type { ItemId } from '../shared/data.ts';
import type { GameEvent, GameView } from '../shared/rules.ts';

function removeCard(v: GameView, seat: number, item: ItemId | null | undefined): void {
  const hand = v.players[seat].hand;
  let i = item ? hand.indexOf(item) : -1;
  if (i < 0) i = hand.indexOf(null);
  if (i < 0) i = hand.length - 1;
  if (i >= 0) hand.splice(i, 1);
}

function heal(v: GameView, seat: number, amount: number): void {
  const p = v.players[seat];
  p.hp = Math.min(p.maxHp, p.hp + amount);
}

export function applyEvent(v: GameView, e: GameEvent): void {
  switch (e.e) {
    case 'turn':
      v.turn = e.seat;
      v.round = e.round;
      v.phase = 'act';
      v.pending = null;
      break;
    case 'skip':
      v.players[e.seat].skip = e.left;
      break;
    case 'branch':
      v.phase = 'branch';
      v.pending = { steps: e.steps, options: [...e.options] };
      break;
    case 'move':
    case 'push': {
      const p = v.players[e.seat];
      p.tile = e.path[e.path.length - 1];
      if (e.e === 'move') v.pending = null;
      break;
    }
    case 'tile':
      if (e.heal) heal(v, e.seat, e.heal);
      break;
    case 'draw':
      if (!e.full) v.players[e.seat].hand.push(e.item ?? null);
      break;
    case 'item': {
      removeCard(v, e.seat, e.item);
      if (e.heal) heal(v, e.seat, e.heal);
      if (e.item === 'dart' && e.target !== undefined) {
        if (!e.damage) removeCard(v, e.target, 'shield');
        v.players[e.target].hp -= e.damage ?? 0;
      }
      break;
    }
    case 'trap': {
      if (e.needle) removeCard(v, e.seat, 'needle');
      v.players[e.seat].skip += e.turns;
      break;
    }
    case 'battle':
      for (const side of [e.a, e.b]) {
        if (side.seat === undefined) continue;
        v.players[side.seat].hp = side.hpAfter;
        if (side.shielded) removeCard(v, side.seat, 'shield');
      }
      break;
    case 'steal':
      for (const item of e.items) {
        removeCard(v, e.from, item ?? null);
        v.players[e.to].hand.push(item ?? null);
      }
      break;
    case 'burn':
      removeCard(v, e.seat, e.item);
      break;
    case 'ko': {
      const p = v.players[e.seat];
      p.tile = e.to;
      p.hp = e.hp;
      p.skip += 1;
      break;
    }
    case 'finish':
      v.players[e.seat].finished = true;
      break;
    case 'end':
      v.phase = 'ended';
      v.ranking = [...e.ranking];
      break;
    default:
      break;
  }
}
