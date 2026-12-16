/**
 * 신고 창: 사유 고르기, 무슨 일이 있었는지 적기(고르기), 함께 차단하기.
 * 로비의 사람 보기(광장·방 채팅 이름, 친구), 판 채팅의 이름, 판의 사람 칸(관전 중에도)에서 연다.
 * 서버(server/game-server.ts report)가 받으면 '신고를 받았어요' 알림을 보낸다.
 */
import { REPORT_REASONS, REPORT_REASON_NAMES, REPORT_TEXT_MAX, type ReportReason } from '../shared/report.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { block, isBlocked } from './blocks.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';

export interface ReportTarget { uid: string; name: string }

/** 신고 창 열기. 함께 차단하면 onBlock 을 부른다(채팅 창을 다시 그리게) */
export function openReport(who: ReportTarget, send: (m: ClientMsg) => boolean, opts: { hint?: ReportReason; onBlock?: () => void } = {}): void {
  let reason: ReportReason | null = opts.hint ?? null;
  const list = el('div', { class: 'report-reasons', role: 'radiogroup' });
  const items: HTMLElement[] = [];
  for (const r of REPORT_REASONS) {
    const b = el('button', { type: 'button', class: `report-reason${r === reason ? ' on' : ''}`, role: 'radio', 'aria-checked': String(r === reason), 'data-reason': r },
      el('span', { class: 'report-dot' }), el('span', {}, REPORT_REASON_NAMES[r]));
    b.addEventListener('click', () => {
      reason = r;
      items.forEach((x) => { const on = x.dataset.reason === r; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
    });
    items.push(b);
    list.append(b);
  }
  const text = el('textarea', { class: 'report-text', maxlength: String(REPORT_TEXT_MAX), rows: '3', placeholder: `무슨 일이 있었는지 적어 주세요(적지 않아도 돼요, ${REPORT_TEXT_MAX}자까지)` });
  const already = isBlocked(who.uid);
  const blockBox = el('input', { type: 'checkbox', class: 'report-block' });
  const body = el('div', { class: 'report-form' },
    el('p', { class: 'report-lead' }, '어떤 문제가 있었나요?'),
    list,
    text,
    already ? el('p', { class: 'muted' }, '이미 차단한 사람이에요.') : el('label', { class: 'report-block-row' }, blockBox, el('span', {}, '이 사람 차단하기(채팅 글과 부르기가 보이지 않아요)')),
    el('p', { class: 'muted report-note' },
      '운영자가 확인해요. 이 사람이 최근에 쓴 채팅 글(최대 10줄)이 함께 전해지고, 누가 신고했는지는 알리지 않아요. ',
      '여러 사람이 채팅·닉네임을 신고하면 채팅이 하루 막히거나 이름이 바뀌어요. 거짓 신고는 하지 말아 주세요.'),
  );
  const close = showModal(`${who.name}님 신고하기`, body, [
    { label: '취소', back: true },
    {
      label: '신고하기', danger: true, keepOpen: true,
      onClick: () => {
        if (!reason) { toast('신고 사유를 골라 주세요'); return; }
        if (!send({ t: 'report', uid: who.uid, reason, text: text.value.trim() || undefined })) { toast('서버에 연결된 뒤에 신고할 수 있어요'); return; }
        close();
        if (!already && blockBox.checked) { block(who.uid, who.name); opts.onBlock?.(); }
      },
    },
  ], { cls: 'report-modal', dismissable: true });
}
