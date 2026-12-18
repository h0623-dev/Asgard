import { el } from './dom.ts';

/** back: 안드로이드 뒤로가기를 누르면 이 버튼을 누른 것으로 친다 */
export interface ModalAction { label: string; primary?: boolean; danger?: boolean; onClick?: () => void; keepOpen?: boolean; back?: boolean }

/** 열린 대화상자마다 뒤로가기로 할 일(뒤로가기 버튼이나 바깥 눌러 닫기가 있는 것만) */
const backs = new WeakMap<HTMLElement, () => void>();

/**
 * 가운데 대화상자. 버튼을 누르면 닫히고 onClick 실행(keepOpen이면 닫지 않음). 닫는 함수를 돌려준다.
 * top: 시작 화면 위에도 뜨게(게임 끝내기 확인)
 */
export function showModal(title: string, body: string | Node, actions: ModalAction[], opts: { cls?: string; dismissable?: boolean; top?: boolean } = {}): () => void {
  const root = document.getElementById('modal-root')!;
  const box = el('div', { class: `modal ${opts.cls ?? ''}`, role: 'dialog', 'aria-modal': 'true' },
    el('div', { class: 'modal-title' }, title),
    el('div', { class: 'modal-body' }, body),
  );
  const overlay = el('div', { class: opts.top ? 'overlay top' : 'overlay' }, box);
  const close = () => overlay.remove();
  if (actions.length) {
    const btns = el('div', { class: 'modal-actions' });
    for (const a of actions) {
      const b = el('button', { type: 'button', class: a.primary ? 'btn primary' : a.danger ? 'btn danger' : 'btn' }, a.label);
      b.addEventListener('click', () => { if (!a.keepOpen) close(); a.onClick?.(); });
      if (a.back) backs.set(overlay, () => b.click());
      btns.append(b);
    }
    box.append(btns);
  }
  if (opts.dismissable) {
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    if (!backs.has(overlay)) backs.set(overlay, close);
  }
  root.append(overlay);
  return close;
}

/** modal-root 에 직접 붙인 화면(뽑기 연출 등)이 맨 위일 때 뒤로가기로 할 일 */
export function setBack(node: HTMLElement, fn: () => void): void {
  backs.set(node, fn);
}

/** 안드로이드 뒤로가기: 맨 위 대화상자가 뒤로가기로 닫히면 닫고 true */
export function modalBack(): boolean {
  const top = document.getElementById('modal-root')?.lastElementChild;
  const fn = top instanceof HTMLElement ? backs.get(top) : undefined;
  if (!fn) return false;
  fn();
  return true;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
/** 화면 위쪽에 잠깐 뜨는 알림 */
export function toast(message: string, ms = 2200): void {
  const root = document.getElementById('toast-root')!;
  root.replaceChildren(el('div', { class: 'toast' }, message));
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => root.replaceChildren(), ms);
}
