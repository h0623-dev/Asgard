/**
 * canvas 2D 로 붐힐 그림을 그리는 화면(시작 화면, 로비 마당)이 함께 쓰는 것.
 * - 키트(kit.json)·지형(map)·연출(fx) 아틀라스를 한 번만 받는다
 * - 캐릭터 그림은 저마다의 색(kit.json char_color)으로 칠해 한 번만 만든다
 * - 시작 화면에서 미리 받아 두면 로비 마당과 얼굴 그림이 바로 뜬다(preloadArt)
 * Phaser 를 쓰지 않는다(로비와 시작 화면을 가볍게).
 */
import { ART_BASE } from '../config.ts';
import { CHAR_IDS, type CharId } from '../shared/data.ts';
import type { CharWear } from '../shared/deco.ts';
import { dressSheet, wearArt, wearKey } from './dress.ts';
import { recolor } from './recolor.ts';

export const CELL = 40;

export interface Anim { frames: number[]; frame_ms: number[]; loop: boolean }
export interface SpriteMeta {
  file: string;
  team?: string;
  frame_w: number;
  frame_h: number;
  columns: number;
  offset: { x: number; y: number };
  animations: Record<string, Anim>;
  /** 서 있을 때 발바닥이 칸 아래쪽보다 몇 px 위에 있는지(예전 에셋은 없음: 6) */
  sole?: number;
}
export interface KitJson {
  characters: Record<string, SpriteMeta>;
  effects?: Record<string, SpriteMeta>;
  char_color?: Record<string, number[] | null>;
}
export interface Rect { x: number; y: number; w: number; h: number }
/** 지형·연출 아틀라스 조각: 크기와(움직이면) 프레임 순서 */
export interface PieceInfo { w: number; h: number; frames: number; anim?: { frames: number[]; frame_ms: number[] } }
export interface Atlas { img: HTMLImageElement; frames: Record<string, { frame: Rect }>; pieces: Record<string, PieceInfo> }
export type Sheet = HTMLImageElement | HTMLCanvasElement;

export const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(src));
  img.src = src;
});

export const fetchJson = async <T>(src: string): Promise<T> => {
  const res = await fetch(src);
  if (!res.ok) throw new Error(src);
  return res.json() as Promise<T>;
};

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** 애니메이션에서 t(ms) 때의 프레임 번호 */
export function frameAt(a: Anim, t: number): number {
  const total = a.frame_ms.reduce((s, m) => s + m, 0) || 1;
  let left = a.loop ? t % total : Math.min(t, total - 1);
  for (let i = 0; i < a.frames.length; i++) {
    left -= a.frame_ms[i] ?? 100;
    if (left < 0) return a.frames[i];
  }
  return a.frames[a.frames.length - 1];
}

/** 받다가 실패하면 다음에 다시 받을 수 있게 캐시를 비운다 */
function once<T>(make: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => {
    p ??= make().catch((err: unknown) => { p = null; throw err; });
    return p;
  };
}

export const loadKit = once(() => fetchJson<KitJson>(ART_BASE + 'kit.json'));

const atlases = new Map<string, () => Promise<Atlas>>();
/** 지형(map)·연출(fx) 아틀라스. 예전 에셋에는 없을 수 있다(그때는 실패) */
export function loadAtlas(name: 'map' | 'fx'): Promise<Atlas> {
  let get = atlases.get(name);
  if (!get) {
    get = once(async () => {
      const [json, img] = await Promise.all([
        fetchJson<{ frames: Atlas['frames']; pieces?: Atlas['pieces'] }>(`${ART_BASE}${name}.json`),
        loadImage(`${ART_BASE}${name}.png`),
      ]);
      return { img, frames: json.frames, pieces: json.pieces ?? {} };
    });
    atlases.set(name, get);
  }
  return get();
}

/** 아틀라스 조각의 t(ms) 때 프레임 이름(움직이지 않는 조각은 :0) */
export function pieceFrame(atlas: Atlas, name: string, t: number): { frame: Rect } | undefined {
  const p = atlas.pieces[name];
  let i = 0;
  if (p?.anim) i = frameAt({ frames: p.anim.frames, frame_ms: p.anim.frame_ms, loop: true }, t);
  return atlas.frames[`${name}:${i}`] ?? atlas.frames[`${name}:0`];
}

const sheets = new Map<CharId, Promise<Sheet | null>>();
/** 캐릭터 그림(저마다의 색으로 칠한 것). 처음 한 번 만든다. 없으면 null */
export function charSheet(id: CharId): Promise<Sheet | null> {
  let p = sheets.get(id);
  if (!p) {
    p = (async () => {
      const kit = await loadKit();
      const meta = kit.characters[id];
      if (!meta) return null;
      const img = await loadImage(ART_BASE + 'kit/' + meta.file);
      const tint = kit.char_color?.[id];
      if (!tint || !meta.team) return img;
      try {
        return recolor(img, await loadImage(ART_BASE + 'kit/' + meta.team), tint);
      } catch {
        return img;
      }
    })().catch(() => null);
    sheets.set(id, p);
  }
  return p;
}

const effects = new Map<string, Promise<Sheet | null>>();
/** 키트 연출 그림(물풍선 등). 없으면 null */
export function effectSheet(name: string): Promise<Sheet | null> {
  let p = effects.get(name);
  if (!p) {
    p = loadKit()
      .then((kit) => {
        const meta = kit.effects?.[name];
        return meta ? loadImage(ART_BASE + 'kit/' + meta.file) : null;
      })
      .catch(() => null);
    effects.set(name, p);
  }
  return p;
}

/**
 * 시작 화면에서 미리 받기: 키트, 지형·연출 아틀라스, 캐릭터 10명 그림(색칠까지), 물풍선, 로비 얼굴 그림.
 * 하나가 끝날 때마다 onProgress(끝난 수, 전체). 하나가 실패해도 나머지는 계속한다
 */
export async function preloadArt(onProgress: (done: number, total: number) => void): Promise<void> {
  const jobs: Promise<unknown>[] = [
    loadKit(), loadAtlas('map'), loadAtlas('fx'), effectSheet('balloon'),
    ...CHAR_IDS.map((id) => charSheet(id)),
    ...CHAR_IDS.map((id) => loadImage(`${ART_BASE}kit/portraits/${id}_own.png`)),
  ];
  let done = 0;
  onProgress(0, jobs.length);
  await Promise.all(jobs.map((j) => j.catch(() => null).then(() => onProgress(++done, jobs.length))));
}

const dressed = new Map<string, Promise<{ sheet: Sheet; meta: SpriteMeta } | null>>();
/**
 * 장식을 입힌 캐릭터 그림(저마다의 색). 장식이 없거나 꾸미기 그림이 없는 예전 에셋이면 입히지 않은 그림.
 * 같은 차림은 한 번만 만든다
 */
export function dressedChar(id: CharId, wear: CharWear | undefined): Promise<{ sheet: Sheet; meta: SpriteMeta } | null> {
  const key = `${id}|${wearKey(wear)}`;
  let p = dressed.get(key);
  if (!p) {
    p = (async () => {
      const [kit, sheet, parts] = await Promise.all([loadKit(), charSheet(id), wearArt(wear)]);
      const meta = kit.characters[id];
      if (!sheet || !meta) return null;
      if (!parts.length) return { sheet, meta };
      const d = dressSheet(sheet, meta, parts);
      return { sheet: d.sheet, meta: { ...meta, ...d.meta } };
    })().catch(() => null);
    dressed.set(key, p);
  }
  return p;
}
