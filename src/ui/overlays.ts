/**
 * 보드 위에 뜨는 DOM 연출: 이동 주사위, 판정 주사위(운명·탈출), 결투 시작, 전투 장면.
 * 시간(ms)은 서버가 기다려 주는 시간(protocol.ts animMs)에 맞춘다.
 */
import { CHARACTERS, ITEMS, SIDE_NAMES } from '../shared/data.ts';
import { diceOf, type DecoId } from '../shared/deco.ts';
import type { SeatInfo } from '../shared/protocol.ts';
import { SECOND_HEAD, firstFaces, type BattleSide, type GameEvent } from '../shared/rules.ts';
import { monName } from '../shared/story.ts';
import { sfx } from '../audio/sound.ts';
import { el } from './dom.ts';
import { DieView } from './dice.ts';
import { cardIcon, monPic, portrait } from './pics.ts';
import { SEAT_CSS, wait } from './theme.ts';

/** 멈춘 주사위(나온 수 딱지). skin: 굴린 사람의 꾸미기 주사위 */
function dieFace(n: number, cls = '', skin: DecoId | null = null): HTMLElement {
  return new DieView(cls, skin).show(n).el;
}

/** 주사위 여러 개를 굴리다가 멈춘다(주사위마다 장면을 어긋나게 해 따로 구르는 것처럼). skin: 굴린 사람의 꾸미기 주사위 */
async function tumble(slots: HTMLElement[], values: number[], ms: number, cls = '', skin: DecoId | null = null): Promise<void> {
  const until = Date.now() + ms;
  const dice = slots.map((s) => {
    const d = new DieView(cls, skin);
    s.classList.add('rolling');
    s.replaceChildren(d.el);
    return d;
  });
  sfx('dice');
  for (let step = 0; Date.now() < until; step++) {
    dice.forEach((d, i) => d.roll(step + i * 2));
    await wait(80);
  }
  slots.forEach((s, i) => { s.classList.remove('rolling'); dice[i].show(values[i]); });
  sfx('diceStop');
}

async function fadeOut(box: HTMLElement, ms: number): Promise<void> {
  box.classList.add('out');
  await wait(ms);
  box.remove();
}

const LUCK_TEXT: Record<'hi' | 'lo', string> = { hi: '행운! 4~6', lo: '먹구름… 1~3' };

/** 판 위 주사위 창 자리: 굴린 말을 가리지 않게 말의 반대쪽(위 또는 아래). 없으면 가운데 */
export type PopAt = 'top' | 'bottom' | null;
const atClass = (at: PopAt) => (at ? ` at-${at}` : '');

/** 이동 주사위: 굴러가다 멈추고 이동 칸 수를 보여 준다. skin: 굴린 사람의 꾸미기 주사위 */
export async function showMoveDice(host: HTMLElement, e: Extract<GameEvent, { e: 'roll' }>, who: string, color: string, ms: number, at: PopAt = null, skin: DecoId | null = null): Promise<void> {
  const box = el('div', { class: `dice-pop${atClass(at)}`, style: `--c:${color}` }, el('div', { class: 'dice-who' }, who));
  if (e.luck) box.append(el('div', { class: `dice-luck ${e.luck}` }, LUCK_TEXT[e.luck as 'hi' | 'lo']));
  const row = el('div', { class: 'dice-row' });
  const slots = e.dice.map(() => el('div', { class: 'die-slot' }));
  row.append(...slots);
  const label = el('div', { class: 'dice-total' });
  box.append(row, label);
  host.append(box);
  await tumble(slots, e.dice, ms * 0.45, '', skin);
  const parts = [...e.dice.map(String)];
  if (e.bonus) parts.push(`+${e.bonus}`);
  label.textContent = parts.length > 1 ? `${parts.join(' + ').replace('+ +', '+ ')} = ${e.total}칸` : `${e.total}칸`;
  await wait(ms * 0.45);
  await fadeOut(box, ms * 0.1);
}

