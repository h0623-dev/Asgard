/**
 * 뽑기 탭의 반짝 조각 상점(규칙은 src/shared/sparks.ts). 반짝 조각은 최고 레벨 캐릭터의 조각이 모인 것.
 * 물건: 뽑기 1번, 원하는 캐릭터 조각, 이번 주 꾸미기 넷(매주 월요일에 바뀐다). 누르면 사기 창이 뜨고, 서버에 요청만 한다.
 */
import { sfx } from '../audio/sound.ts';
import { CHARACTERS, CHAR_IDS, MAX_LEVEL, type CharId } from '../shared/data.ts';
import { DECOS, KIND_NAMES, isCharKind, isPart, leadOf, ownsDeco, type DecoId } from '../shared/deco.ts';
import type { Profile } from '../shared/progression.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import {
  SPARK_SHARD, SPARK_SUMMON, shardNeed, sparkLeft, sparkPrice, weekDecos, weekEnd, weekOf,
} from '../shared/sparks.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { decoIcon, icon, portrait, uiPic } from './pics.ts';

export interface SparkHost {
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
}

/** 반짝 조각 그림(붐힐 반짝 별) */
export const sparkIcon = (size = 18) => icon('spark', '✦', size);

/** 값: (반짝 조각 그림) 15 */
const price = (n: number, short = false) => el('span', { class: `ss-price${short ? ' short' : ''}` }, sparkIcon(14), String(n));

/** 이번 주가 끝나기까지 */
function leftText(now: number): string {
  const ms = weekEnd(weekOf(now)) - now;
  const h = Math.ceil(ms / 3_600_000);
  return h < 24 ? `${h}시간 뒤 바뀌어요` : `${Math.ceil(h / 24)}일 뒤 바뀌어요`;
}

/** 상점 물건 칸 */
function tile(pic: Node, name: string, cost: HTMLElement, note: string, soldOut: boolean, onClick: () => void): HTMLElement {
  const b = el('button', { type: 'button', class: `ss-item${soldOut ? ' sold' : ''}` },
    el('span', { class: 'ss-pic' }, pic), el('b', {}, name), cost, el('small', {}, note));
  b.addEventListener('click', () => { sfx('click'); onClick(); });
  return b;
}

/** 가진 반짝 조각 한 줄 */
const haveLine = (p: Profile) => el('div', { class: 'buy-have' }, '가진 반짝 조각', el('span', {}, sparkIcon(16), String(p.sparks)));

/** 캐릭터 고르기 줄(고를 수 없는 캐릭터는 흐리게, 까닭을 아래 글로) */
function charPicker(ids: CharId[], pick: CharId, sub: (id: CharId) => string, can: (id: CharId) => boolean, onPick: (id: CharId) => void): HTMLElement {
  const row = el('div', { class: 'ss-chars' });
  for (const id of ids) {
    const b = el('button', { type: 'button', class: `ss-char${id === pick ? ' on' : ''}`, 'aria-label': CHARACTERS[id].name },
      portrait(id, 40), el('small', {}, sub(id)));
    if (!can(id)) b.disabled = true;
    b.addEventListener('click', () => { sfx('click'); onPick(id); });
    row.append(b);
  }
  return row;
}

/** 상점 몸통: 남은 날, 물건 칸들 */
export function sparkShopBody(p: Profile, host: SparkHost, now = Date.now()): HTMLElement {
  const left = sparkLeft(p, now);
  const grid = el('div', { class: 'ss-grid' });
  grid.append(tile(icon('tile_joker', '?', 40), '뽑기 1번', price(SPARK_SUMMON.price, p.sparks < SPARK_SUMMON.price),
    left.summon ? `${left.summon}번 남음` : '이번 주 끝', !left.summon, () => buySummon(p, host, now)));
  const lvUp = uiPic('levelup');
  grid.append(tile(lvUp ? el('img', { src: lvUp, alt: '' }) : el('b', {}, '조각'), '캐릭터 조각', price(SPARK_SHARD.price, p.sparks < SPARK_SHARD.price),
    left.shard ? `${left.shard}개 남음` : '이번 주 끝', !left.shard, () => buyShard(p, host, now)));
  for (const id of weekDecos(weekOf(now))) {
    const def = DECOS[id];
    const mine = !isCharKind(def.kind) && p.decos.includes(id);
    grid.append(tile(decoIcon(id, 40), def.name, price(sparkPrice(id), p.sparks < sparkPrice(id)), mine ? '가지고 있어요' : KIND_NAMES[def.kind], mine,
      () => buyDeco(p, host, id)));
  }
  return el('div', { class: 'ss-body' },
    el('div', { class: 'ss-week' }, el('span', {}, '이번 주 상점'), el('small', {}, leftText(now))), grid);
}

