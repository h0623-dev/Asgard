/**
 * 화면(DOM)에 쓰는 그림: 캐릭터 얼굴, 아이콘, 몬스터.
 * 붐힐마을 에셋(public/boomhill/)이 없으면 이름 첫 글자를 넣은 동그라미로 대신한다.
 */
import { ART_BASE } from '../config.ts';
import { CHARACTERS, ITEMS, MONSTERS, type CharId, type ItemId } from '../shared/data.ts';
import { el } from './dom.ts';

let artOk = false;
interface AtlasFrame { x: number; y: number; w: number; h: number }
let atlas: { w: number; h: number; frames: Record<string, AtlasFrame> } | null = null;

/** 에셋이 준비돼 있는지 확인하고, 몬스터 그림 위치표를 읽어 둔다(시작할 때 1회) */
export async function probeArt(): Promise<boolean> {
  // ?noart: 에셋 없이 보이는 화면(저장소만 받은 사람) 확인용
  if (new URLSearchParams(location.search).has('noart')) return false;
  try {
    const res = await fetch(ART_BASE + 'manifest.json', { cache: 'no-store' });
    if (!res.ok) return false;
    const json = await res.json();
    artOk = Array.isArray(json?.monsters);
    if (artOk) {
      const a = await (await fetch(ART_BASE + 'monsters.json')).json();
      const frames: Record<string, AtlasFrame> = {};
      for (const [k, v] of Object.entries(a.frames as Record<string, { frame: AtlasFrame }>)) frames[k] = v.frame;
      atlas = { w: a.meta.size.w, h: a.meta.size.h, frames };
    }
  } catch {
    artOk = false;
  }
  return artOk;
}
export const hasArt = () => artOk;

function fallback(text: string, cls: string): HTMLElement {
  return el('span', { class: `pic-txt ${cls}` }, text);
}

function img(src: string, alt: string, onFail: () => void): HTMLImageElement {
  const i = el('img', { src, alt, draggable: 'false', loading: 'lazy' });
  i.onerror = () => { i.remove(); onFail(); };
  return i;
}

/** 캐릭터 얼굴(희귀도 테두리) */
export function portrait(id: CharId, size = 40, extra = ''): HTMLElement {
  const def = CHARACTERS[id];
  const box = el('div', { class: `pic face r-${def.rarity} ${extra}`, style: `--s:${size}px` });
  const fb = () => box.append(fallback(def.name.slice(0, 1), `c-${id}`));
  if (artOk) box.append(img(`${ART_BASE}kit/portraits/${id}.png`, def.name, fb));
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

/** 몬스터 그림(아틀라스의 첫 프레임을 잘라 보여 준다) */
export function monsterPic(monsterId: string, size = 56): HTMLElement {
  const m = MONSTERS[monsterId];
  const box = el('div', { class: 'pic mon', style: `--s:${size}px` });
  const f = atlas?.frames[`${m?.sprite}/walk/0`];
  if (!artOk || !atlas || !f) {
    box.append(fallback(m ? m.name.slice(0, 1) : '?', 'mon-txt'));
    return box;
  }
  const k = Math.min(size / f.w, size / f.h);
  const crop = el('div', { class: 'mon-crop' });
  crop.style.width = `${f.w * k}px`;
  crop.style.height = `${f.h * k}px`;
  crop.style.backgroundImage = `url(${ART_BASE}monsters.png)`;
  crop.style.backgroundSize = `${atlas.w * k}px ${atlas.h * k}px`;
  crop.style.backgroundPosition = `${-f.x * k}px ${-f.y * k}px`;
  box.append(crop);
  return box;
}