/**
 * 팀전 선공 주사위(판 시작): 면마다 빨강·파랑으로 칠한 주사위(rules.ts FIRST_DIE)가 색을 바꿔 가며 구르다
 * 멈춘 면의 색 편이 먼저 굴린다. mySide: 내 편(관전이면 null). ms 는 서버가 기다려 주는 시간(protocol.ts FIRST_ROLL_MS)
 */
export async function showFirstDie(host: HTMLElement, roll: { face: number; side: number }, mySide: number | null, ms: number): Promise<void> {
  const box = el('div', { class: 'dice-pop first-pop', style: `--c:${SEAT_CSS[0]}` }, el('div', { class: 'dice-who' }, '선공 주사위'));
  const legend = el('div', { class: 'first-legend' },
    ...[0, 1].map((side) => el('span', { style: `--c:${SEAT_CSS[side]}` }, `${firstFaces(side).join('·')} ${SIDE_NAMES[side]}`)));
  const slot = el('div', { class: 'die-slot rolling' });
  const label = el('div', { class: 'dice-total' });
  const sub = el('div', { class: 'first-sub' });
  box.append(legend, el('div', { class: 'dice-row' }, slot), label, sub);
  host.append(box);
  const die = new DieView('first');
  slot.replaceChildren(die.el);
  const paint = (side: number) => {
    die.el.classList.toggle('s1', side === 1);
    box.style.setProperty('--c', SEAT_CSS[side]);
  };
  sfx('dice');
  const until = Date.now() + ms * 0.4;
  for (let step = 0; Date.now() < until; step++) {
    die.roll(step);
    paint(step % 2);
    await wait(90);
  }
  slot.classList.remove('rolling');
  die.show(roll.face);
  paint(roll.side);
  sfx('diceStop');
  label.textContent = `${SIDE_NAMES[roll.side]} 먼저!`;
  label.style.color = SEAT_CSS[roll.side];
  if (mySide !== null) sub.textContent = mySide === roll.side ? '우리 편이 먼저 굴린다' : `상대 편이 먼저 · 우리 편은 ${SECOND_HEAD}칸 앞에서 출발`;
  sfx(mySide === null || mySide === roll.side ? 'good' : 'turn');
  await wait(ms * 0.5);
  await fadeOut(box, ms * 0.1);
}

/** 판정 주사위 2개(운명의 주사위, 감옥 탈출) */
export async function showJudge(host: HTMLElement, title: string, dice: [number, number], verdict: string, good: boolean, ms: number, at: PopAt = null, skin: DecoId | null = null): Promise<void> {
  const box = el('div', { class: `dice-pop judge${atClass(at)}` }, el('div', { class: 'dice-who' }, title));
  const row = el('div', { class: 'dice-row' });
  const slots = [el('div', { class: 'die-slot' }), el('div', { class: 'die-slot' })];
  row.append(...slots);
  const label = el('div', { class: `dice-total ${good ? 'good' : 'bad'}` });
  box.append(row, label);
  host.append(box);
  await tumble(slots, dice, ms * 0.4, 'judge', skin);
  label.textContent = verdict;
  sfx(good ? 'good' : 'bad');
  await wait(ms * 0.5);
  await fadeOut(box, ms * 0.1);
}

/**
 * 결투 시작: 두 팀이 마주 선다.
 * tint: 자리마다 색 번호(theme.ts SEAT_CSS). 개인전은 자리 번호, 팀전은 편
 */
export async function showClash(host: HTMLElement, e: Extract<GameEvent, { e: 'clash' }>, seats: SeatInfo[], tint: number[], ms: number): Promise<void> {
  const side = (seat: number, role: string) => el('div', { class: 'cl-side', style: `--c:${SEAT_CSS[tint[seat]]}` },
    portrait(seats[seat].team[role === '공격' ? 0 : 1].id, 56, '', tint[seat]), el('b', {}, seats[seat].name), el('small', {}, role === '공격' ? '덤빈 팀' : '막는 팀'));
  const box = el('div', { class: 'clash-pop' },
    el('div', { class: 'cl-title' }, e.forced ? '결투장! 피할 수 없다' : e.pushed ? '밀려 가다 만났다! 피할 수 없다' : '결투!'),
    el('div', { class: 'cl-row' }, side(e.a, '공격'), el('div', { class: 'cl-vs' }, 'VS'), side(e.b, '수비')));
  host.append(box);
  sfx('vs');
  await wait(ms * 0.85);
  await fadeOut(box, ms * 0.15);
}

