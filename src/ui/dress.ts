/**
 * 꾸미기 그림(public/boomhill/deco.json, deco/): 캐릭터 그림에 장식(머리·등·손)을 입혀 새 그림을 만든다.
 * canvas 2D 만 쓰므로 로비(마당·꾸미기 화면)와 판(Phaser, src/game/art.ts teamChar)이 함께 쓴다.
 *
 * 장식 프레임의 (dx, dy)는 캐릭터가 선 칸의 왼쪽 위에서 본 위치(키트 offset 과 같은 기준)라 그대로 겹치면 맞는다.
 * 캐릭터 프레임마다 방향(걷기·서기)을 보고 그 방향 장식을 그린다. 갇힘·쓰러짐처럼 방향이 없는 동작에는 그리지 않는다.
 * 앞뒤: 머리는 늘 앞, 등은 뒤(뒤돌면 앞), 손은 앞(뒤돌면 뒤).
 */
import { ART_BASE } from '../config.ts';
import { DECO_PARTS, type CharWear, type DecoId, type DecoPart } from '../shared/deco.ts';
import { fetchJson, loadImage, type Anim, type Sheet } from './canvas-art.ts';

export type Dir = 'down' | 'up' | 'left' | 'right';
/** [시트 x, y, w, h, 칸 왼쪽 위에서 본 x, y] */
export type WearFrame = [number, number, number, number, number, number];
export interface WearInfo { file: string; part: DecoPart; dirs: Partial<Record<Dir, { frames: WearFrame[]; seq: number[]; ms: number[] }>> }
export interface BombInfo { file: string; frame_w: number; frame_h: number; columns: number; frame_count: number; offset: { x: number; y: number }; animations: Record<string, Anim> }
export interface PlateInfo { file: string; w: number; h: number }
/** 주사위: 그림은 deco/dice/{id}_{die|die_roll1~3}.png(src/ui/dice.ts DIE_CYCLE 과 같은 이름). from = 무늬를 가져온 물풍선 */
export interface DiceInfo { dir: string; from: string }
/** dice: 예전 에셋에는 없다 */
export interface DecoJson { wear: Record<string, WearInfo>; bomb: Record<string, BombInfo>; plate: Record<string, PlateInfo>; dice?: Record<string, DiceInfo> }

/** 입힐 그림 한 장(장식 정보와 시트) */
export interface WearArt { info: WearInfo; img: HTMLImageElement | HTMLCanvasElement }

/** 입힐 그림의 크기·기준(캐릭터 키트 메타의 필요한 부분) */
export interface DressMeta {
  frame_w: number;
  frame_h: number;
  columns: number;
  frame_count?: number;
  offset: { x: number; y: number };
  animations: Record<string, Anim>;
}

let decoJson: Promise<DecoJson | null> | null = null;
/** deco.json(예전 에셋에는 없다: null) */
export function loadDecoJson(): Promise<DecoJson | null> {
  decoJson ??= fetchJson<DecoJson>(ART_BASE + 'deco.json').catch(() => { decoJson = null; return null; });
  return decoJson;
}

/** 부위 순서대로 입은 장식 id */
export const wornIds = (wear: CharWear | undefined): DecoId[] => DECO_PARTS.map((p) => wear?.[p]).filter((x): x is DecoId => !!x);
/** 같은 차림이면 같은 키(그림을 다시 만들지 않게) */
export const wearKey = (wear: CharWear | undefined) => wornIds(wear).join('.');

const images = new Map<string, Promise<HTMLImageElement | null>>();
export function decoImage(file: string): Promise<HTMLImageElement | null> {
  let p = images.get(file);
  if (!p) {
    p = loadImage(ART_BASE + file).catch(() => { images.delete(file); return null; });
    images.set(file, p);
  }
  return p;
}

/** 입은 장식 그림 받기(받지 못한 것은 빼고) */
export async function wearArt(wear: CharWear | undefined): Promise<WearArt[]> {
  const ids = wornIds(wear);
  if (!ids.length) return [];
  const json = await loadDecoJson();
  if (!json) return [];
  const out = await Promise.all(ids.map(async (id): Promise<WearArt | null> => {
    const info = json.wear[id];
    const img = info ? await decoImage(info.file) : null;
    return info && img ? { info, img } : null;
  }));
  return out.filter((x): x is WearArt => !!x);
}

