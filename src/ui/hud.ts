import type { GameController } from '../game/controller';
import { formatNumber } from '../core/format';
import { el, setText } from './dom';
import { THEME } from '../data/theme';
import { chapterOf } from '../data/enemies';

export function mountHud(root: HTMLElement, ctrl: GameController): () => void {
  const gold = el('span', { class: 'hud-gold-value' });
  const wave = el('span', { class: 'hud-wave' });
  const hpFill = el('div', { class: 'hp-fill' });
  const hpText = el('span', { class: 'hp-text' });
  const auto = el('button', { class: 'auto-btn', type: 'button' });
  auto.addEventListener('click', () => ctrl.setAutoAdvance(!ctrl.state.autoAdvance));

  root.append(
    el('div', { class: 'hud-row' },
      el('div', { class: 'hud-gold' }, el('span', { class: 'coin' }), gold),
      wave,
      auto,
    ),
    el('div', { class: 'hp-bar', 'aria-label': '마을 방벽 내구도' }, hpFill, hpText),
  );

  return () => {
    const s = ctrl.state;
    const b = ctrl.battle;
    setText(gold, formatNumber(s.gold));
    setText(wave, `${THEME.chapters[chapterOf(s.wave).id].name} · ${s.wave}웨이브 (최고 ${s.highestWave})`);
    const ratio = b.fortressMaxHp > 0 ? Math.max(0, b.fortressHp / b.fortressMaxHp) : 0;
    hpFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    hpFill.classList.toggle('low', ratio < 0.3);
    setText(hpText, `${THEME.fortressName} ${formatNumber(Math.ceil(b.fortressHp))} / ${formatNumber(b.fortressMaxHp)}`);
    setText(auto, s.autoAdvance ? '자동 진행 ON' : '반복 사냥');
    auto.classList.toggle('off', !s.autoAdvance);
  };
}
