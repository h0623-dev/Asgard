/**
 * 시작 순서 — 랩 트랙 필수 표기 담당.
 *  1) NEXON REPLAY BI: 로고가 뜬 뒤 2초 이상 노출 (건너뛰기 불가)
 *  2) 시작 화면(title-screen.ts): 붐힐마을 그림, 그림 불러오기, 콘텐츠 고유번호 + 출처 문구, 터치하면 시작
 * 그림 불러오기는 BI 를 보여 주는 동안 시작한다.
 */
import { BI_IMAGE_URL, BI_MIN_DISPLAY_MS } from '../config.ts';
import { el } from './dom.ts';
import { TitleScreen } from './title-screen.ts';

export function runBootSequence(root: HTMLElement, art: Promise<boolean>): Promise<void> {
  const title = new TitleScreen(art);
  return new Promise((resolve) => {
    const placeholder = () =>
      el('div', { class: 'bi-placeholder' }, 'NEXON REPLAY BI', el('small', {}, '`npm run assets`로 공식 BI 받기'));
    const biScreen = el('div', { class: 'boot-screen bi-screen' });
    root.append(biScreen);
    root.hidden = false;

    // 로고가 실제로 화면에 뜬 순간부터 BI_MIN_DISPLAY_MS를 센다.
    const shown = new Promise<void>((done) => {
      if (!BI_IMAGE_URL) { biScreen.append(placeholder()); done(); return; }
      const img = el('img', { class: 'bi-image', alt: 'NEXON REPLAY' });
      img.onload = () => { biScreen.append(img); requestAnimationFrame(() => done()); };
      img.onerror = () => { biScreen.append(placeholder()); done(); };
      img.src = BI_IMAGE_URL;
    });

    shown.then(() => setTimeout(() => {
      biScreen.remove();
      root.append(title.el);
      void title.run().then(() => {
        root.hidden = true;
        title.el.remove();
        resolve();
      });
    }, BI_MIN_DISPLAY_MS));
  });
}
