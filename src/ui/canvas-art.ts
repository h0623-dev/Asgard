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
  /** 지형·블록(풀밭, 깨지는 상자 등). 뽑기 연출이 쓴다 */
  tiles?: Record<string, SpriteMeta>;
  /** 색 번호(theme.ts SEAT_COLORS)마다 팀 색 [r, g, b]. null = 원본 그대로(빨강) */
  team_tint?: (number[] | null)[];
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

const sheets = new Map<string, Promise<Sheet | null>>();
/**
 * 캐릭터 그림. 처음 한 번 만든다. 없으면 null
 * - seat 를 주지 않으면 저마다의 색(kit.json char_color, 로비 마당·꾸미기 미리 보기)
 * - seat(색 번호, theme.ts SEAT_COLORS)를 주면 그 자리 색(kit.json team_tint, 판과 같은 색. 0번은 원본 빨강)
 */
export function charSheet(id: CharId, seat?: number): Promise<Sheet | null> {
  const key = `${id}|${seat ?? 'own'}`;
  let p = sheets.get(key);
  if (!p) {
    p = (async () => {
      const kit = await loadKit();
      const meta = kit.characters[id];
      if (!meta) return null;
      const img = await loadImage(ART_BASE + 'kit/' + meta.file);
      const tint = seat === undefined ? kit.char_color?.[id] : kit.team_tint?.[seat];
      if (!tint || !meta.team) return img;
      try {
        return recolor(img, await loadImage(ART_BASE + 'kit/' + meta.team), tint);
      } catch {
        return img;
      }
    })().catch(() => null);
    sheets.set(key, p);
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

export type Dressed = { sheet: Sheet; meta: SpriteMeta };
const dressed = new Map<string, Promise<Dressed | null>>();
/** 다 만든 차림(그릴 때 기다리지 않고 바로 쓰려고) */
const dressedDone = new Map<string, Dressed | null>();
/**
 * 장식을 입힌 캐릭터 그림. 장식이 없거나 꾸미기 그림이 없는 예전 에셋이면 입히지 않은 그림.
 * seat: charSheet 와 같다(주지 않으면 저마다의 색). 같은 차림은 한 번만 만든다
 */
export function dressedChar(id: CharId, wear: CharWear | undefined, seat?: number): Promise<Dressed | null> {
  const key = `${id}|${seat ?? 'own'}|${wearKey(wear)}`;
  let p = dressed.get(key);
  if (!p) {
    p = (async () => {
      const [kit, sheet, parts] = await Promise.all([loadKit(), charSheet(id, seat), wearArt(wear)]);
      const meta = kit.characters[id];
      if (!sheet || !meta) return null;
      if (!parts.length) return { sheet, meta };
      const d = dressSheet(sheet, meta, parts);
      return { sheet: d.sheet, meta: { ...meta, ...d.meta } };
    })().catch(() => null);
    p.then((x) => dressedDone.set(key, x), () => {});
    dressed.set(key, p);
  }
  return p;
}

/** 그림 한 프레임에서 그려진(투명하지 않은) 부분 */
function opaqueBox(sheet: Sheet, m: SpriteMeta, f: number): Rect {
  const c = document.createElement('canvas');
  c.width = m.frame_w;
  c.height = m.frame_h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(sheet, (f % m.columns) * m.frame_w, Math.floor(f / m.columns) * m.frame_h, m.frame_w, m.frame_h, 0, 0, m.frame_w, m.frame_h);
  const d = g.getImageData(0, 0, m.frame_w, m.frame_h).data;
  let x0 = m.frame_w, y0 = m.frame_h, x1 = -1, y1 = -1;
  for (let y = 0; y < m.frame_h; y++) {
    for (let x = 0; x < m.frame_w; x++) {
      if (d[(y * m.frame_w + x) * 4 + 3] < 16) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? { x: 0, y: 0, w: m.frame_w, h: m.frame_h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * 장식을 입고 서 있는 캐릭터(정면, 숨쉬기)를 그린 캔버스(방 자리 칸).
 * 칸(size × size, 그림 px)에 맞게 줄이고(키우지는 않는다) 발을 아래에 맞춘다. 그림이 없으면 onFail.
 * 화면에서 빠지면 멈춘다
 */
export function standingChar(id: CharId, wear: CharWear | undefined, seat: number | undefined, onFail: () => void, size = 84): HTMLCanvasElement {
  const Z = 2; // 선명하게: 캔버스는 그림 px 의 2배
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * Z;
  canvas.className = 'stand-char';
  const g = canvas.getContext('2d');
  const start = performance.now();
  const run = (art: Dressed | null) => {
    if (!art || !g) { onFail(); return; }
    const m = art.meta;
    const a = m.animations.idle_down;
    const box = opaqueBox(art.sheet, m, a?.frames[0] ?? 0);
    const s = Math.min(1, (size - 4) / box.w, (size - 4) / box.h) * Z;
    const ox = size * Z / 2 - (box.x + box.w / 2) * s;
    const oy = (size - 2) * Z - (box.y + box.h) * s;
    let seen = false;
    let last = -1;
    const draw = (now: number) => {
      if (canvas.isConnected) seen = true;
      else if (seen || now - start > 3000) return;
      const f = a ? frameAt(a, now - start) : 0;
      if (f !== last) {
        last = f;
        g.clearRect(0, 0, canvas.width, canvas.height);
        g.imageSmoothingEnabled = false;
        g.drawImage(art.sheet, (f % m.columns) * m.frame_w, Math.floor(f / m.columns) * m.frame_h, m.frame_w, m.frame_h, ox, oy, m.frame_w * s, m.frame_h * s);
      }
      requestAnimationFrame(draw);
    };
    draw(start);
  };
  const key = `${id}|${seat ?? 'own'}|${wearKey(wear)}`;
  if (dressedDone.has(key)) run(dressedDone.get(key) ?? null);
  else void dressedChar(id, wear, seat).then(run);
  return canvas;
}
