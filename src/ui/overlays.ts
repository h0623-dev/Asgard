/**
 * 보드 위에 뜨는 DOM 연출: 이동 주사위, 배틀 결과.
 * 시간(ms)은 서버가 기다려 주는 시간(protocol.ts animMs)에 맞춘다.
 */
import { CHARACTERS, MONSTERS } from '../shared/data.ts';
import type { SeatInfo } from '../shared/protocol.ts';
import type { BattleSide, DieRoll, GameEvent } from '../shared/rules.ts';
import { el } from './dom.ts';
import { monsterPic, portrait } from './pics.ts';
import { faceInfo } from './texts.ts';
import { wait } from './theme.ts';

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

function dieFace(n: number): HTMLElement {
  const face = el('div', { class: 'die' });
  for (let i = 0; i < 9; i++) face.append(el('i', { class: PIPS[n]?.includes(i) ? 'pip' : '' }));
  return face;
}

/** 이동 주사위: 굴러가다 멈추고 이동 칸 수를 보여 준다 */
export async function showMoveDie(host: HTMLElement, die: number, total: number, who: string, color: string, ms: number): Promise<void> {
  const box = el('div', { class: 'dice-pop', style: `--c:${color}` }, el('div', { class: 'dice-who' }, who));
  const slot = el('div', { class: 'die-slot rolling' });
  box.append(slot);
  const label = el('div', { class: 'dice-total' });
  box.append(label);
  host.append(box);
  const tumbleUntil = Date.now() + ms * 0.45;
  while (Date.now() < tumbleUntil) {
    slot.replaceChildren(dieFace(1 + Math.floor(Math.random() * 6)));
    await wait(70);
  }
  slot.classList.remove('rolling');
  slot.replaceChildren(dieFace(die));
  label.textContent = total === die ? `${total}칸` : `${die} + ${total - die} = ${total}칸`;
  await wait(ms * 0.45);
  box.classList.add('out');
  await wait(ms * 0.1);
  box.remove();
}

function faceChip(r: DieRoll): HTMLElement {
  const f = faceInfo(r.face);
  const chip = el('div', { class: `face ${f.cls}` }, el('b', {}, f.big), el('small', {}, r.char && f.cls === 'star' ? CHARACTERS[r.char].skill.name : f.small));
  if (!r.char) return el('div', { class: 'b-roll' }, chip);
  return el('div', { class: 'b-roll' }, portrait(r.char, 26), chip);
}

function sideHead(side: BattleSide, seats: SeatInfo[], colors: string[]): HTMLElement {
  if (side.monster) {
    const m = MONSTERS[side.monster];
    return el('div', { class: 'b-head' }, monsterPic(side.monster, 46), el('div', { class: 'b-name' }, m.name, el('small', {}, `체력 ${m.hp}`)));
  }
  const s = seats[side.seat!];
  return el('div', { class: 'b-head', style: `--c:${colors[side.seat!]}` }, portrait(s.team[0].id, 40), el('div', { class: 'b-name' }, s.name));
}

/** 배틀 결과: 양쪽 주사위 → 합계 → 피해·승패 */
export async function showBattle(host: HTMLElement, e: Extract<GameEvent, { e: 'battle' }>, seats: SeatInfo[], colors: string[], mySeat: number, ms: number): Promise<void> {
  const pve = e.kind === 'pve';
  const title = pve ? '몬스터 배틀!' : '배틀!';
  const box = el('div', { class: 'battle-pop' }, el('div', { class: 'b-title' }, title));
  const sides = el('div', { class: 'b-sides' });
  const parts: { dice: HTMLElement; sum: HTMLElement; res: HTMLElement; side: BattleSide }[] = [];
  for (const side of [e.a, e.b]) {
    const dice = el('div', { class: 'b-dice' });
    const sum = el('div', { class: 'b-sum' });
    const res = el('div', { class: 'b-res' });
    sides.append(el('div', { class: `b-side${side.seat === mySeat ? ' me' : ''}` }, sideHead(side, seats, colors), dice, sum, res));
    parts.push({ dice, sum, res, side });
    if (side === e.a) sides.append(el('div', { class: 'b-vs' }, 'VS'));
  }
  const verdict = el('div', { class: 'b-verdict' });
  box.append(sides, verdict);
  host.append(box);

  // 주사위가 하나씩
  const rolls = parts.flatMap((p) => p.side.dice.map((d) => ({ p, d })));
  const step = (ms * 0.32) / Math.max(1, rolls.length);
  for (const { p, d } of rolls) {
    p.dice.append(faceChip(d));
    await wait(step);
  }
  await wait(ms * 0.08);
  for (const p of parts) {
    const s = p.side;
    const bits = [`공격 ${s.atk}`, `방어 ${s.def}`];
    if (s.heal) bits.push(`회복 ${s.heal}`);
    p.sum.textContent = bits.join(' · ');
  }
  await wait(ms * 0.18);
  for (const p of parts) {
    const s = p.side;
    if (s.monster) {
      const m = MONSTERS[s.monster];
      p.res.textContent = `피해 ${s.damage} / 체력 ${m.hp}`;
      p.res.classList.toggle('hit', s.damage >= m.hp);
    } else if (s.shielded) {
      p.res.textContent = '방패로 막음!';
      p.res.classList.add('shield');
    } else {
      p.res.textContent = s.damage ? `-${s.damage}` : '피해 없음';
      p.res.classList.toggle('hurt', s.damage > 0);
    }
  }
  const nameOf = (s: BattleSide) => (s.monster ? MONSTERS[s.monster].name : seats[s.seat!].name);
  if (pve) verdict.textContent = e.winner === 'a' ? `${nameOf(e.a)} 승리! 카드 1장` : `${nameOf(e.b)}에게 졌다… 2칸 뒤로`;
  else verdict.textContent = e.winner ? `${nameOf(e.winner === 'a' ? e.a : e.b)} 승리!` : '무승부';
  verdict.classList.add('show');
  await wait(ms * 0.36);
  box.classList.add('out');
  await wait(ms * 0.06);
  box.remove();
}
