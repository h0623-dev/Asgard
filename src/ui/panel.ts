import type { GameController } from '../game/controller';
import { buyHero, buyUpgrade, quoteHero, quoteUpgrade, type BuyMode, type Quote } from '../core/economy';
import {
  attackSpeedMultiplier, critChance, fortressMaxHp, goldMultiplier, heroDamage,
  priestDamageBonus, priestHealRatio,
} from '../core/balance';
import { formatDuration, formatNumber } from '../core/format';
import { HEROES, type HeroDef } from '../data/heroes';
import { UPGRADES, type UpgradeId } from '../data/upgrades';
import { THEME } from '../data/theme';
import { CONTENT_ID_LABEL, COPYRIGHT_TEXT, GAME_TITLE, GAME_VERSION, SOURCE_NOTICE_KO } from '../config';
import { el, setText } from './dom';

type Tab = 'heroes' | 'upgrades' | 'info';

interface Row { update: () => void }

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

export function mountPanel(root: HTMLElement, ctrl: GameController): () => void {
  let tab: Tab = 'heroes';
  const rows: Row[] = [];

  // ── 탭 & 구매 배수 ──
  const tabs: Record<Tab, HTMLButtonElement> = {
    heroes: el('button', { class: 'tab', type: 'button' }, '영웅'),
    upgrades: el('button', { class: 'tab', type: 'button' }, '방벽 강화'),
    info: el('button', { class: 'tab', type: 'button' }, '정보'),
  };
  const modes: [BuyMode, string][] = [[1, 'x1'], [10, 'x10'], ['max', 'MAX']];
  const modeBtns = modes.map(([m, label]) => {
    const btn = el('button', { class: 'mode', type: 'button' }, label);
    btn.addEventListener('click', () => { ctrl.buyMode = m; refresh(); });
    return { m, btn };
  });
  const lists: Record<Tab, HTMLElement> = {
    heroes: el('div', { class: 'list' }),
    upgrades: el('div', { class: 'list' }),
    info: el('div', { class: 'list info' }),
  };
  (Object.keys(tabs) as Tab[]).forEach((t) => tabs[t].addEventListener('click', () => { tab = t; refresh(); }));

  root.append(
    el('div', { class: 'panel-head' },
      el('div', { class: 'tabs' }, tabs.heroes, tabs.upgrades, tabs.info),
      el('div', { class: 'modes' }, ...modeBtns.map((x) => x.btn)),
    ),
    lists.heroes, lists.upgrades, lists.info,
  );

  // ── 영웅 ──
  for (const def of HEROES) rows.push(heroRow(lists.heroes, ctrl, def));
  // ── 강화 ──
  for (const up of UPGRADES) rows.push(upgradeRow(lists.upgrades, ctrl, up.id));
  // ── 정보 ──
  rows.push(infoSection(lists.info, ctrl));

  function refresh(): void {
    (Object.keys(tabs) as Tab[]).forEach((t) => {
      tabs[t].classList.toggle('active', t === tab);
      lists[t].hidden = t !== tab;
    });
    for (const { m, btn } of modeBtns) btn.classList.toggle('active', m === ctrl.buyMode);
    root.querySelector('.modes')!.classList.toggle('hidden', tab === 'info');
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
    render(q: Quote, label: string, gold: number) {
      if (q.maxed) {
        setText(top, 'MAX'); setText(cost, '');
        btn.disabled = true;
        return;
      }
      setText(top, label);
      const shownCost = q.levels > 0 ? q.cost : q.nextCost;
      setText(cost, formatNumber(shownCost));
      btn.disabled = q.levels <= 0 || q.cost > gold;
    },
  };
}

function heroRow(list: HTMLElement, ctrl: GameController, def: HeroDef): Row {
  const t = THEME.heroes[def.id];
  const lv = el('span', { class: 'lv' });
  const stat = el('div', { class: 'stat' });
  const buy = buyButton(() => { if (buyHero(ctrl.state, def.id, ctrl.buyMode)) ctrl.emit(); });
  const badge = el('div', { class: 'badge', 'data-hero': THEME.heroes[def.id].sprite });
  badge.style.background = hex(def.color);
  list.append(el('div', { class: 'row' },
    badge,
    el('div', { class: 'meta' },
      el('div', { class: 'name' }, t.name, ' ', lv),
      el('div', { class: 'desc' }, t.desc),
      stat),
    buy.btn));
  return {
    update() {
      const s = ctrl.state;
      const level = s.heroLevels[def.id];
      setText(lv, level > 0 ? `Lv.${level}` : '미영입');
      if (def.kind === 'support') {
        const l = Math.max(level, 1);
        setText(stat, `아군 피해 +${Math.round(priestDamageBonus(l) * 100)}% · 초당 회복 ${(priestHealRatio(l) * 100).toFixed(2)}%`);
      } else {
        const nextMilestone = (Math.floor(Math.max(level, 1) / 25) + 1) * 25;
        setText(stat, `피해 ${formatNumber(heroDamage(def.id, Math.max(level, 1)))} · ${def.attackInterval}초 · 사거리 ${def.range}` +
          (level > 0 ? ` · Lv${nextMilestone} 피해x2` : ''));
      }
      const q = quoteHero(s, def.id, ctrl.buyMode);
      buy.render(q, level === 0 ? '영입' : `+${q.levels > 0 ? q.levels : ctrl.buyMode === 'max' ? 1 : ctrl.buyMode}`, s.gold);
    },
  };
}

