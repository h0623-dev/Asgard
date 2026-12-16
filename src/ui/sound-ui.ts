/** 효과음·배경음 켜고 끄기 단추(로비 정보 화면, 판 화면 '소리') */
import { setBgmOn, setSfxOn, soundSettings, unlockAudio } from '../audio/sound.ts';
import { el } from './dom.ts';

export function soundToggles(): HTMLElement {
  const box = el('div', { class: 'sound-toggles' });
  const make = (label: string, get: () => boolean, set: (on: boolean) => void) => {
    const b = el('button', { type: 'button', class: 'btn small sound-btn' });
    const paint = () => {
      const on = get();
      b.textContent = `${label} ${on ? '켜짐' : '꺼짐'}`;
      b.classList.toggle('off', !on);
      b.setAttribute('aria-pressed', String(on));
    };
    b.addEventListener('click', () => { unlockAudio(); set(!get()); paint(); });
    paint();
    return b;
  };
  box.append(
    make('배경음', () => soundSettings().bgm, setBgmOn),
    make('효과음', () => soundSettings().sfx, setSfxOn),
  );
  return box;
}