/** 사기 창 공통: 위에 물건, 아래 가진 반짝 조각, 버튼은 몸통 안(값이 고르는 대로 바뀐다) */
function shopModal(title: string, body: HTMLElement[], buy: HTMLButtonElement | null): void {
  let close = () => {};
  const box = el('div', { class: 'buy-body ss-buy' }, ...body);
  if (buy) {
    box.append(buy);
    buy.addEventListener('click', () => close(), { capture: true });
  }
  close = showModal(title, box, [{ label: '그만두기', back: true }]);
}

function sendBuy(host: SparkHost, msg: ClientMsg): void {
  if (!host.online) { toast('서버에 연결된 뒤에 살 수 있습니다'); return; }
  sfx('star');
  host.send(msg);
}

function buySummon(p: Profile, host: SparkHost, now: number): void {
  const left = sparkLeft(p, now).summon;
  const can = left > 0 && p.sparks >= SPARK_SUMMON.price;
  const buy = el('button', { type: 'button', class: 'btn primary' }, '뽑기', el('small', {}, `반짝 조각 ${SPARK_SUMMON.price}개`));
  buy.disabled = !can;
  buy.addEventListener('click', () => sendBuy(host, { t: 'sparkBuy', item: 'summon' }));
  shopModal('반짝 뽑기', [
    el('div', { class: 'buy-item' }, icon('tile_joker', '?', 48), el('div', {}, el('b', {}, '뽑기 1번'), el('small', { class: 'muted' }, '코인 없이 캐릭터 하나'))),
    el('p', {}, left
      ? `반짝 조각 ${SPARK_SUMMON.price}개로 캐릭터를 하나 뽑아요. 확률은 코인 뽑기와 같아요. 이번 주에 ${left}번 더 할 수 있어요.`
      : `이번 주 반짝 뽑기 ${SPARK_SUMMON.perWeek}번을 다 했어요. 월요일에 다시 열려요.`),
    ...(left && !can ? [el('p', { class: 'muted' }, '반짝 조각이 모자라요. 최고 레벨 캐릭터가 뽑기에서 또 나오면 생겨요.')] : []),
    haveLine(p),
  ], buy);
}