function upgradeRow(list: HTMLElement, ctrl: GameController, id: UpgradeId): Row {
  const t = THEME.upgrades[id];
  const lv = el('span', { class: 'lv' });
  const stat = el('div', { class: 'stat' });
  const buy = buyButton(() => { if (buyUpgrade(ctrl.state, id, ctrl.buyMode)) ctrl.emit(); });
  list.append(el('div', { class: 'row' },
    el('div', { class: 'badge up' }),
    el('div', { class: 'meta' }, el('div', { class: 'name' }, t.name, ' ', lv), el('div', { class: 'desc' }, t.desc), stat),
    buy.btn));
  return {
    update() {
      const s = ctrl.state;
      const level = s.upgrades[id];
      setText(lv, `Lv.${level}`);
      const current = {
        fortress: () => `최대 체력 ${formatNumber(fortressMaxHp(level))}`,
        gold: () => `골드 x${goldMultiplier(level).toFixed(2)}`,
        crit: () => `치명타 ${Math.round(critChance(level) * 100)}%`,
        haste: () => `공격 속도 x${attackSpeedMultiplier(level).toFixed(2)}`,
      }[id]();
      setText(stat, current);
      const q = quoteUpgrade(s, id, ctrl.buyMode);
      buy.render(q, `+${q.levels > 0 ? q.levels : ctrl.buyMode === 'max' ? 1 : ctrl.buyMode}`, s.gold);
    },
  };
}

function infoSection(list: HTMLElement, ctrl: GameController): Row {
  const stats = el('div', { class: 'stats' });
  const reset = el('button', { class: 'danger', type: 'button' }, '진행 상황 초기화');
  reset.addEventListener('click', () => {
    if (window.confirm('모든 진행 상황이 삭제됩니다. 계속할까요?')) ctrl.resetProgress();
  });
  list.append(
    el('div', { class: 'info-card' },
      el('div', { class: 'title' }, GAME_TITLE),
      el('div', { class: 'kv' }, el('span', {}, '버전'), el('span', {}, GAME_VERSION)),
      el('div', { class: 'kv' }, el('span', {}, '콘텐츠 고유번호'), el('span', { class: 'mono' }, CONTENT_ID_LABEL)),
      el('div', { class: 'credit' }, SOURCE_NOTICE_KO),
      el('div', { class: 'credit' }, COPYRIGHT_TEXT),
    ),
    el('div', { class: 'info-card' }, el('div', { class: 'title' }, '기록'), stats),
    reset,
  );
  return {
    update() {
      const s = ctrl.state.stats;
      stats.replaceChildren(
        el('div', { class: 'kv' }, el('span', {}, '최고 웨이브'), el('span', {}, String(ctrl.state.highestWave))),
        el('div', { class: 'kv' }, el('span', {}, '처치한 적'), el('span', {}, formatNumber(s.kills))),
        el('div', { class: 'kv' }, el('span', {}, '누적 골드'), el('span', {}, formatNumber(s.totalGold))),
        el('div', { class: 'kv' }, el('span', {}, '플레이 시간'), el('span', {}, formatDuration(s.playTimeSec))),
      );
    },
  };
}

/** 붐힐 에셋이 있으면 영웅 아이콘을 캐릭터 얼굴(정면 첫 프레임)로 바꾼다 */
export function showHeroPortraits(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.badge[data-hero]').forEach((badge) => {
    badge.classList.add('portrait');
    badge.style.background = ''; // 인라인 단색 배경(shorthand)이 위치/크기를 덮지 않게 비운다
    badge.style.backgroundImage = `url(boomhill/kit/characters/${badge.dataset.hero}.png)`;
  });
}
