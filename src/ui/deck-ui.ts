/**
 * 카드 덱 꾸미기 화면(캐릭터 탭의 '카드 덱'): 덱 칸 고르기, 카드별 장수 조절, 저장·되돌리기·기본 덱, 판에 가져갈 덱 고르기.
 * 규칙은 data.ts(deckError)·deck.ts. 저장은 서버에 요청만 하고, 서버가 보낸 프로필로 다시 그린다
 */
import { sfx } from '../audio/sound.ts';
import { DECK_SIZE, DEFAULT_DECK, ITEMS, ITEM_IDS, deckCount, deckError, type DeckCards, type ItemId } from '../shared/data.ts';
import { DECK_NAME_MAX, DECK_SLOTS } from '../shared/deck.ts';
import type { Profile } from '../shared/progression.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { cardIcon } from './pics.ts';
import { toRight } from './panes.ts';

export interface DeckHost {
  readonly profile: Profile | null;
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
  /** 로비를 다시 그린다 */
  render(): void;
}

export const USE_NAMES: Record<'turn' | 'battle' | 'auto', string> = { turn: '내 차례', battle: '전투(무작위)', auto: '저절로' };

/** '내 차례 7 · 전투 6 · 저절로 2' */
export function deckMix(cards: DeckCards): string {
  const n = { turn: 0, battle: 0, auto: 0 };
  for (const id of ITEM_IDS) n[ITEMS[id].use] += cards[id] ?? 0;
  return (['turn', 'battle', 'auto'] as const).map((u) => `${USE_NAMES[u]} ${n[u]}`).join(' · ');
}

const same = (a: DeckCards, b: DeckCards) => ITEM_IDS.every((id) => (a[id] ?? 0) === (b[id] ?? 0));

interface Draft { slot: number; name: string; cards: DeckCards }

export class DeckEditor {
  private readonly host: DeckHost;
  /** 보고 있는 덱 칸(null 이면 판에 가져갈 칸) */
  private slot: number | null = null;
  /** 고치는 중인 덱(저장하기 전) */
  private draft: Draft | null = null;

  constructor(host: DeckHost) { this.host = host; }

  /** 다른 화면에서 '덱 고치기'로 들어올 때: 판에 가져갈 칸부터 */
  openActive(): void { if (!this.dirty()) this.slot = null; }

  private current(p: Profile): { slot: number; d: Draft } {
    const slot = this.slot ?? p.deckSlot;
    const saved = p.decks[slot];
    const d = this.draft?.slot === slot ? this.draft : { slot, name: saved.name, cards: { ...saved.cards } };
    return { slot, d };
  }

  private dirty(): boolean {
    const p = this.host.profile;
    if (!p || !this.draft) return false;
    const saved = p.decks[this.draft.slot];
    return this.draft.name.trim() !== saved.name || !same(this.draft.cards, saved.cards);
  }

  private change(d: Draft): void {
    this.draft = d;
    this.host.render();
  }

  private pickSlot(slot: number): void {
    const go = () => { this.slot = slot; this.draft = null; this.host.render(); };
    if (!this.dirty()) { go(); return; }
    showModal('저장하지 않았어요', '고친 덱을 저장하지 않고 다른 칸으로 갈까요?', [
      { label: '계속 고치기', back: true },
      { label: '버리고 가기', danger: true, onClick: go },
    ]);
  }

