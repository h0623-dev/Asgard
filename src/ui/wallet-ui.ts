/**
 * 재화 화면: 머리줄의 코인·다이아, 다이아 충전 창(상품·가격·결제 안내), 충전 기록, 두 가지 값(코인·다이아) 보이기.
 * 규칙은 shared/wallet.ts, 결제는 platform/billing.ts(앱이 Google Play 결제 창을 띄우고 서버가 확인한다)
 */
import { sfx } from '../audio/sound.ts';
import { GEM_PACKS, PAY_NOTICE, gemPack, packGems, wonText } from '../shared/wallet.ts';
import type { PurchaseLog } from '../shared/protocol.ts';
import type { LobbyHost } from './lobby.ts';
import { el } from './dom.ts';
import { showModal } from './modal.ts';
import { icon } from './pics.ts';

/** 다이아 그림(붐힐 보석 상자의 파란 보석) */
export const gemIcon = (size = 18) => icon('gem', '◆', size);

/** 값 한 줄: (코인 그림) 300 · (다이아 그림) 30 */
export function priceTag(coins: number, gems: number, size = 14): HTMLElement {
  return el('span', { class: 'price2' },
    el('span', { class: 'price-c' }, icon('coin', '₩', size), String(coins)),
    el('span', { class: 'price-g' }, gemIcon(size), String(gems)));
}

/** 머리줄: 코인 · 다이아(+ 충전) */
export function walletHead(host: LobbyHost, openTopUp: () => void): HTMLElement {
  const p = host.state.profile;
  const gems = el('button', { type: 'button', class: 'l-coins l-gems', 'aria-label': '다이아 충전' },
    gemIcon(22), el('b', {}, String(p?.gems ?? 0)), el('span', { class: 'gem-plus' }, '+'));
  gems.addEventListener('click', () => { sfx('click'); openTopUp(); });
  return el('div', { class: 'l-wallet' }, el('div', { class: 'l-coins' }, icon('coin', '₩', 22), el('b', {}, String(p?.coins ?? 0))), gems);
}

/** 충전 창(열려 있으면 다시 그린다) */
export class TopUp {
  private readonly host: LobbyHost;
  private close: (() => void) | null = null;
  private body: HTMLElement | null = null;
  private historyOpen: (() => void) | null = null;

  constructor(host: LobbyHost) { this.host = host; }

  open(): void {
    this.close?.();
    this.body = el('div', { class: 'topup' });
    this.fill();
    this.close = showModal('다이아 충전', this.body, [{ label: '닫기', back: true, onClick: () => { this.close = null; this.body = null; } }], { cls: 'topup-modal', dismissable: true });
  }

  /** 프로필·가격·결제 창 상태가 바뀌었다 */
  refresh(): void {
    if (this.body?.isConnected) this.fill();
    else { this.body = null; this.close = null; }
  }

  private fill(): void {
    const st = this.host.state;
    const pay = st.pay;
    const body = this.body!;
    const ready = pay.support === 'ok' && pay.server && st.net === 'online';
    const why = pay.support === 'web' ? '다이아 충전은 안드로이드 앱에서 할 수 있어요.'
      : pay.support === 'old' ? '다이아 충전은 새 앱에서 할 수 있어요. Google Play 에서 앱을 업데이트해 주세요.'
        : st.net !== 'online' ? '서버에 연결된 뒤에 충전할 수 있어요.'
          : !pay.server ? '지금은 충전을 준비하고 있어요.' : '';
    const packs = el('div', { class: 'gem-packs' });
    for (const pk of GEM_PACKS) {
      const price = pay.prices[pk.id] ?? wonText(pk.won);
      const b = el('button', { type: 'button', class: 'gem-pack' },
        el('div', { class: 'gem-pic' }, icon(pk.pic, '◆', pk.pic === 'gem' ? 34 : 48)),
        el('b', { class: 'gem-n' }, `다이아 ${packGems(pk)}`),
        el('small', { class: 'gem-bonus' }, pk.bonus ? `${pk.gems} + 덤 ${pk.bonus}` : '\u00a0'),
        el('span', { class: 'btn primary small gem-price' }, price)) as HTMLButtonElement;
      b.disabled = !ready || pay.busy;
      b.addEventListener('click', () => { sfx('click'); this.host.buyGems(pk.id); });
      packs.append(b);
    }
    const parts: (HTMLElement | string)[] = [
      el('div', { class: 'topup-have' }, '가진 다이아', gemIcon(22), el('b', {}, String(st.profile?.gems ?? 0))),
      el('p', { class: 'muted' }, '다이아로 꾸미기(장식·물풍선·주사위·이름표)를 살 수 있어요. 코인으로도 살 수 있어요.'),
    ];
    if (why) parts.push(el('p', { class: 'notice' }, why));
    if (pay.busy) parts.push(el('p', { class: 'notice' }, 'Google Play 결제 창을 열었어요'));
    parts.push(packs);
    if (!st.google.linked) parts.push(el('p', { class: 'notice warn' }, 'Google 계정에 연결하지 않은 손님 계정은 앱을 지우거나 기기를 바꾸면 다이아도 되찾을 수 없어요. 충전하기 전에 정보 화면에서 Google 로그인을 해 두세요.'));
    const notes = el('ul', { class: 'pay-notice' });
    for (const n of PAY_NOTICE) notes.append(el('li', {}, n));
    parts.push(el('details', { class: 'pay-details' }, el('summary', {}, '결제 안내(청약철회·환불)'), notes));
    const hist = el('button', { type: 'button', class: 'btn small' }, '충전 기록') as HTMLButtonElement;
    hist.disabled = st.net !== 'online';
    hist.addEventListener('click', () => this.showHistory());
    parts.push(el('div', { class: 'row topup-foot' }, el('div', { class: 'grow' }), hist));
    body.replaceChildren(...parts);
  }

  /** 충전 기록: 서버에 묻고, 답(onHistory)이 오면 그린다 */
  private showHistory(): void {
    if (!this.host.send({ t: 'purchases' })) return;
    const box = el('div', { class: 'pay-history' }, el('p', { class: 'muted' }, '불러오는 중…'));
    const close = showModal('충전 기록', box, [{ label: '닫기', back: true, onClick: () => { this.historyOpen = null; } }], { dismissable: true });
    this.historyOpen = () => {
      if (!box.isConnected) { this.historyOpen = null; return; }
      box.replaceChildren(historyList(this.host.state.pay.history ?? []));
    };
    void close;
  }

  /** 서버가 충전 기록을 보냈다 */
  onHistory(): void { this.historyOpen?.(); }
}

function historyList(list: PurchaseLog[]): HTMLElement {
  if (!list.length) return el('p', { class: 'muted' }, '아직 충전한 적이 없어요.');
  const ul = el('ul', { class: 'pay-rows' });
  for (const r of list) {
    const d = new Date(r.at);
    const when = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const pk = gemPack(r.product);
    ul.append(el('li', {},
      el('div', { class: 'grow' }, el('b', {}, `다이아 ${r.gems}개`), el('small', {}, `${when}${pk ? ` · ${wonText(pk.won)}` : ''}`)),
      el('small', { class: 'pay-order' }, r.order || '-')));
  }
  return el('div', {}, ul, el('p', { class: 'muted' }, '결제 취소·환불을 물을 때 주문 번호(GPA로 시작)를 알려 주세요.'));
}