interface SidePart { root: HTMLElement; dice: HTMLElement; slots: HTMLElement[]; total: HTMLElement; calc: HTMLElement; res: HTMLElement; side: BattleSide }

function pickTag(s: BattleSide, tint: number): HTMLElement | null {
  if (!s.pick) return null;
  if (s.pick.card) return el('div', { class: 'bt-tag card' }, cardIcon(s.pick.card, 22), el('span', {}, ITEMS[s.pick.card].name));
  if (s.pick.skill) return el('div', { class: 'bt-tag skill' }, portrait(s.pick.skill, 22, '', tint), el('span', {}, CHARACTERS[s.pick.skill].skill.name));
  return null;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/**
 * 전투 장면: 덤빈 팀의 공격 주사위 대 막는 팀의 방어 주사위.
 * 고른 카드·기술 공개 → 주사위 → (슈퍼스타·저격으로 바뀐 눈) → 합계(작전·날씨·기술) → (악마로 맞바꿈) → 승패, 피해, 밀려남
 */
export async function showBattle(host: HTMLElement, e: Extract<GameEvent, { e: 'battle' }>, seats: SeatInfo[], tint: number[], mySeat: number, ms: number): Promise<void> {
  const box = el('div', { class: 'bt' });
  const arena = el('div', { class: 'bt-arena' });
  const parts: SidePart[] = [];
  for (const s of [e.a, e.b]) {
    const atk = s.role === 'atk';
    const tags = el('div', { class: 'bt-tags' });
    const dice = el('div', { class: 'bt-dice' });
    const slots = s.dice.map(() => el('div', { class: 'die-slot sm' }));
    dice.append(...slots);
    const total = el('div', { class: 'bt-total' }, '?');
    const calc = el('div', { class: 'bt-calc' });
    const res = el('div', { class: 'bt-res' });
    const root = el('div', { class: `bt-side ${atk ? 'atk' : 'def'}${s.seat === mySeat ? ' me' : ''}`, style: `--c:${SEAT_CSS[tint[s.seat]]}` },
      el('div', { class: 'bt-role' }, atk ? '덤빈 팀 · 공격 주사위' : '막는 팀 · 방어 주사위'),
      el('div', { class: 'bt-head' }, portrait(s.char, 54, '', tint[s.seat]), el('div', { class: 'bt-name' }, el('b', {}, CHARACTERS[s.char].name), el('small', {}, seats[s.seat]?.name ?? ''))),
      tags, dice, total, calc, res);
    parts.push({ root, dice, slots, total, calc, res, side: s });
    arena.append(root);
    if (atk) arena.append(el('div', { class: 'bt-vs' }, 'VS'));
  }
  const note = el('div', { class: 'bt-note' });
  const verdict = el('div', { class: 'bt-verdict' });
  box.append(arena, note, verdict);
  host.append(box);

  // 1) 고른 카드·기술 공개
  await wait(ms * 0.06);
  for (const p of parts) {
    const t = pickTag(p.side, tint[p.side.seat]);
    const tags = p.root.querySelector('.bt-tags')!;
    if (t) tags.append(t);
    else tags.append(el('div', { class: 'bt-tag none' }, '맨손'));
  }
  await wait(ms * 0.08);

  // 2) 주사위(굴리던 눈 → 바뀌기 전 눈)
  const changedFrom = (s: BattleSide) => s.dice.map((v, i) => (s.changed.includes(i) ? Math.max(1, Math.min(6, v === 6 ? 2 : 5)) : v));
  // 싸운 캐릭터가 고른 주사위(꾸미기, 캐릭터마다 따로)
  const skin = (s: BattleSide) => diceOf(seats[s.seat]?.look, s.char);
  await Promise.all(parts.map((p) => tumble(p.slots, changedFrom(p.side), ms * 0.2, '', skin(p.side))));
  await wait(ms * 0.04);
  // 3) 슈퍼스타·저격으로 바뀐 눈
  if (parts.some((p) => p.side.changed.length)) {
    for (const p of parts) {
      for (const i of p.side.changed) {
        const v = p.side.dice[i];
        p.slots[i].replaceChildren(dieFace(v, v === 6 ? 'star' : 'snipe', skin(p.side)));
        p.slots[i].classList.add('changed');
      }
    }
    await wait(ms * 0.08);
  }

  // 4) 합계
  for (const p of parts) {
    const s = p.side;
    const bits = [`주사위 ${sum(s.dice)}`];
    if (s.wit) bits.push(`작전 +${s.wit}`);
    if (s.weather) bits.push(`날씨 ${s.weather > 0 ? '+' : ''}${s.weather}`);
    if (s.bond) bits.push(`인연 +${s.bond}`);
    if (s.bonus) bits.push(`기술 +${s.bonus}`);
    p.calc.textContent = bits.join(' ');
    p.total.textContent = String(s.before);
    p.total.classList.add('show');
  }
  if (e.rerolls) note.textContent = `같은 값이라 ${e.rerolls}번 다시 굴렸다!`;
  await wait(ms * 0.12);

  // 5) 악마: 최종 값 맞바꾸기
  if (e.swapped) {
    note.textContent = '악마 카드! 두 팀의 값이 뒤바뀐다';
    note.classList.add('devil');
    for (const p of parts) p.total.classList.add('swap');
    await wait(ms * 0.06);
    for (const p of parts) { p.total.textContent = String(p.side.total); p.total.classList.remove('swap'); }
    await wait(ms * 0.06);
  }

  // 6) 승패
  const W = e.winner === 'a' ? parts[0] : parts[1];
  const L = e.winner === 'a' ? parts[1] : parts[0];
  W.root.classList.add('win');
  L.root.classList.add('lose');
  const ls = L.side;
  if (ls.blocked === 'guard') { L.res.textContent = '철벽! 피해·밀림 없음'; L.res.classList.add('block'); }
  else if (ls.blocked === 'shield') { L.res.textContent = `방패! 피해 없음${ls.push ? ` · ${ls.push}칸 밀림` : ''}`; L.res.classList.add('block'); }
  else {
    L.res.textContent = `-${ls.damage}${ls.hpAfter <= 0 ? ' · 탈락!' : ls.push ? ` · ${ls.push}칸 밀림` : ''}`;
    L.res.classList.add('hurt');
  }
  W.res.textContent = '승리!';
  W.res.classList.add('good');
  const wName = seats[W.side.seat]?.name ?? '';
  verdict.textContent = W.side.role === 'atk' ? `${wName} 승리! 덤빈 팀이 이겼다` : `${wName} 승리! 막아 냈다`;
  verdict.classList.add('show');
  if (W.side.seat === mySeat) sfx('win');
  else if (L.side.seat === mySeat) sfx('lose');
  else sfx('hit');
  await wait(ms * 0.3);
  await fadeOut(box, ms * 0.06);
}

/**
 * AI 끼리 싸운 전투(protocol.ts quickBattle): 전투 무대 없이 판 위쪽에 작은 결과 창만 잠깐.
 * 두 팀 이름과 최종 값, 진 쪽 피해·밀림. ms = QUICK_BATTLE_MS
 */
export async function showQuickBattle(host: HTMLElement, e: Extract<GameEvent, { e: 'battle' }>, seats: SeatInfo[], tint: number[], ms: number): Promise<void> {
  const W = e.winner === 'a' ? e.a : e.b;
  const L = e.winner === 'a' ? e.b : e.a;
  const name = (s: BattleSide) => seats[s.seat]?.name ?? '?';
  const side = (s: BattleSide) => el('div', { class: `qb-side${s === W ? ' win' : ''}`, style: `--c:${SEAT_CSS[tint[s.seat]]}` },
    portrait(s.char, 30, '', tint[s.seat]),
    el('div', { class: 'qb-name' }, name(s)),
    el('b', { class: 'qb-total' }, String(s.total)));
  const lose = L.blocked === 'guard' ? '철벽! 피해 없음'
    : L.blocked === 'shield' ? `방패! 피해 없음${L.push ? ` · ${L.push}칸 밀림` : ''}`
      : `${name(L)} -${L.damage}${L.hpAfter <= 0 ? ' · 탈락!' : L.push ? ` · ${L.push}칸 밀림` : ''}`;
  const box = el('div', { class: 'dice-pop quick-pop', style: '--c:#ffe14d' },
    el('div', { class: 'dice-who' }, '결투!'),
    el('div', { class: 'qb-row' }, side(e.a), el('div', { class: 'qb-vs' }, 'VS'), side(e.b)),
    el('div', { class: 'qb-res' }, `${name(W)} 승리 · ${lose}`));
  host.append(box);
  sfx(L.blocked ? 'clash' : 'hit');
  await wait(ms * 0.9);
  await fadeOut(box, ms * 0.1);
}

/**
 * 이야기 판 몬스터 싸움: 내 팀(공격 자리 캐릭터, 무작위 카드·기술) 대 몬스터(정해 둔 주사위 + 힘).
 * 전투 장면(showBattle)과 같은 창. 끝까지 같으면 몬스터가 이긴다. ms = protocol.ts animMs(mfight).
 * change: 이 싸움으로 보스 체력이 0 이 되지만 두 번째 모습이 남았다(쓰러지지 않고 변신한다)
 */
export async function showMonFight(host: HTMLElement, e: Extract<GameEvent, { e: 'mfight' }>, seats: SeatInfo[], tint: number, ms: number, change = false): Promise<void> {
  const me = e.me;
  const foe = e.foe;
  const mName = monName(e.kind, e.form);
  // 두 번째 모습이면 그 모습 얼굴(mon/<kind>2.png)
  const face = (e.form ?? 1) >= 2 ? `${e.kind}2` : e.kind;
  const box = el('div', { class: 'bt mon-fight' });
  const arena = el('div', { class: 'bt-arena' });
  const mkSide = (cls: string, color: string, role: string, head: HTMLElement, n: number) => {
    const slots = Array.from({ length: n }, () => el('div', { class: 'die-slot sm' }));
    const part = {
      tags: el('div', { class: 'bt-tags' }), dice: el('div', { class: 'bt-dice' }, ...slots), slots,
      total: el('div', { class: 'bt-total' }, '?'), calc: el('div', { class: 'bt-calc' }), res: el('div', { class: 'bt-res' }),
      root: el('div', {}),
    };
    part.root = el('div', { class: `bt-side ${cls}`, style: `--c:${color}` }, el('div', { class: 'bt-role' }, role), head, part.tags, part.dice, part.total, part.calc, part.res);
    return part;
  };
  const A = mkSide('atk me', SEAT_CSS[tint], '내 팀', el('div', { class: 'bt-head' }, portrait(me.char, 54, '', tint), el('div', { class: 'bt-name' }, el('b', {}, CHARACTERS[me.char].name), el('small', {}, seats[me.seat]?.name ?? ''))), me.dice.length);
  const B = mkSide(`def foe${e.boss ? ' boss' : ''}`, e.boss ? '#ff5a4a' : '#b07cff', e.boss ? '보스' : '몬스터', el('div', { class: 'bt-head' }, monPic(face, mName, 54), el('div', { class: 'bt-name' }, el('b', {}, mName), el('small', {}, `주사위 ${foe.dice.length}개 + ${foe.add}`))), foe.dice.length);
  arena.append(A.root, el('div', { class: 'bt-vs' }, 'VS'), B.root);
  const note = el('div', { class: 'bt-note' });
  const verdict = el('div', { class: 'bt-verdict' });
  box.append(arena, note, verdict);
  host.append(box);

  await wait(ms * 0.06);
  A.tags.append(pickTag(me, tint) ?? el('div', { class: 'bt-tag none' }, '맨손'));
  B.tags.append(el('div', { class: 'bt-tag none' }, e.boss ? '보스의 힘' : '몬스터의 힘'));
  await wait(ms * 0.07);
  const was = (dice: number[], changed: number[]) => dice.map((v, i) => (changed.includes(i) ? Math.max(1, Math.min(6, v === 6 ? 2 : 5)) : v));
  const skin = diceOf(seats[me.seat]?.look, me.char);
  await Promise.all([tumble(A.slots, was(me.dice, me.changed), ms * 0.2, '', skin), tumble(B.slots, was(foe.dice, foe.changed), ms * 0.2)]);
  await wait(ms * 0.04);
  if (me.changed.length || foe.changed.length) {
    for (const i of me.changed) { A.slots[i].replaceChildren(dieFace(me.dice[i], 'star', skin)); A.slots[i].classList.add('changed'); }
    for (const i of foe.changed) { B.slots[i].replaceChildren(dieFace(foe.dice[i], 'snipe')); B.slots[i].classList.add('changed'); }
    await wait(ms * 0.08);
  }
  const bits = [`주사위 ${sum(me.dice)}`];
  if (me.wit) bits.push(`작전 +${me.wit}`);
  if (me.weather) bits.push(`날씨 ${me.weather > 0 ? '+' : ''}${me.weather}`);
  if (me.bond) bits.push(`인연 +${me.bond}`);
  if (me.bonus) bits.push(`기술 +${me.bonus}`);
  A.calc.textContent = bits.join(' ');
  B.calc.textContent = `주사위 ${sum(foe.dice)} 힘 ${foe.add >= 0 ? '+' : ''}${foe.add}`;
  A.total.textContent = String(me.before);
  B.total.textContent = String(foe.before);
  A.total.classList.add('show');
  B.total.classList.add('show');
  if (e.rerolls) note.textContent = e.rerolls >= 5 ? '끝까지 같아서 몬스터가 이긴다!' : `같은 값이라 ${e.rerolls}번 다시 굴렸다!`;
  await wait(ms * 0.12);
  if (e.swapped) {
    note.textContent = '악마 카드! 두 값이 뒤바뀐다';
    note.classList.add('devil');
    A.total.classList.add('swap');
    B.total.classList.add('swap');
    await wait(ms * 0.06);
    A.total.textContent = String(me.total);
    B.total.textContent = String(foe.total);
    A.total.classList.remove('swap');
    B.total.classList.remove('swap');
    await wait(ms * 0.06);
  }
  const win = e.winner === 'me';
  (win ? A : B).root.classList.add('win');
  (win ? B : A).root.classList.add('lose');
  if (win) {
    A.res.textContent = '승리!';
    A.res.classList.add('good');
    if (e.boss) {
      const down = foe.hpAfter <= 0;
      B.res.textContent = `-${foe.damage}${down ? (change ? ' · 변신!' : ' · 쓰러짐!') : ` · 남은 체력 ${foe.hpAfter}`}`;
      verdict.textContent = down
        ? (change ? `${mName}이(가) 쓰러지지 않는다… 변신한다!` : `${mName}을(를) 쓰러뜨렸다!`)
        : `${mName}에게 ${foe.damage} 피해! 아직 버틴다`;
    } else {
      B.res.textContent = '쓰러짐!';
      verdict.textContent = `${mName}을(를) 무찔렀다!`;
    }
    B.res.classList.add('hurt');
    sfx('win');
  } else {
    B.res.textContent = '승리!';
    B.res.classList.add('good');
    if (me.blocked === 'guard') { A.res.textContent = '철벽! 피해·밀림 없음'; A.res.classList.add('block'); }
    else if (me.blocked === 'shield') { A.res.textContent = `방패! 피해 없음${me.push ? ` · ${me.push}칸 밀림` : ''}`; A.res.classList.add('block'); }
    else { A.res.textContent = `-${me.damage}${me.hpAfter <= 0 ? ' · 쓰러짐!' : me.push ? ` · ${me.push}칸 밀림` : ''}`; A.res.classList.add('hurt'); }
    verdict.textContent = `${mName}에게 졌다…`;
    sfx('lose');
  }
  verdict.classList.add('show');
  await wait(ms * 0.3);
  await fadeOut(box, ms * 0.06);
}