  view(): HTMLElement {
    const p = this.host.profile;
    const box = el('div', { class: 'deck-view' });
    if (!p) { box.append(el('section', { class: 'card' }, el('p', { class: 'notice' }, '서버에 연결되면 덱을 꾸밀 수 있어요'))); return box; }
    const { slot, d } = this.current(p);
    const dirty = this.dirty();
    const count = deckCount(d.cards);
    const online = this.host.online;

    // 덱 칸
    const slots = el('div', { class: 'deck-slots' });
    for (let i = 0; i < DECK_SLOTS; i++) {
      const sd = p.decks[i];
      const b = el('button', { type: 'button', class: `deck-slot${i === slot ? ' sel' : ''}${i === p.deckSlot ? ' active' : ''}` },
        el('b', {}, i === slot ? d.name.trim() || sd.name : sd.name),
        el('small', {}, i === p.deckSlot ? '대전에 사용 중' : '보관'));
      b.addEventListener('click', () => { if (i !== slot) { sfx('click'); this.pickSlot(i); } });
      slots.append(b);
    }
    box.append(el('section', { class: 'card' },
      el('h3', {}, '카드 덱'),
      el('p', { class: 'muted' }, `판에서는 고른 덱 ${DECK_SIZE}장을 섞어 위에서부터 뽑고, 다 뽑으면 다시 섞어요. 같은 카드는 3장, 부엉이·악마·슈퍼스타는 2장까지 넣을 수 있어요.`),
      slots));

    // 이름과 장수
    const name = el('input', { class: 'deck-name', maxlength: String(DECK_NAME_MAX), value: d.name, placeholder: `덱 ${slot + 1}`, 'aria-label': '덱 이름' }) as HTMLInputElement;
    const save = el('button', { type: 'button', class: 'btn primary' }, '저장') as HTMLButtonElement;
    const revert = el('button', { type: 'button', class: 'btn' }, '되돌리기') as HTMLButtonElement;
    const sync = () => {
      const dd = this.dirty();
      save.disabled = !dd || deckCount(this.current(p).d.cards) !== DECK_SIZE || !online;
      revert.disabled = !dd;
    };
    name.addEventListener('input', () => { this.draft = { ...this.current(p).d, name: name.value }; sync(); });
    const head = el('div', { class: 'deck-head' }, name,
      el('div', { class: `deck-count${count === DECK_SIZE ? ' ok' : ' bad'}` }, el('b', {}, String(count)), `/${DECK_SIZE}장`));

    // 카드
    const list = el('div', { class: 'deck-cards' });
    const now = () => this.current(p).d; // 이름 칸은 다시 그리지 않고 고치므로 누를 때의 값을 쓴다
    for (const id of ITEM_IDS) list.append(this.cardRow(id, d, count, now));

    // 버튼
    const reset = el('button', { type: 'button', class: 'btn' }, '기본 덱') as HTMLButtonElement;
    reset.disabled = same(d.cards, DEFAULT_DECK);
    reset.addEventListener('click', () => this.change({ ...now(), cards: { ...DEFAULT_DECK } }));
    revert.addEventListener('click', () => { this.draft = null; this.host.render(); });
    save.addEventListener('click', () => {
      const cur = now();
      const err = deckError(cur.cards);
      if (err) { toast(err); return; }
      sfx('star');
      this.host.send({ t: 'setDeck', slot, cards: cur.cards, name: cur.name.trim() });
    });
    sync();
    const edit = el('section', { class: 'card deck-edit' }, head,
      el('p', { class: 'muted deck-mix' }, deckMix(d.cards)),
      count === DECK_SIZE ? '' : el('p', { class: 'notice' }, count < DECK_SIZE ? `${DECK_SIZE - count}장을 더 넣어 주세요` : `${count - DECK_SIZE}장을 빼 주세요`),
      list,
      el('div', { class: 'row deck-btns' }, reset, revert, save));
    if (!online) edit.append(el('p', { class: 'notice' }, '서버에 연결된 뒤에 저장할 수 있습니다'));
    box.append(toRight(edit));

    // 판에 가져갈 덱
    if (slot !== p.deckSlot) {
      const use = el('button', { type: 'button', class: 'btn primary big' }, '이 덱으로 대전하기', el('small', {}, dirty ? '먼저 저장해 주세요' : `지금은 '${p.decks[p.deckSlot].name}'으로 대전해요`)) as HTMLButtonElement;
      use.disabled = dirty || !online || !!deckError(p.decks[slot].cards);
      use.addEventListener('click', () => { sfx('click'); this.host.send({ t: 'useDeck', slot }); });
      box.append(use);
    }
    return box;
  }

  private cardRow(id: ItemId, d: Draft, count: number, now: () => Draft): HTMLElement {
    const def = ITEMS[id];
    const n = d.cards[id] ?? 0;
    const set = (k: number) => { sfx('card'); const cur = now(); this.change({ ...cur, cards: { ...cur.cards, [id]: k } }); };
    const minus = el('button', { type: 'button', class: 'btn small dc-btn', 'aria-label': `${def.name} 빼기` }, '−') as HTMLButtonElement;
    const plus = el('button', { type: 'button', class: 'btn small dc-btn', 'aria-label': `${def.name} 넣기` }, '+') as HTMLButtonElement;
    minus.disabled = n <= 0;
    plus.disabled = n >= def.max || count >= DECK_SIZE;
    minus.addEventListener('click', () => set(n - 1));
    plus.addEventListener('click', () => set(n + 1));
    return el('div', { class: `deck-card u-${def.use}${n ? '' : ' none'}` },
      cardIcon(id, 34),
      el('div', { class: 'dc-info' },
        el('div', { class: 'dc-name' }, el('b', {}, def.name), el('span', { class: 'dc-use' }, USE_NAMES[def.use])),
        el('small', {}, def.desc)),
      el('div', { class: 'dc-step' }, minus, el('div', { class: 'dc-n' }, el('b', {}, String(n)), el('small', {}, `/${def.max}`)), plus),
    );
  }
}
