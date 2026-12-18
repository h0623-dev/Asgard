/** 카드 조각: 제목 줄, ? 설명 버튼, 설명 문단(로비와 길드 화면이 같이 쓴다) */
import { sfx } from '../audio/sound.ts';
import type { UserState } from '../shared/protocol.ts';
import { el } from './dom.ts';
import { showModal } from './modal.ts';
import { uiIcon } from './pics.ts';

/** 제목 줄(제목 + 오른쪽 것들) */
export const cardHead = (title: string, ...right: (Node | string)[]) => el('div', { class: 'card-head' }, el('h3', {}, title), ...right);

/** 긴 설명은 ? 버튼을 누르면 창으로 */
export function helpButton(title: string, body: () => Node | string): HTMLElement {
  const b = el('button', { type: 'button', class: 'help-btn', 'aria-label': `${title} 설명` }, uiIcon('help', '?'));
  b.addEventListener('click', () => { sfx('click'); showModal(title, el('div', { class: 'help-body' }, body()), [{ label: '확인', primary: true, back: true }], { dismissable: true }); });
  return b;
}
export const paras = (...lines: string[]) => el('div', {}, ...lines.map((t) => el('p', {}, t)));
/** 접속한 사람의 지금 상태 */
export const STATE_LABEL: Record<UserState, string> = { lobby: '로비', room: '방', queue: '대전 찾는 중', match: '대전 중', watch: '관전 중' };
