/**
 * 선물 코드 넣기(규칙 src/shared/gift.ts): 정보 탭의 '선물 코드' 칸, 우편함 창의 '선물 코드' 버튼이 여는 창, 받은 선물 창.
 * 코드를 서버에 보내기만 하고, 서버가 보낸 profile·gift(받음) 또는 error(틀림)로 알린다.
 */
import { sfx } from '../audio/sound.ts';
import { GIFT_CODE_MAX, normalizeGiftCode } from '../shared/gift.ts';
import type { ClientMsg } from '../shared/protocol.ts';
import { el } from './dom.ts';
import { showModal, toast } from './modal.ts';
import { icon } from './pics.ts';

export interface GiftHost {
  readonly online: boolean;
  send(msg: ClientMsg): boolean;
}

/** 서버 답을 기다리는 동안 다시 못 누르게(답이 오면 풀고, 오지 않아도 이만큼 뒤에 푼다) */
const WAIT_MS = 4000;
/** 마지막으로 코드를 보낸 칸(받으면 비우고 버튼을 푼다) */
let last: { input: HTMLInputElement; button: HTMLButtonElement; timer: ReturnType<typeof setTimeout> | null } | null = null;
/** 우편함에서 연 코드 창(받으면 닫는다) */
let closeAsk: (() => void) | null = null;

function release(): void {
  if (!last) return;
  if (last.timer) clearTimeout(last.timer);
  last.timer = null;
  last.button.disabled = false;
}

/** 코드 칸 + 받기 버튼 */
export function giftCodeForm(host: GiftHost): HTMLElement {
  const input = el('input', {
    class: 'code-input gift-input grow', maxlength: String(GIFT_CODE_MAX + 6), placeholder: '선물 코드', autocapitalize: 'characters',
    autocomplete: 'off', spellcheck: 'false', 'aria-label': '선물 코드',
  }) as HTMLInputElement;
  const button = el('button', { type: 'button', class: 'btn primary gift-go' }, '받기') as HTMLButtonElement;
  button.disabled = !host.online;
  const send = () => {
    if (button.disabled) return;
    if (!host.online) { toast('서버에 연결된 뒤에 넣을 수 있어요'); return; }
    const code = normalizeGiftCode(input.value);
    if (!code) { toast('선물 코드는 영어와 숫자 4~20글자예요'); return; }
    if (!host.send({ t: 'redeem', code })) { toast('서버에 연결된 뒤에 넣을 수 있어요'); return; }
    sfx('click');
    release();
    button.disabled = true;
    last = { input, button, timer: setTimeout(release, WAIT_MS) };
  };
  input.addEventListener('input', () => {
    const up = input.value.toUpperCase();
    if (up !== input.value) input.value = up;
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  button.addEventListener('click', send);
  return el('div', { class: 'row gift-form' }, input, button);
}

/** 우편함 창의 '선물 코드' 버튼이 여는 창 */
export function askGiftCode(host: GiftHost): void {
  closeAsk?.();
  const body = el('div', { class: 'gift-ask' }, giftCodeForm(host),
    el('p', { class: 'muted' }, '이벤트나 소식에서 받은 코드를 넣으면 선물을 바로 받아요. 코드마다 한 번만 받을 수 있어요.'));
  const close = showModal('선물 코드', body, [{ label: '닫기', back: true }], { dismissable: true });
  closeAsk = () => { close(); closeAsk = null; };
  (body.querySelector('input') as HTMLInputElement | null)?.focus();
}

/** 서버가 error 를 보냈다(코드가 틀렸을 수 있다): 기다리던 버튼을 푼다 */
export function giftFailed(): void { release(); }

/** 서버 gift: 받은 선물 창 */
export function showGift(title: string, got: string[]): void {
  release();
  if (last) last.input.value = '';
  closeAsk?.();
  sfx('star');
  const body = el('div', { class: 'gift-got' },
    el('div', { class: 'gift-pic' }, icon('tile_item', '🎁', 56)),
    el('p', { class: 'gift-title' }, title),
    el('ul', { class: 'gift-list' }, ...got.map((t) => el('li', {}, t))),
    el('p', { class: 'muted' }, '받은 캐릭터는 캐릭터 탭, 꾸미기는 꾸미기 화면에서 볼 수 있어요.'));
  showModal('선물을 받았어요!', body, [{ label: '확인', primary: true, back: true }], { dismissable: true });
}
