/**
 * 도감 화면(캐릭터 탭의 '도감'): 캐릭터 도감(만난 캐릭터, 못 만난 캐릭터는 그림자)과 인연 도감, 도감 선물 받기.
 * 규칙은 src/shared/dex.ts·bonds.ts. 선물은 서버에 요청만 하고, 서버가 보낸 프로필로 다시 그린다
 */
import { sfx } from '../audio/sound.ts';
import { BOND_IDS, BONDS, bondFxText, bondsOf, type BondId } from '../shared/bonds.ts';
import { CHAR_IDS, CHARACTERS, ELEMENT_NAMES, type CharId } from '../shared/data.ts';
import { DEX_BOND_COINS, DEX_CHAR_COINS, bondComplete, dexBond, dexChar, dexRewards, type DexKey } from '../shared/dex.ts';
import { RARITY_NAMES, type Profile } from '../shared/progression.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { el } from './dom.ts';
import { toast } from './modal.ts';
import { portrait } from './pics.ts';
import { toRight } from './panes.ts';
import { ELEMENT_COLOR, hex } from './texts.ts';

export interface DexHost {
  readonly profile: Profile | null;
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
  /** 로비를 다시 그린다 */
  render(): void;
  /** 캐릭터 화면(능력치·레벨업)에서 이 캐릭터 보기 */
  openChar(id: CharId): void;
}

/** 이 캐릭터가 들어 있는 인연 */
export const bondsWith = (id: CharId): BondId[] => BOND_IDS.filter((b) => BONDS[b].members.includes(id));

/** 인연 한 칸: 이름 + 효과. on: 지금 팀에서 켜져 있음 */
export function bondChip(b: BondId, on = true, who = ''): HTMLElement {
  return el('span', { class: `bond-chip${on ? ' on' : ''}` },
    el('b', {}, BONDS[b].name), who ? el('small', { class: 'bc-who' }, who) : '', el('small', {}, bondFxText(BONDS[b].fx)));
}

/** 팀에서 켜진 인연 줄(없으면 안내 글) */
export function teamBonds(team: readonly CharId[]): HTMLElement {
  const on = bondsOf(team);
  return el('div', { class: 'bond-line' }, el('small', { class: 'bl-head' }, '인연'),
    ...(on.length ? on.map((b) => bondChip(b)) : [el('small', { class: 'muted' }, '같은 팀이면 힘이 나는 짝이 없어요 · 도감에서 찾아보세요')]));
}

const names = (ids: readonly CharId[]) => ids.map((c) => CHARACTERS[c].name).join('·');
/** 끝 글자에 받침이 있으면 '과', 없으면 '와'(배찌와) */
const wa = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return `${word}${code >= 0 && code < 11172 && code % 28 ? '과' : '와'}`;
};

/** 캐릭터의 인연 목록: 누구와 한 팀이면 무엇이 붙는지(지금 팀에서 켜진 것은 밝게) */
export function charBondList(id: CharId, team: readonly CharId[]): HTMLElement {
  const on = new Set(bondsOf(team));
  const list = el('div', { class: 'bond-list' });
  for (const b of bondsWith(id)) list.append(bondChip(b, on.has(b), `${wa(names(BONDS[b].members.filter((c) => c !== id)))} 함께`));
  return list;
}

export class DexBook {
  private readonly host: DexHost;
  private page: 'chars' | 'bonds' = 'chars';
  private sel: CharId = 'dao';

  constructor(host: DexHost) { this.host = host; }

  /** 받을 수 있는 도감 선물 수(탭의 빨간 숫자) */
  pending(): number {
    const p = this.host.profile;
    return p ? dexRewards(p).length : 0;
  }

  open(page?: 'chars' | 'bonds', id?: CharId): void {
    if (page) this.page = page;
    if (id) this.sel = id;
  }

  private claim(key: DexKey | 'all'): void {
    if (!this.host.online) { toast('서버에 연결된 뒤에 받을 수 있어요'); return; }
    sfx('click');
    this.host.send({ t: 'dexClaim', key });
  }

  view(): HTMLElement {
    const p = this.host.profile;
    const box = el('div', { class: 'dex' });
    const met = CHAR_IDS.filter((c) => p?.chars[c]).length;
    const done = BOND_IDS.filter((b) => p && bondComplete(p, b)).length;
    const ready = p ? dexRewards(p) : [];
    const bar = (n: number, all: number) => el('i', { class: 'dex-bar' }, el('i', { style: `width:${Math.round((n / all) * 100)}%` }));
    const sum = el('section', { class: 'card dex-sum' },
      el('div', { class: 'card-head' }, el('h3', {}, '도감'), el('small', { class: 'muted' }, '처음 만나면 선물을 받아요')),
      el('div', { class: 'dex-prog' }, el('span', {}, `만난 캐릭터 ${met}/${CHAR_IDS.length}`), bar(met, CHAR_IDS.length)),
      el('div', { class: 'dex-prog' }, el('span', {}, `모은 인연 ${done}/${BOND_IDS.length}`), bar(done, BOND_IDS.length)));
    if (ready.length) {
      const all = el('button', { type: 'button', class: 'btn primary dex-all' }, '도감 선물 모두 받기',
        el('small', {}, `${ready.length}개 · ${ready.reduce((s, r) => s + r.coins, 0)}코인`));
      all.addEventListener('click', () => this.claim('all'));
      sum.append(all);
    }
    const nChar = ready.filter((r) => r.key.startsWith('c:')).length;
    const nBond = ready.length - nChar;
    const seg = el('div', { class: 'seg dex-seg' });
    for (const [v, label, n] of [['chars', `캐릭터 ${met}/${CHAR_IDS.length}`, nChar], ['bonds', `인연 ${done}/${BOND_IDS.length}`, nBond]] as const) {
      const badge = el('i', { class: 'tab-badge' }, String(n));
      badge.hidden = n === 0;
      const b = el('button', { type: 'button', class: `btn${this.page === v ? ' on' : ''}` }, label, badge);
      b.addEventListener('click', () => { if (this.page !== v) { sfx('click'); this.page = v; this.host.render(); } });
      seg.append(b);
    }
    box.append(sum, seg);
    // 넓은 화면이면 인연 카드는 번갈아 오른쪽 칸에, 캐릭터는 목록 왼쪽 · 자세히 오른쪽
    if (this.page === 'bonds') BOND_IDS.forEach((b, i) => box.append(i % 2 ? toRight(this.bondCard(b)) : this.bondCard(b)));
    else box.append(this.charGrid(), toRight(this.charCard(this.sel)));
    return box;
  }

