/**
 * 화면(DOM)에 쓰는 그림: 캐릭터 얼굴, 아이콘.
 * 붐힐마을 에셋(public/boomhill/)이 없으면 이름 첫 글자를 넣은 동그라미로 대신한다.
 */
import { ART_BASE } from '../config.ts';
import { CHARACTERS, ITEMS, type CharId, type ItemId } from '../shared/data.ts';
import { DECOS, type DecoId } from '../shared/deco.ts';
import { el } from './dom.ts';

let artOk = false;

/** 에셋이 준비돼 있는지 확인한다(시작할 때 1회) */
export async function probeArt(): Promise<boolean> {
  // ?noart: 에셋 없이 보이는 화면(저장소만 받은 사람) 확인용
  if (new URLSearchParams(location.search).has('noart')) return false;
  try {
    const res = await fetch(ART_BASE + 'manifest.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const json = await res.json();
    artOk = Array.isArray(json?.icons) && json.icons.includes('tile_item');
    if (artOk) useUiKit(json?.ui);
  } catch {
    artOk = false;
  }
  return artOk;
}
export const hasArt = () => artOk;

/** 붐힐 화면 조각이 있는지(버튼·판넬·창 그림, public/boomhill/ui/) */
let uiOk = false;
export const hasUi = () => uiOk;

/** 화면 조각 그림 주소(없으면 '') */
export function uiPic(name: string): string {
  return uiOk ? new URL(`${ART_BASE}ui/${name}.png`, location.href).href : '';
}

/** 화면 조각(에셋 파이프라인 build_ui)이 있으면 쓴다. 아이콘·글자 그림을 미리 받아 둔다(처음 그릴 때 깜빡이지 않게) */
function useUiKit(ui: unknown): void {
  const kit = ui as { buttons?: Record<string, unknown>; panels?: Record<string, unknown>; icons?: string[] } | undefined;
  if (!kit?.buttons || !kit.panels) return;
  uiOk = true;
  for (const n of kit.icons ?? []) new Image().src = uiPic(n);
}

function fallback(text: string, cls: string): HTMLElement {
  return el('span', { class: `pic-txt ${cls}` }, text);
}

function img(src: string, alt: string, onFail: () => void): HTMLImageElement {
  const i = el('img', { src, alt, draggable: 'false', loading: 'lazy' });
  i.onerror = () => { i.remove(); onFail(); };
  return i;
}

/**
 * 캐릭터 얼굴(희귀도 테두리).
 * - seat 를 주면(판 안) 그 자리(팀) 색으로 칠한 얼굴: 0번 원본 빨강, 1~3번 파랑·초록·노랑
 * - 주지 않으면(로비) 캐릭터마다의 색(에셋 파이프라인 CHAR_COLOR)
 * 색칠한 얼굴이 없는 예전 에셋이면 원본 얼굴을 쓴다.
 */
export function portrait(id: CharId, size = 40, extra = '', seat?: number): HTMLElement {
  const def = CHARACTERS[id];
  const box = el('div', { class: `pic face r-${def.rarity} ${extra}`, style: `--s:${size}px` });
  const fb = () => box.append(fallback(def.name.slice(0, 1), `c-${id}`));
  const plain = () => box.append(img(`${ART_BASE}kit/portraits/${id}.png`, def.name, fb));
  const variant = seat === undefined ? 'own' : seat > 0 ? String(seat) : '';
  if (!artOk) fb();
  else if (variant) box.append(img(`${ART_BASE}kit/portraits/${id}_${variant}.png`, def.name, plain));
  else plain();
  return box;
}

/** 이야기 판 몬스터 그림(public/boomhill/mon/, 서 있는 첫 모습). 그림이 없으면 이름 첫 글자 */
export function monPic(kind: string, name: string, size = 40, extra = ''): HTMLElement {
  const box = el('div', { class: `pic mon m-${kind} ${extra}`, style: `--s:${size}px` });
  const fb = () => box.append(fallback(name.slice(0, 1), `m-${kind}`));
  if (artOk) box.append(img(`${ART_BASE}mon/${kind}.png`, name, fb));
  else fb();
  return box;
}

/** 아이템 카드 아이콘 */
export function cardIcon(id: ItemId, size = 30): HTMLElement {
  const box = el('div', { class: 'pic card-ico', style: `--s:${size}px` });
  const fb = () => box.append(fallback(ITEMS[id].name.slice(0, 1), `i-${id}`));
  if (artOk) box.append(img(`${ART_BASE}kit/icons/card_${id}.png`, ITEMS[id].name, fb));
  else fb();
  return box;
}

/** 그 밖의 아이콘(coin, emote_hi 등). 에셋이 없으면 fallbackText */
export function icon(name: string, fallbackText: string, size = 24): HTMLElement {
  const box = el('div', { class: 'pic ico', style: `--s:${size}px` });
  const fb = () => box.append(fallback(fallbackText, `n-${name}`));
  if (artOk) box.append(img(`${ART_BASE}kit/icons/${name}.png`, '', fb));
  else fb();
  return box;
}

/** 화면 아이콘(public/boomhill/ui/: person, speaker, exit, help, crown 등). 그림이 없으면 글자 */
export function uiIcon(name: string, fallbackText: string): HTMLElement {
  if (!uiOk) return el('b', { class: 'ui-ico-txt' }, fallbackText);
  const i = el('img', { src: uiPic(name), alt: fallbackText, draggable: 'false' });
  return i;
}

/** 꾸미기 작은 그림(장식·물풍선·이름표, deco/icon/). 없으면 이름 첫 글자 */
export function decoIcon(id: DecoId, size = 40): HTMLElement {
  const box = el('div', { class: 'pic deco-ico', style: `--s:${size}px` });
  const fb = () => box.append(fallback(DECOS[id].name.slice(0, 1), 'deco'));
  if (artOk) box.append(img(`${ART_BASE}deco/icon/${id}.png`, DECOS[id].name, fb));
  else fb();
  return box;
}

/**
 * 이름(꾸미기 이름표를 깐). 이름표가 없거나 그림이 없으면 글자만.
 * 이름표 그림은 크기가 저마다 달라(장식이 튀어나온 것) 칸을 채우도록 가운데를 잘라 보인다
 */
export function plateName(text: string, plate?: DecoId | null, tag: 'span' | 'b' = 'span'): HTMLElement {
  const box = el(tag, { class: 'plate-name' }, el('span', {}, text));
  if (plate && artOk && Object.hasOwn(DECOS, plate)) {
    box.classList.add('on');
    box.style.setProperty('--plate', `url("${ART_BASE}deco/plate/${plate}.png")`);
  }
  return box;
}
