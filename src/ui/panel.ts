/**
 * 아래쪽 패널: 강화 / 캐릭터 / 장비 / 환생 / 정보 탭.
 * 모든 조작은 GameController 를 거치고, 화면 갱신은 refresh() 한 곳에서 한다.
 */
import type { GameController } from '../game/controller';
import { canRebirth, canStarUp, quoteItem, quoteLevel, summonRates, type BuyMode, type Quote } from '../core/economy';
import {
  REBIRTH_MIN_STAGE, damageItemMul, fuseSeconds, goldItemMul, partyStats, rebirthMultiplier, rebirthStarsFor, speedItemMul,
} from '../core/balance';
import { formatDuration, formatNumber } from '../core/format';
import {
  CHARACTERS, CHARACTER_BY_ID, MAX_STAR, PARTY_SIZE, RARITY_RATE, SHARDS_FOR_NEXT_STAR, SUMMON_COST_1, SUMMON_COST_10,
  type CharacterDef, type Rarity,
} from '../data/characters';
import { ITEMS, ITEM_BY_ID, type ItemId } from '../data/items';
import { GEAR_SLOTS, gearSalvageGold, type Gear } from '../data/gear';
import { stageLabel } from '../data/enemies';
import { THEME } from '../data/theme';
import { CONTENT_ID_LABEL, COPYRIGHT_TEXT, GAME_TITLE, GAME_VERSION, SOURCE_NOTICE_KO } from '../config';
import { el, setText } from './dom';
import { showModal } from './modal';

type Tab = 'items' | 'chars' | 'gear' | 'rebirth' | 'info';
const TAB_LABEL: Record<Tab, string> = { items: '강화', chars: '캐릭터', gear: '장비', rebirth: '환생', info: '정보' };

interface Row { update: () => void }

// ── 그림(붐힐 에셋이 있을 때만) ─────────────────
let artReady = false;
const ART = 'boomhill/kit/';
function paint(node: HTMLElement): void {
  if (artReady && node.dataset.img) node.style.backgroundImage = `url(${ART}${node.dataset.img})`;
}
const portraitEl = (id: string, cls = '') => { const n = el('div', { class: `pic portrait ${cls}`, 'data-img': `portraits/${id}.png` }); paint(n); return n; };
const iconEl = (name: string, cls = '') => { const n = el('div', { class: `pic icon ${cls}`, 'data-img': `icons/${name}.png` }); paint(n); return n; };
const gearIcon = (g: Gear) => iconEl(`${g.slot}_${g.grade}`, `grade-${g.grade}`);

