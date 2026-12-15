import { el } from './dom';

export interface ModalAction { label: string; primary?: boolean; onClick: () => void }

export function showModal(title: string, body: string | Node, actions: ModalAction[]): void {
  const root = document.getElementById('modal-root')!;
  const box = el('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
    el('div', { class: 'modal-title' }, title),
    el('div', { class: 'modal-body' }, body),
  );
  const btns = el('div', { class: 'modal-actions' });
  for (const a of actions) {
    const b = el('button', { type: 'button', class: a.primary ? 'primary' : '' }, a.label);
    b.addEventListener('click', () => { overlay.remove(); a.onClick(); });
    btns.append(b);
  }
  box.append(btns);
  const overlay = el('div', { class: 'overlay' }, box);
  root.append(overlay);
}