function buyShard(p: Profile, host: SparkHost, now: number): void {
  const left = sparkLeft(p, now).shard;
  const ids = CHAR_IDS.filter((id) => p.chars[id]);
  const ok = (id: CharId) => shardNeed(p, id) > 0;
  const lead = leadOf(p);
  let pick: CharId | null = (lead && ok(lead) ? lead : ids.find(ok)) ?? null;
  let n = 1;
  const box = el('div', { class: 'ss-shard' });
  const buy = el('button', { type: 'button', class: 'btn primary' });
  buy.addEventListener('click', () => { if (pick) sendBuy(host, { t: 'sparkBuy', item: 'shard', char: pick, n }); });
  const draw = () => {
    if (!pick) {
      box.replaceChildren(el('p', {}, '조각이 더 필요한 캐릭터가 없어요. 모두 최고 레벨이거나 최고 레벨까지 올릴 조각이 이미 있어요.'));
      buy.hidden = true;
      return;
    }
    const need = shardNeed(p, pick);
    const most = Math.max(1, Math.min(left, need, Math.floor(p.sparks / SPARK_SHARD.price)));
    n = Math.min(Math.max(1, n), most);
    const have = p.shards[pick] ?? 0;
    const minus = el('button', { type: 'button', class: 'btn small', 'aria-label': '하나 빼기' }, '−');
    const plus = el('button', { type: 'button', class: 'btn small', 'aria-label': '하나 더' }, '+');
    const all = el('button', { type: 'button', class: 'btn small' }, '최대');
    minus.disabled = n <= 1;
    plus.disabled = all.disabled = n >= most;
    minus.addEventListener('click', () => { n--; draw(); });
    plus.addEventListener('click', () => { n++; draw(); });
    all.addEventListener('click', () => { n = most; draw(); });
    const cost = n * SPARK_SHARD.price;
    box.replaceChildren(
      charPicker(ids, pick, (id) => (p.chars[id] ?? 0) >= MAX_LEVEL ? '최고' : `Lv.${p.chars[id]}`, ok, (id) => { pick = id; n = 1; draw(); }),
      el('p', { class: 'ss-line' }, `${CHARACTERS[pick].name} 조각 ${have}개 · 최고 레벨까지 ${need}개 더`),
      el('div', { class: 'ss-step' }, minus, el('b', {}, `${n}개`), plus, all));
    buy.replaceChildren(`조각 ${n}개 사기`, el('small', {}, `반짝 조각 ${cost}개`));
    buy.disabled = !left || p.sparks < cost;
  };
  draw();
  shopModal('캐릭터 조각', [
    el('p', {}, left
      ? `반짝 조각 ${SPARK_SHARD.price}개로 고른 캐릭터의 조각 1개를 사요. 최고 레벨까지 필요한 만큼만 살 수 있고, 이번 주에 ${left}개 더 살 수 있어요.`
      : `이번 주 조각 ${SPARK_SHARD.perWeek}개를 다 샀어요. 월요일에 다시 열려요.`),
    box, haveLine(p),
  ], buy);
}

function buyDeco(p: Profile, host: SparkHost, id: DecoId): void {
  const def = DECOS[id];
  const cost = sparkPrice(id);
  const forChar = isCharKind(def.kind);
  const ids = CHAR_IDS.filter((c) => p.chars[c]);
  const free = (c: CharId) => !ownsDeco(p, id, c);
  const lead = leadOf(p);
  let pick: CharId | null = forChar ? ((lead && free(lead) ? lead : ids.find(free)) ?? null) : null;
  const owned = forChar ? !pick : p.decos.includes(id);
  const box = el('div', {});
  const buy = el('button', { type: 'button', class: 'btn primary' }, '사기', el('small', {}, `반짝 조각 ${cost}개`));
  buy.disabled = owned || p.sparks < cost;
  buy.addEventListener('click', () => sendBuy(host, forChar ? { t: 'sparkBuy', item: 'deco', id, char: pick ?? undefined } : { t: 'sparkBuy', item: 'deco', id }));
  const draw = () => {
    if (!forChar) {
      box.replaceChildren(el('p', {}, owned ? '이미 가진 이름표예요.' : '이름표는 계정에 하나씩 있어요. 사면 바로 달아요.'));
      return;
    }
    box.replaceChildren(
      charPicker(ids, pick ?? ids[0], (c) => free(c) ? CHARACTERS[c].name : '있음', free, (c) => { pick = c; draw(); }),
      el('p', {}, pick
        ? `사면 ${CHARACTERS[pick].name}에게 바로 ${isPart(def.kind) ? '입혀요' : '줘요'}. 다른 캐릭터는 따로 사야 해요.`
        : '가진 캐릭터 모두에게 이미 있어요.'));
    if (!pick) box.querySelector('.ss-char.on')?.classList.remove('on');
  };
  draw();
  shopModal(`'${def.name}' 사기`, [
    el('div', { class: 'buy-item' }, decoIcon(id, 48), el('div', {}, el('b', {}, def.name), el('small', { class: 'muted' }, `${KIND_NAMES[def.kind]} · 이번 주 상점`))),
    box,
    ...(!owned && p.sparks < cost ? [el('p', { class: 'muted' }, '반짝 조각이 모자라요.')] : []),
    haveLine(p),
  ], buy);
}
