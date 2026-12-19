/**
 * 화면용 상태 갱신. 서버가 보낸 이벤트를 하나씩 보여 주는 동안 HUD(체력·카드 수·위치·게이지)를
 * 애니메이션에 맞춰 바꾸는 데 쓴다. 이벤트 묶음이 끝나면 서버가 보낸 상태로 덮어쓴다.
 */
import { DECK_SIZE, type ItemId } from '../shared/data.ts';
import { GAUGE_MAX, GAUGE_PER_STEP, PEACE_TURNS, roundsOf, type GameEvent, type GameView } from '../shared/rules.ts';

function removeCard(v: GameView, seat: number, item: ItemId | null | undefined): void {
  const hand = v.players[seat].hand;
  let i = item ? hand.indexOf(item) : -1;
  if (i < 0) i = hand.indexOf(null);
  if (i < 0) i = hand.length - 1;
  if (i >= 0) hand.splice(i, 1);
}

function heal(v: GameView, seat: number, amount: number | undefined): void {
  if (!amount) return;
  const p = v.players[seat];
  p.hp = Math.min(p.maxHp, p.hp + amount);
}

export function applyEvent(v: GameView, e: GameEvent): void {
  switch (e.e) {
    case 'turn': {
      // 턴을 마친 팀의 부엉이 턴이 줄어든다
      const prev = v.players[v.turn];
      if (prev && prev.peace > 0) prev.peace--;
      // 함정은 놓은 팀의 차례가 돌아오면(건너뛴 자리 포함) 사라진다
      const n = v.players.length;
      for (let k = 1, seat = (v.turn + 1) % n; k <= n; k++, seat = (seat + 1) % n) {
        v.traps = v.traps.filter((t) => t.owner !== seat);
        if (seat === e.seat) break;
      }
      v.turn = e.seat;
      v.round = e.round;
      v.phase = 'act';
      v.pending = null;
      v.challenge = null;
      v.battle = null;
      v.move = null;
      v.usedItem = false;
      v.usedSkill = false;
      v.turnDice = 0;
      v.turnSteps = 0;
      v.boosted = false;
      break;
    }
    case 'skip':
      v.players[e.seat].skip = e.left;
      break;
    case 'roll':
      v.players[e.seat].luck = null;
      break;
    case 'branch':
      v.phase = 'branch';
      v.pending = { steps: e.steps, options: [...e.options] };
      break;
    case 'meet':
      v.phase = 'challenge';
      v.challenge = { foe: e.foe, tile: e.tile };
      break;
    case 'pass':
      v.phase = 'act';
      v.challenge = null;
      break;
    case 'move': {
      const p = v.players[e.seat];
      p.tile = e.path[e.path.length - 1];
      p.gauge = Math.min(GAUGE_MAX, p.gauge + GAUGE_PER_STEP * e.path.length);
      v.phase = 'act';
      v.pending = null;
      break;
    }
    case 'push':
      v.players[e.seat].tile = e.path[e.path.length - 1];
      break;
    case 'help':
      // 밀린 편의 이동은 뒤따르는 move 이벤트가 옮긴다
      break;
    case 'jump':
      v.players[e.seat].tile = e.to;
      break;
    case 'tile': {
      const p = v.players[e.seat];
      if (e.gauge) p.gauge = Math.min(GAUGE_MAX, p.gauge + e.gauge);
      if (e.luck) p.luck = e.luck;
      if (e.weather) v.weather = e.weather;
      if (e.kind === 'curse') p.hand = [];
      break;
    }
    case 'jail': {
      const p = v.players[e.seat];
      if (e.needle) removeCard(v, e.seat, 'needle');
      p.jail = e.turns;
      break;
    }
    case 'escape':
      v.players[e.seat].jail = e.left;
      break;
    case 'draw':
      if (!e.full) {
        const p = v.players[e.seat];
        p.hand.push(e.item ?? null);
        p.pile = p.pile > 0 ? p.pile - 1 : DECK_SIZE - 1; // 더미가 비었으면 덱을 다시 섞어 한 장
      }
      break;
    case 'item': {
      removeCard(v, e.seat, e.item);
      v.usedItem = true;
      heal(v, e.seat, e.heal);
      if (e.item === 'turtle' && e.target !== undefined) v.players[e.target].luck = 'lo';
      if (e.item === 'owl') v.players[e.seat].peace = PEACE_TURNS;
      if (e.item === 'balloon' && e.tile !== undefined) {
        v.traps = v.traps.filter((t) => t.tile !== e.tile);
        v.traps.push({ tile: e.tile, owner: e.seat, turns: 1 });
      }
      break;
    }
    case 'skill': {
      const p = v.players[e.seat];
      p.gauge -= e.cost;
      v.usedSkill = true;
      heal(v, e.seat, e.heal);
      break;
    }
    case 'trap': {
      if (e.needle) removeCard(v, e.seat, 'needle');
      v.players[e.seat].skip += e.turns;
      v.traps = v.traps.filter((t) => !(t.tile === e.tile && t.owner === e.owner));
      break;
    }
    case 'clash':
      v.phase = 'battle';
      v.move = null;
      v.battle = { id: e.id, a: e.a, b: e.b, tile: e.tile, resume: 'land', steps: 0, forced: e.forced, ...(e.pushed ? { pushed: true } : {}) };
      break;
    case 'battle':
      for (const side of [e.a, e.b]) {
        const p = v.players[side.seat];
        p.hp = side.hpAfter;
        if (side.pick?.card) removeCard(v, side.seat, side.pick.card);
        if (side.pick?.cost) p.gauge -= side.pick.cost;
      }
      v.phase = 'act';
      v.battle = null;
      break;
    case 'steal':
      for (const item of e.items) {
        removeCard(v, e.from, item ?? null);
        v.players[e.to].hand.push(item ?? null);
      }
      break;
    case 'out': {
      const p = v.players[e.seat];
      p.out = true;
      p.hp = 0;
      p.skip = 0;
      p.jail = 0;
      v.outs.push(e.seat);
      v.traps = v.traps.filter((t) => t.owner !== e.seat);
      break;
    }
    case 'finish':
      v.players[e.seat].finished = true;
      break;
    // ── 이야기 판 ──
    case 'mfight': {
      const p = v.players[e.seat];
      p.hp = e.me.hpAfter;
      if (e.me.pick?.card) removeCard(v, e.seat, e.me.pick.card);
      if (e.me.pick?.cost) p.gauge -= e.me.pick.cost;
      const m = v.story?.mons.find((x) => x.id === e.mon);
      if (m?.boss) m.hp = e.foe.hpAfter;
      if (v.story && e.winner === 'mon') v.story.losses = (v.story.losses ?? 0) + 1;
      break;
    }
    case 'mform': {
      const m = v.story?.mons.find((x) => x.id === e.mon);
      if (m) {
        delete m.next;
        Object.assign(m, { form: e.form, hp: e.hp, maxHp: e.hp, dice: e.dice, add: e.add, power: e.power });
      }
      break;
    }
    case 'mdown': {
      if (v.story) {
        v.story.mons = v.story.mons.filter((x) => x.id !== e.mon);
        if (!e.boss) v.story.kills++;
      }
      heal(v, e.seat, e.heal);
      if (e.gauge) v.players[e.seat].gauge = Math.min(GAUGE_MAX, v.players[e.seat].gauge + e.gauge);
      break;
    }
    case 'bomb':
      if (v.story?.bomb) v.story.bomb.tile = e.tile;
      break;
    case 'boom':
      if (e.seat !== null) {
        v.players[e.seat].hp = e.hpAfter;
        if (v.story) v.story.bombHits++;
      }
      if (v.story?.bomb) v.story.bomb.tile = null;
      break;
    case 'flag': {
      const f = (v.flags ?? []).find((x) => x.tile === e.tile);
      if (f) f.side = v.players[e.seat].side;
      heal(v, e.seat, e.heal);
      break;
    }
    case 'end':
      // 라운드가 다 차서 끝나면 서버는 다음 라운드 첫 자리로 넘긴 뒤 끝낸다
      if (e.reason === 'rounds') { v.turn = v.first ?? 0; v.round = roundsOf(v) + 1; }
      v.phase = 'ended';
      v.ranking = [...e.ranking];
      v.winner = e.winner;
      break;
    default:
      break;
  }
}
