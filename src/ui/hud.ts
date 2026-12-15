import type { GameController } from '../game/controller';
import { formatNumber } from '../core/format';
import { TAP_MAX_CHARGES, TAP_RECHARGE_SECONDS } from '../core/balance';
import { el, setText } from './dom';
import { THEME } from '../data/theme';
import { chapterOf, isBossStage, stageLabel } from '../data/enemies';

/** 위쪽 HUD(재화, 스테이지, 남은 시간)와 전투 화면 위 터치 물풍선 충전 표시 */
export function mountHud(root: HTMLElement, field: HTMLElement, ctrl: GameController): () => void {
  const gold = el('span', { class: 'hud-value' });
  const gems = el('span', { class: 'hud-value' });
  const stage = el('span', { class: 'hud-stage' });
  const auto = el('button', { class: 'auto-btn', type: 'button' });
  auto.addEventListener('click', () => {
    const s = ctrl.state;
    if (!s.autoAdvance && s.stage < s.highestStage) ctrl.challenge();
    else ctrl.setAutoAdvance(!s.autoAdvance);
  });
  const timeFill = el('div', { class: 'time-fill' });
  const timeText = el('span', { class: 'time-text' });

  root.append(
    el('div', { class: 'hud-row' },
      el('div', { class: 'hud-cur gold' }, el('span', { class: 'coin' }), gold),
      el('div', { class: 'hud-cur gem' }, el('span', { class: 'gem-ico' }), gems),
      stage,
      auto,
    ),
    el('div', { class: 'time-bar', 'aria-label': '남은 시간' }, timeFill, timeText),
  );

  // 터치 물풍선 충전(전투 화면 왼쪽 아래)
  const dots = Array.from({ length: TAP_MAX_CHARGES }, () => el('span', { class: 'tap-dot' }));
  const tapBox = el('div', { class: 'tap-charges', title: '빈 칸을 터치하면 물풍선을 놓습니다' },
    el('span', { class: 'tap-label' }, '터치 물풍선'), ...dots);
  field.append(tapBox);

  return () => {
    const s = ctrl.state;
    const b = ctrl.battle;
    setText(gold, formatNumber(s.gold));
    setText(gems, formatNumber(s.gems));
    const chapter = THEME.chapters[chapterOf(b.stage).id].name;
    setText(stage, `${chapter} ${stageLabel(b.stage)}${isBossStage(b.stage) ? ' 보스' : ''}`);
    const farming = !s.autoAdvance;
    setText(auto, farming ? (s.stage < s.highestStage ? '다시 도전' : '반복 중') : '자동 진행');
    auto.classList.toggle('off', farming);

    const ratio = b.timeLimit > 0 ? Math.max(0, b.timeLeft / b.timeLimit) : 0;
    timeFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    timeFill.classList.toggle('low', ratio < 0.25);
    const left = b.phase === 'fighting' ? `남은 몬스터 ${b.mons.length} · ${Math.ceil(Math.max(0, b.timeLeft))}초` : b.phase === 'cleared' ? '클리어!' : '실패';
    setText(timeText, left);

    dots.forEach((d, i) => {
      const full = i < b.tapCharges;
      d.classList.toggle('full', full);
      const charging = i === b.tapCharges ? b.tapRecharge / TAP_RECHARGE_SECONDS : 0;
      d.style.setProperty('--p', full ? '1' : charging.toFixed(2));
    });
  };
}
