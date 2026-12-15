/**
 * 시작 화면 — 랩 트랙 필수 표기 담당.
 *  1) NEXON REPLAY BI: 2초 이상 노출 (건너뛰기 불가)
 *  2) 타이틀: 콘텐츠 고유번호 + 출처 문구 표기, 터치하면 시작
 */
import { BI_IMAGE_URL, BI_MIN_DISPLAY_MS, CONTENT_ID_LABEL, GAME_TITLE, SOURCE_NOTICE_KO } from '../config';
import { el } from './dom';

export function runBootSequence(root: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const bi = BI_IMAGE_URL
      ? el('img', { class: 'bi-image', src: BI_IMAGE_URL, alt: 'NEXON REPLAY' })
      : el('div', { class: 'bi-placeholder' }, 'NEXON REPLAY BI', el('small', {}, '공식 BI 파일로 교체 필요'));
    const biScreen = el('div', { class: 'boot-screen bi-screen' }, bi);
    root.append(biScreen);
    root.hidden = false;

    setTimeout(() => {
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
    }, BI_MIN_DISPLAY_MS);
  });
}
