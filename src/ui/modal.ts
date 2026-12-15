import { el } from './dom.ts';

export interface ModalAction { label: string; primary?: boolean; danger?: boolean; onClick?: () => void; keepOpen?: boolean }

/** 가운데 대화상자. 버튼을 누르면 닫히고 onClick 실행(keepOpen이면 닫지 않음). 닫는 함수를 돌려준다 */
export function showModal(title: string, body: string | Node, actions: ModalAction[], opts: { cls?: string; dismissable?: boolean } = {}): () => void {
  const root = document.getElementById('modal-root')!;
  const box = el('div', { class: `modal ${opts.cls ?? ''}`, role: 'dialog', 'aria-modal': 'true' },
    el('div', { class: 'modal-title' }, title),
    el('div', { class: 'modal-body' }, body),
  );
  const overlay = el('div', { class: 'overlay' }, box);
  const close = () => overlay.remove();
  if (actions.length) {
    const btns = el('div', { class: 'modal-actions' });
    for (const a of actions) {
      const b = el('button', { type: 'button', class: a.primary ? 'btn primary' : a.danger ? 'btn danger' : 'btn' }, a.label);
      b.addEventListener('click', () => { if (!a.keepOpen) close(); a.onClick?.(); });
      btns.append(b);
    }
    box.append(btns);
  }
  if (opts.dismissable) overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  root.append(overlay);
  return close;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
/** 화면 위쪽에 잠깐 뜨는 알림 */
export function toast(message: string, ms = 2200): void {
  const root = document.getElementById('toast-root')!;
  root.replaceChildren(el('div', { class: 'toast' }, message));
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => root.replaceChildren(), ms);
}
