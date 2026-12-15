/**
 * 시작 화면 — 랩 트랙 필수 표기 담당.
 *  1) NEXON REPLAY BI: 로고가 뜬 뒤 2초 이상 노출 (건너뛰기 불가)
 *  2) 타이틀: 콘텐츠 고유번호 + 출처 문구 표기, 터치하면 시작
 */
import { BI_IMAGE_URL, BI_MIN_DISPLAY_MS, CONTENT_ID_LABEL, GAME_TITLE, SOURCE_NOTICE_KO } from '../config.ts';
import { el } from './dom.ts';

export function runBootSequence(root: HTMLElement): Promise<void> {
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
      const title = el('div', { class: 'boot-screen title-screen' },
        el('div', { class: 'title-logo' }, GAME_TITLE),
        el('div', { class: 'tap' }, '화면을 터치하여 시작'),
        el('div', { class: 'title-foot' },
          el('div', { class: 'content-id' }, CONTENT_ID_LABEL),
          el('div', { class: 'source-notice' }, SOURCE_NOTICE_KO),
        ),
      );
      root.append(title);
      title.addEventListener('click', () => {
        root.hidden = true;
        title.remove();
        resolve();
      }, { once: true });
    }, BI_MIN_DISPLAY_MS));
  });
}