/** 에셋 확인이 끝나면 호출: 이미 그려진 아이콘에도 그림을 입힌다 */
export function enableArt(root: HTMLElement): void {
  artReady = true;
  root.querySelectorAll<HTMLElement>('[data-img]').forEach(paint);
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const stars = (n: number) => '★'.repeat(n);
const rarityClass = (r: Rarity) => `rarity-${r}`;
const gearName = (g: Gear) => `${THEME.gearGrades[g.grade]} ${THEME.gearSlots[g.slot]}`;
const gearStatText = (g: Gear) => `${THEME.gearStat[g.slot]} +${pct(g.value)}`;

export function mountPanel(root: HTMLElement, ctrl: GameController): () => void {
  let tab: Tab = 'items';
  const rows: Row[] = [];
  const tabs = {} as Record<Tab, HTMLButtonElement>;
  const lists = {} as Record<Tab, HTMLElement>;
  for (const t of Object.keys(TAB_LABEL) as Tab[]) {
    tabs[t] = el('button', { class: 'tab', type: 'button' }, TAB_LABEL[t]);
    tabs[t].addEventListener('click', () => { tab = t; refresh(); lists[t].scrollTop = 0; });
    lists[t] = el('div', { class: `list list-${t}` });
  }
  const modes: [BuyMode, string][] = [[1, 'x1'], [10, 'x10'], ['max', 'MAX']];
  const modeBtns = modes.map(([m, label]) => {
    const btn = el('button', { class: 'mode', type: 'button' }, label);
    btn.addEventListener('click', () => { ctrl.buyMode = m; refresh(); });
    return { m, btn };
  });
  const summary = el('div', { class: 'summary' });
  const sub = el('div', { class: 'subhead' }, summary, el('div', { class: 'modes' }, ...modeBtns.map((x) => x.btn)));

  root.append(el('div', { class: 'tabs' }, ...Object.values(tabs)), sub, ...Object.values(lists));

  for (const item of ITEMS) rows.push(itemRow(lists.items, ctrl, item.id));
  rows.push(charsSection(lists.chars, ctrl));
  rows.push(gearSection(lists.gear, ctrl));
  rows.push(rebirthSection(lists.rebirth, ctrl));
  rows.push(infoSection(lists.info, ctrl));

  function refresh(): void {
    for (const t of Object.keys(tabs) as Tab[]) {
      tabs[t].classList.toggle('active', t === tab);
      lists[t].hidden = t !== tab;
    }
    sub.hidden = tab !== 'items' && tab !== 'chars';
    for (const { m, btn } of modeBtns) btn.classList.toggle('active', m === ctrl.buyMode);
    const ps = partyStats(ctrl.state);
    const atk = ps.fighters.reduce((a, f) => a + f.atk, 0);
    setText(summary, `파티 피해 ${formatNumber(atk)} · 골드 x${ps.goldMul.toFixed(2)}`);
    for (const r of rows) r.update();
  }
  refresh();
  return refresh;
}

function buyButton(onClick: () => void) {
  const btn = el('button', { class: 'buy', type: 'button' });
  const top = el('span', { class: 'buy-top' });
  const cost = el('span', { class: 'buy-cost' });
  btn.append(top, cost);
  btn.addEventListener('click', onClick);
  return {
    btn,
    render(q: Quote, mode: BuyMode, gold: number, label?: string) {
      if (q.maxed) {
        setText(top, 'MAX'); setText(cost, '');
        btn.disabled = true;
        return;
      }
      setText(top, label ?? `+${q.levels > 0 ? q.levels : mode === 'max' ? 1 : mode}`);
      setText(cost, formatNumber(q.levels > 0 ? q.cost : q.nextCost));
      btn.disabled = q.levels <= 0 || q.cost > gold;
    },
  };
}

// ── 강화 ───────────────────────────────────────
function itemEffect(id: ItemId, lv: number): string {
  switch (id) {
    case 'damage': return `피해 x${damageItemMul(lv).toFixed(2)}`;
    case 'balloon': return `물풍선 +${lv}`;
    case 'power': return `물줄기 +${lv}칸`;
    case 'fuse': return `심지 ${fuseSeconds(lv, 0).toFixed(2)}초`;
    case 'speed': return `이동 x${speedItemMul(lv).toFixed(2)}`;
    case 'gold': return `골드 x${goldItemMul(lv).toFixed(2)}`;
  }
}

function itemRow(list: HTMLElement, ctrl: GameController, id: ItemId): Row {
  const t = THEME.items[id];
  const lv = el('span', { class: 'lv' });
  const stat = el('div', { class: 'stat' });
  const buy = buyButton(() => ctrl.buyItem(id));
  const max = ITEM_BY_ID[id].maxLevel;
  list.append(el('div', { class: 'row' },
    iconEl(`item_${id}`),
    el('div', { class: 'meta' }, el('div', { class: 'name' }, t.name, ' ', lv), el('div', { class: 'desc' }, t.desc), stat),
    buy.btn));
  return {
    update() {
      const s = ctrl.state;
      const level = s.items[id];
      setText(lv, Number.isFinite(max) ? `Lv.${level}/${max}` : `Lv.${level}`);
      setText(stat, itemEffect(id, level));
      buy.render(quoteItem(s, id, ctrl.buyMode), ctrl.buyMode, s.gold);
    },
  };
}

// ── 캐릭터 ─────────────────────────────────────
function charsSection(list: HTMLElement, ctrl: GameController): Row {
  // 뽑기
  const gemsText = el('span', { class: 'gem-count' });
  const pull1 = el('button', { class: 'summon', type: 'button' }, '1회', el('small', {}, `보석 ${SUMMON_COST_1}`));
  const pull10 = el('button', { class: 'summon', type: 'button' }, '10회', el('small', {}, `보석 ${SUMMON_COST_10}`));
  const doSummon = (n: 1 | 10) => {
    const res = ctrl.summon(n);
    if (!res) return;
    const body = el('div', { class: 'summon-result' });
    for (const r of res) {
      const def = CHARACTER_BY_ID[r.id];
      body.append(el('div', { class: `pull ${rarityClass(def.rarity)}` },
        portraitEl(r.id), el('span', {}, THEME.characters[r.id].name), el('small', {}, r.isNew ? 'NEW!' : '조각 +1')));
    }
    showModal(n === 1 ? '뽑기 결과' : '10회 뽑기 결과', body, [{ label: '확인', primary: true, onClick: () => {} }]);
  };
  pull1.addEventListener('click', () => doSummon(1));
  pull10.addEventListener('click', () => doSummon(10));
  const rateLink = el('button', { class: 'link', type: 'button' }, '캐릭터별 확률 보기');
  rateLink.addEventListener('click', () => showRates());
  const rarities: Rarity[] = ['common', 'rare', 'legend'];
  list.append(el('div', { class: 'card summon-card' },
    el('div', { class: 'card-title' }, '캐릭터 뽑기 ', gemsText),
    el('div', { class: 'summon-btns' }, pull1, pull10),
    el('div', { class: 'rates' },
      '확률 ', rarities.map((r) => `${THEME.rarity[r]} ${pct(RARITY_RATE[r])}`).join(' · '), ' ', rateLink),
    el('div', { class: 'hint' }, '보석은 스테이지 첫 클리어와 상자에서 얻습니다. 같은 캐릭터가 또 나오면 조각이 되어 별을 올립니다.'),
  ));

  // 파티
  const partyBox = el('div', { class: 'party-slots' });
  const partyTitle = el('div', { class: 'card-title' });
  list.append(el('div', { class: 'card' }, partyTitle, partyBox, el('div', { class: 'hint' }, '캐릭터 목록에서 파티에 넣거나 뺄 수 있습니다.')));

  const rows = CHARACTERS.map((def) => charRow(list, ctrl, def));
  return {
    update() {
      const s = ctrl.state;
      setText(gemsText, `(보유 보석 ${formatNumber(s.gems)})`);
      pull1.disabled = s.gems < SUMMON_COST_1;
      pull10.disabled = s.gems < SUMMON_COST_10;
      setText(partyTitle, `파티 ${s.party.length}/${PARTY_SIZE}`);
      const key = s.party.join();
      if (partyBox.dataset.key !== key) {
        partyBox.dataset.key = key;
        partyBox.replaceChildren(...Array.from({ length: PARTY_SIZE }, (_, i) => {
          const id = s.party[i];
          return id ? el('div', { class: 'slot' }, portraitEl(id), el('span', {}, THEME.characters[id].name)) : el('div', { class: 'slot empty' }, el('div', { class: 'pic' }), el('span', {}, '빈 자리'));
        }));
      }
      for (const r of rows) r.update();
    },
  };
}

function showRates(): void {
  const table = el('div', { class: 'rate-table' });
  for (const r of summonRates()) {
    table.append(el('div', { class: `kv ${rarityClass(r.rarity)}` },
      el('span', {}, `[${THEME.rarity[r.rarity]}] ${THEME.characters[r.id].name}`), el('span', {}, `${(r.rate * 100).toFixed(2)}%`)));
  }
  table.append(el('div', { class: 'hint' }, '1회와 10회의 확률은 같습니다. 보석은 게임 안에서만 얻을 수 있습니다.'));
  showModal('캐릭터 뽑기 확률', table, [{ label: '닫기', primary: true, onClick: () => {} }]);
}

function charRow(list: HTMLElement, ctrl: GameController, def: CharacterDef): Row {
  const t = THEME.characters[def.id];
  const pic = portraitEl(def.id);
  const lv = el('span', { class: 'lv' });
  const starEl = el('span', { class: 'stars' });
  const stat = el('div', { class: 'stat' });
  const buy = buyButton(() => ctrl.buyLevel(def.id));
  const partyBtn = el('button', { class: 'chip', type: 'button' });
  partyBtn.addEventListener('click', () => ctrl.toggleParty(def.id));
  const starBtn = el('button', { class: 'chip star', type: 'button' });
  starBtn.addEventListener('click', () => ctrl.starUp(def.id));
  const row = el('div', { class: `row char ${rarityClass(def.rarity)}` },
    pic,
    el('div', { class: 'meta' },
      el('div', { class: 'name' }, el('span', { class: 'tag' }, THEME.rarity[def.rarity]), ' ', t.name, ' ', lv, ' ', starEl),
      el('div', { class: 'desc' }, t.trait),
      stat,
      el('div', { class: 'chips' }, partyBtn, starBtn)),
    buy.btn);
  list.append(row);
  return {
    update() {
      const s = ctrl.state;
      const cs = s.roster[def.id];
      row.classList.toggle('locked', !cs.owned);
      const inParty = s.party.includes(def.id);
      row.classList.toggle('in-party', inParty);
      setText(lv, cs.owned ? `Lv.${cs.level}` : '미보유');
      setText(starEl, cs.owned ? stars(cs.star) : '');
      if (cs.owned) {
        const f = partyStats({ ...s, party: [def.id] }).fighters[0];
        setText(stat, `피해 ${formatNumber(f.atk)} · 체력 ${formatNumber(f.maxHp)} · 물풍선 ${f.balloons} · 물줄기 ${f.power}`);
      } else setText(stat, t.desc);
      partyBtn.hidden = !cs.owned;
      setText(partyBtn, inParty ? '파티에서 빼기' : '파티에 넣기');
      partyBtn.disabled = inParty ? s.party.length <= 1 : s.party.length >= PARTY_SIZE;
      starBtn.hidden = !cs.owned || cs.star >= MAX_STAR;
      setText(starBtn, `별 올리기 ${cs.shards}/${SHARDS_FOR_NEXT_STAR[Math.min(cs.star, MAX_STAR - 1)]}`);
      starBtn.disabled = !canStarUp(s, def.id);
      buy.btn.hidden = !cs.owned;
      if (cs.owned) buy.render(quoteLevel(s, def.id, ctrl.buyMode), ctrl.buyMode, s.gold);
    },
  };
}

// ── 장비 ───────────────────────────────────────
function gearSection(list: HTMLElement, ctrl: GameController): Row {
  const slots = el('div', { class: 'gear-slots' });
  const bagTitle = el('div', { class: 'card-title' });
  const bag = el('div', { class: 'bag' });
  const salvageWeak = el('button', { class: 'chip', type: 'button' }, '장착보다 약한 장비 모두 분해');
  salvageWeak.addEventListener('click', () => {
    const s = ctrl.state;
    const weak = s.gear.inventory.filter((g) => (s.gear.equipped[g.slot]?.value ?? 0) >= g.value).map((g) => g.id);
    const gold = ctrl.salvageGear(weak);
    if (gold > 0) showModal('분해 완료', `${weak.length}개를 분해해 ${formatNumber(gold)} 골드를 얻었습니다.`, [{ label: '확인', primary: true, onClick: () => {} }]);
  });
  list.append(
    el('div', { class: 'card' }, el('div', { class: 'card-title' }, '장착 중'), slots,
      el('div', { class: 'hint' }, '장비는 스테이지 클리어(보스는 반드시)에서 얻고, 더 좋은 장비는 자동으로 장착됩니다. 모자=피해, 옷=체력, 장신구=골드.')),
    el('div', { class: 'card' }, el('div', { class: 'bag-head' }, bagTitle, salvageWeak), bag),
  );
  let key = '';
  return {
    update() {
      const s = ctrl.state;
      const nextKey = JSON.stringify([s.gear.equipped, s.gear.inventory.map((g) => g.id), artReady, Math.floor(Math.log10(Math.max(1, ctrl.salvageBase())) * 4)]);
      if (nextKey === key) return;
      key = nextKey;
      slots.replaceChildren(...GEAR_SLOTS.map((slot) => {
        const g = s.gear.equipped[slot];
        return g
          ? el('div', { class: `gear-slot grade-${g.grade}` }, gearIcon(g), el('b', {}, gearName(g)), el('small', {}, `${gearStatText(g)} · ${g.tier + 1}장`))
          : el('div', { class: 'gear-slot empty' }, el('div', { class: 'pic icon' }), el('b', {}, THEME.gearSlots[slot]), el('small', {}, '비어 있음'));
      }));
      setText(bagTitle, `가방 ${s.gear.inventory.length}개`);
      salvageWeak.disabled = s.gear.inventory.length === 0;
      const base = ctrl.salvageBase();
      const items = [...s.gear.inventory].sort((a, b) => b.value - a.value);
      bag.replaceChildren(...(items.length === 0 ? [el('div', { class: 'hint' }, '가방이 비어 있습니다.')] : items.map((g) => {
        const cur = s.gear.equipped[g.slot];
        const better = !cur || g.value > cur.value;
        const equip = el('button', { class: 'chip', type: 'button' }, '장착');
        equip.addEventListener('click', () => ctrl.equipGear(g.id));
        const salvage = el('button', { class: 'chip', type: 'button' }, `분해 +${formatNumber(gearSalvageGold(g, base))}`);
        salvage.addEventListener('click', () => ctrl.salvageGear([g.id]));
        return el('div', { class: `row gear grade-${g.grade}` }, gearIcon(g),
          el('div', { class: 'meta' }, el('div', { class: 'name' }, gearName(g), better ? el('span', { class: 'up' }, ' ▲') : ''),
            el('div', { class: 'stat' }, `${gearStatText(g)} · ${g.tier + 1}장에서 획득`)),
          el('div', { class: 'chips col' }, equip, salvage));
      })));
    },
  };
}

// ── 환생 ───────────────────────────────────────
function rebirthSection(list: HTMLElement, ctrl: GameController): Row {
  const now = el('div', { class: 'big' });
  const detail = el('div', { class: 'stat' });
  const gain = el('div', { class: 'big gain' });
  const req = el('div', { class: 'hint' });
  const btn = el('button', { class: 'primary-btn', type: 'button' }, '환생하기');
  btn.addEventListener('click', () => {
    const s = ctrl.state;
    const stars = rebirthStarsFor(s.highestStage);
    showModal('환생할까요?',
      `스테이지 1-1부터 다시 시작하고 환생 별 ${stars}개를 받습니다.\n골드, 아이템 강화, 캐릭터 레벨은 처음으로 돌아갑니다.\n캐릭터(별·조각), 장비, 보석, 환생 별은 그대로 남습니다.`,
      [{ label: '취소', onClick: () => {} }, { label: '환생', primary: true, onClick: () => { ctrl.rebirth(); } }]);
  });
  list.append(el('div', { class: 'card' },
    el('div', { class: 'card-title' }, '환생 별'), now, detail),
  el('div', { class: 'card' },
    el('div', { class: 'card-title' }, '지금 환생하면'), gain, req, btn),
  el('div', { class: 'hint pad' }, '환생 별 1개마다 피해·체력·골드 +10%. 더 멀리 갈수록 별을 많이 받습니다.'));
  return {
    update() {
      const s = ctrl.state;
      setText(now, `★ ${s.rebirthStars}`);
      setText(detail, `피해·체력·골드 x${rebirthMultiplier(s.rebirthStars).toFixed(1)} · 환생 ${s.rebirths}회`);
      const ok = canRebirth(s);
      setText(gain, ok ? `★ +${rebirthStarsFor(s.highestStage)}` : '아직 할 수 없어요');
      gain.classList.toggle('locked', !ok);
      setText(req, `조건: 스테이지 ${stageLabel(REBIRTH_MIN_STAGE)} 도달 (현재 최고 ${stageLabel(s.highestStage)})`);
      btn.disabled = !ok;
    },
  };
}

// ── 정보 ───────────────────────────────────────
function infoSection(list: HTMLElement, ctrl: GameController): Row {
  const stats = el('div', { class: 'stats' });
  const reset = el('button', { class: 'danger', type: 'button' }, '진행 상황 초기화');
  reset.addEventListener('click', () => {
    showModal('정말 초기화할까요?', '모든 진행 상황이 삭제되며 되돌릴 수 없습니다.',
      [{ label: '취소', onClick: () => {} }, { label: '초기화', onClick: () => ctrl.resetProgress() }]);
  });
  list.append(
    el('div', { class: 'card' },
      el('div', { class: 'card-title' }, GAME_TITLE),
      el('div', { class: 'kv' }, el('span', {}, '버전'), el('span', {}, GAME_VERSION)),
      el('div', { class: 'kv' }, el('span', {}, '콘텐츠 고유번호'), el('span', { class: 'mono' }, CONTENT_ID_LABEL)),
      el('div', { class: 'credit' }, SOURCE_NOTICE_KO),
      el('div', { class: 'credit' }, COPYRIGHT_TEXT),
    ),
    el('div', { class: 'card' }, el('div', { class: 'card-title' }, '기록'), stats),
    reset,
  );
  return {
    update() {
      const s = ctrl.state;
      const st = s.stats;
      const kv = (k: string, v: string) => el('div', { class: 'kv' }, el('span', {}, k), el('span', {}, v));
      const next = [
        ['최고 스테이지', s.highestStage > 1 ? stageLabel(s.highestStage - 1) : '-'],
        ['처치한 몬스터', formatNumber(st.kills)],
        ['부순 상자', formatNumber(st.boxes)],
        ['누적 골드', formatNumber(st.totalGold)],
        ['뽑기', `${st.summons}회`],
        ['환생', `${s.rebirths}회`],
        ['플레이 시간', formatDuration(st.playTimeSec)],
      ];
      const key = JSON.stringify(next);
      if (stats.dataset.key === key) return;
      stats.dataset.key = key;
      stats.replaceChildren(...next.map(([k, v]) => kv(k, v)));
    },
  };
}