  private charGrid(): HTMLElement {
    const p = this.host.profile;
    const got = new Set(p?.dex ?? []);
    const grid = el('div', { class: 'char-grid dex-grid' });
    for (const id of CHAR_IDS) {
      const own = !!p?.chars[id];
      const gift = own && !got.has(dexChar(id));
      const b = el('button', { type: 'button', class: `char-cell${own ? '' : ' unmet'}${this.sel === id ? ' sel' : ''}` },
        portrait(id, 44, own ? '' : 'dex-dark'), el('span', {}, CHARACTERS[id].name),
        el('small', { class: `r-${CHARACTERS[id].rarity}` }, RARITY_NAMES[CHARACTERS[id].rarity]),
        gift ? el('i', { class: 'dex-gift' }, '선물') : '');
      b.addEventListener('click', () => { this.sel = id; this.host.render(); });
      grid.append(b);
    }
    return el('section', { class: 'card' }, grid);
  }

  private charCard(id: CharId): HTMLElement {
    const p = this.host.profile;
    const def = CHARACTERS[id];
    const own = !!p?.chars[id];
    const coins = DEX_CHAR_COINS[def.rarity];
    const card = el('section', { class: 'card dex-char' },
      el('div', { class: 'row' }, portrait(id, 64, own ? '' : 'dex-dark'),
        el('div', { class: 'cd-title' }, el('b', {}, def.name), el('span', { class: `rarity r-${def.rarity}` }, RARITY_NAMES[def.rarity]),
          el('small', { class: 'dex-el', style: `color:${hex(ELEMENT_COLOR[def.el])}` }, `${ELEMENT_NAMES[def.el]} 속성`))),
      own ? el('p', { class: 'muted' }, def.bio) : el('p', { class: 'notice' }, '아직 만나지 못했어요. 뽑기에서 만날 수 있어요'),
      el('p', {}, el('b', {}, `기술 · ${def.skill.name}`), ` ${def.skill.desc}`));
    // 처음 만난 선물
    if (own && p && !p.dex.includes(dexChar(id))) {
      const b = el('button', { type: 'button', class: 'btn primary' }, '처음 만난 선물 받기', el('small', {}, `${coins}코인`));
      b.addEventListener('click', () => this.claim(dexChar(id)));
      card.append(b);
    } else card.append(el('p', { class: 'dex-state' }, own ? `처음 만난 선물(${coins}코인)을 받았어요` : `처음 만나면 ${coins}코인 선물`));
    card.append(el('h4', {}, '인연'), charBondList(id, p?.team ?? []));
    if (own) {
      const go = el('button', { type: 'button', class: 'btn small' }, '능력치·레벨업 보기');
      go.addEventListener('click', () => this.host.openChar(id));
      card.append(go);
    }
    return card;
  }

  private bondCard(b: BondId): HTMLElement {
    const p = this.host.profile;
    const def = BONDS[b];
    const have = def.members.filter((c) => p?.chars[c]).length;
    const complete = have === def.members.length;
    const inTeam = !!p && bondsOf(p.team).includes(b);
    const faces = el('div', { class: 'bond-faces' });
    for (const c of def.members) {
      faces.append(el('div', { class: 'bf' }, portrait(c, 40, p?.chars[c] ? '' : 'dex-dark'), el('small', {}, CHARACTERS[c].name)));
    }
    const state = inTeam ? el('span', { class: 'pill on' }, '내 팀에서 켜짐')
      : complete ? el('span', { class: 'pill' }, '모두 모았어요') : el('span', { class: 'pill dim' }, `${have}/${def.members.length}명 모음`);
    const card = el('section', { class: `card bond-card${inTeam ? ' active' : ''}` },
      el('div', { class: 'card-head' }, el('h3', {}, def.name), state),
      faces,
      el('p', { class: 'bond-fx' }, el('b', {}, '같은 팀이면 · '), bondFxText(def.fx)),
      el('p', { class: 'muted' }, def.story));
    if (complete && p && !p.dex.includes(dexBond(b))) {
      const go = el('button', { type: 'button', class: 'btn primary' }, '인연 선물 받기', el('small', {}, `${DEX_BOND_COINS}코인`));
      go.addEventListener('click', () => this.claim(dexBond(b)));
      card.append(go);
    } else card.append(el('p', { class: 'dex-state' }, complete ? `인연 선물(${DEX_BOND_COINS}코인)을 받았어요` : `모두 모으면 ${DEX_BOND_COINS}코인 선물`));
    return card;
  }
}