/** 그 방향일 때 캐릭터 뒤에 그리는지 */
export function behind(part: DecoPart, dir: Dir): boolean {
  if (part === 'back') return dir !== 'up';
  if (part === 'hand') return dir === 'up';
  return false;
}

/** 캐릭터 시트의 프레임 번호 → 방향과 동작 안에서 몇째인지(장식을 그리지 않는 프레임은 없음) */
function frameDirs(meta: DressMeta): Map<number, { dir: Dir; step: number }> {
  const out = new Map<number, { dir: Dir; step: number }>();
  const names = Object.keys(meta.animations).sort((a, b) => rank(a) - rank(b));
  for (const name of names) {
    const m = /^(?:walk|idle)_(down|up|left|right)$/.exec(name);
    const dir: Dir | null = m ? (m[1] as Dir) : name === 'hurrah' || name === 'release' ? 'down' : null;
    if (!dir) continue;
    meta.animations[name].frames.forEach((f, step) => { if (!out.has(f)) out.set(f, { dir, step }); });
  }
  return out;
}
/** 걷기를 먼저(서기 프레임은 걷기 첫 프레임과 같다) */
const rank = (name: string) => (name.startsWith('walk_') ? 0 : name.startsWith('idle_') ? 1 : 2);

/**
 * 캐릭터 시트에 장식을 입힌 새 시트. 장식이 프레임 밖으로 나가면 프레임을 넓히고 offset 을 맞춘다
 * (그림을 놓는 기준점·발 위치는 그대로라 부르는 쪽은 새 메타로 kitOrigin 만 다시 구하면 된다)
 */
export function dressSheet(src: Sheet, meta: DressMeta, parts: WearArt[]): { sheet: HTMLCanvasElement; meta: DressMeta } {
  const { frame_w: fw, frame_h: fh, columns: cols, offset } = meta;
  const count = meta.frame_count ?? cols * Math.floor(src.height / fh);
  const dirs = frameDirs(meta);
  const pick = (a: WearArt, dir: Dir, step: number): WearFrame | null => {
    const d = a.info.dirs[dir];
    if (!d?.seq.length) return null;
    return d.frames[d.seq[step % d.seq.length]] ?? null;
  };
  // 장식이 프레임 밖으로 나가는 만큼 넓힌다
  let l = 0, t = 0, r = fw, b = fh;
  for (const { dir, step } of dirs.values()) {
    for (const a of parts) {
      const f = pick(a, dir, step);
      if (!f) continue;
      const x = f[4] - offset.x, y = f[5] - offset.y;
      l = Math.min(l, x); t = Math.min(t, y); r = Math.max(r, x + f[2]); b = Math.max(b, y + f[3]);
    }
  }
  const nw = r - l, nh = b - t, padL = -l, padT = -t;
  const rows = Math.ceil(count / cols);
  const canvas = document.createElement('canvas');
  canvas.width = nw * cols;
  canvas.height = nh * rows;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  for (let i = 0; i < count; i++) {
    const ox = (i % cols) * nw, oy = Math.floor(i / cols) * nh;
    const at = dirs.get(i);
    const layer = (back: boolean) => {
      if (!at) return;
      for (const a of parts) {
        if (behind(a.info.part, at.dir) !== back) continue;
        const f = pick(a, at.dir, at.step);
        if (f) g.drawImage(a.img, f[0], f[1], f[2], f[3], ox + padL + f[4] - offset.x, oy + padT + f[5] - offset.y, f[2], f[3]);
      }
    };
    layer(true);
    g.drawImage(src, (i % cols) * fw, Math.floor(i / cols) * fh, fw, fh, ox + padL, oy + padT, fw, fh);
    layer(false);
  }
  return { sheet: canvas, meta: { ...meta, frame_w: nw, frame_h: nh, frame_count: count, offset: { x: offset.x - padL, y: offset.y - padT } } };
}
