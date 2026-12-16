/**
 * 카드 덱 꾸미기: 덱 DECK_SLOTS 칸을 저장해 두고 하나를 골라 판에 가져간다.
 * 덱 규칙(장수·카드별 최대)은 data.ts 의 deckError, 판에서 뽑는 법은 rules.ts(섞어서 위에서부터, 다 뽑으면 다시 섞음)
 */
import { DEFAULT_DECK, ITEM_IDS, deckError, deckList, type DeckCards, type ItemId } from './data.ts';
import type { Profile, ProfileResult } from './progression.ts';

/** 저장해 둘 수 있는 덱 수 */
export const DECK_SLOTS = 3;
/** 덱 이름 길이 */
export const DECK_NAME_MAX = 8;

export interface SavedDeck { name: string; cards: DeckCards }

export const defaultDeckName = (slot: number) => `덱 ${slot + 1}`;

export function defaultDecks(): SavedDeck[] {
  return Array.from({ length: DECK_SLOTS }, (_, i) => ({ name: defaultDeckName(i), cards: { ...DEFAULT_DECK } }));
}

/** 판에 가져갈 덱(고른 칸). 칸이 망가졌으면 기본 덱 */
export function deckOf(p: Pick<Profile, 'decks' | 'deckSlot'>): ItemId[] {
  const d = p.decks?.[p.deckSlot];
  return d && !deckError(d.cards) ? deckList(d.cards) : deckList(DEFAULT_DECK);
}

/** 0이 아닌 장수만, 카드 순서대로 */
function clean(cards: DeckCards): DeckCards {
  const out: DeckCards = {};
  for (const id of ITEM_IDS) if (cards[id]) out[id] = cards[id];
  return out;
}

const validSlot = (slot: unknown): slot is number => typeof slot === 'number' && Number.isInteger(slot) && slot >= 0 && slot < DECK_SLOTS;

/** 덱 저장(이름은 비우면 '덱 N') */
export function setDeck(p: Profile, slot: unknown, cards: unknown, name?: unknown): ProfileResult {
  if (!validSlot(slot)) return { ok: false, error: '없는 덱 칸입니다' };
  const err = deckError(cards);
  if (err) return { ok: false, error: err };
  const nm = typeof name === 'string' ? name.trim().slice(0, DECK_NAME_MAX) : p.decks[slot].name;
  const decks = p.decks.map((d, i) => (i === slot ? { name: nm || defaultDeckName(slot), cards: clean(cards as DeckCards) } : d));
  return { ok: true, profile: { ...p, decks }, note: `'${decks[slot].name}'을(를) 저장했어요` };
}

/** 판에 가져갈 덱 고르기 */
export function useDeck(p: Profile, slot: unknown): ProfileResult {
  if (!validSlot(slot)) return { ok: false, error: '없는 덱 칸입니다' };
  if (deckError(p.decks[slot].cards)) return { ok: false, error: '규칙에 맞지 않는 덱입니다' };
  return { ok: true, profile: { ...p, deckSlot: slot }, note: `이제 '${p.decks[slot].name}'으로 대전해요` };
}

/** 저장된 값 바로잡기(repairProfile 에서): 칸 수를 맞추고, 망가진 덱은 기본 덱으로 */
export function repairDecks(p: Partial<Profile>): Pick<Profile, 'decks' | 'deckSlot'> {
  const saved = Array.isArray(p.decks) ? p.decks : [];
  const decks = defaultDecks().map((def, i) => {
    const d = saved[i];
    if (!d || typeof d !== 'object') return def;
    const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, DECK_NAME_MAX) : def.name;
    return { name, cards: d.cards && !deckError(d.cards) ? clean(d.cards) : def.cards };
  });
  return { decks, deckSlot: validSlot(p.deckSlot) ? p.deckSlot : 0 };
}
