/**
 * 보드 지형 배치(붐힐마을 한 바퀴). Phaser 없이 '어느 칸에 무엇을 그릴지'만 정한다.
 *
 * 아래(남쪽)에서 위(북쪽)로 길이 굽이굽이 올라간다:
 *   바다와 항구(출발) → 항구 마을 → 운하(나무 다리) → 분수 광장과 풍차 꽃밭 → 숲 → 놀이 공원 앞 정원(골).
 * 세계관(lore/20_places.md): 붐힐마을 남쪽은 바다·항구, 마을에는 운하와 분수·풍차, 서쪽은 숲, 북쪽에 놀이 공원.
 *
 * - 길 칸: 큰길은 찻길, 샛길은 흙길, 출발 줄은 항구의 나무 길, 운하를 건너는 칸은 나무 다리.
 *   그 위에 BoardScene 이 칸마다 도톰한 발판을 올린다.
 * - 길이 아닌 칸: 구역마다 바닥과 장식. 키 큰 장식은 위 칸을 조금 가릴 수 있어서,
 *   그리는 순서는 바닥 → 길 → 장식 → 발판·칸 표시 → 말 이다(발판과 말은 장식에 가리지 않음).
 * 그림 이름은 public/boomhill/map.json 의 pieces(scripts/boomhill/build_assets.py MAP).
 */
import type { Board, Tile } from '../shared/data.ts';

export interface MapPieceInfo {
  w: number;
  h: number;
  frames: number;
  anim?: { frames: number[]; frame_ms: number[] };
}

export interface GroundCell { x: number; y: number; piece: string }
/** 장식: 발 위치(fx = 칸 단위 가로 가운데, fy = 칸 단위 바닥)와 너비(칸 단위) */
export interface DecoPlace { piece: string; fx: number; fy: number; wc: number; flip?: boolean }
export interface VillageLayout { ground: GroundCell[]; deco: DecoPlace[] }

/** 운하가 흐르는 줄(길은 이 줄을 한 칸에서만 세로로 건넌다) */
export const CANAL_ROW = 21;
/** 항구의 나무 길(출발 줄) */
export const HARBOR_ROW = 27;
/** 바닷가(이 줄부터 아래는 바다) */
export const SHORE_ROW = 28;
/** 판 바깥으로 더 그리는 칸 수(카메라가 끝까지 가도 빈 곳이 보이지 않게) */
export const WORLD_MARGIN = { x: 3, y: 2 } as const;

/** 그릴 세계 전체(칸 단위) */
export function worldView(b: Board): { x0: number; x1: number; y0: number; y1: number } {
  return { x0: -WORLD_MARGIN.x, x1: b.cols - 1 + WORLD_MARGIN.x, y0: -WORLD_MARGIN.y, y1: b.rows - 1 + WORLD_MARGIN.y };
}

/** 바다로 나간 나무 부두 */
const PIERS: [number, number][] = [[8, 28], [8, 29], [-1, 28], [-1, 29]];

/** 길이 아닌 칸 바닥: 구역별 */
function groundAt(x: number, y: number): string {
  if (PIERS.some(([px, py]) => px === x && py === y)) return 'plank_v';
  if (y >= SHORE_ROW) return y === SHORE_ROW ? 'sea_edge' : 'sea';
  if (y === HARBOR_ROW) return 'plank_h';
  if (y === CANAL_ROW) return (x & 1) ? 'canal1' : 'canal0';
  if (y >= 22) return ((x + y) & 1) ? 'grass1' : 'grass0'; // 항구 마을
  if (y >= 14) return ((x * 3 + y) % 5 === 0) ? 'meadow0' : ((x + y) & 1) ? 'lawn1' : 'lawn0'; // 광장과 꽃밭
  if (y >= 6) return ((x * 3 + y) % 4 === 0) ? 'lawn1' : 'lawn0'; // 숲
  return ((x + y) & 1) ? 'meadow1' : 'lawn1'; // 놀이 공원 앞 정원
}

/** 갈림길에서 갈라진 샛길 칸(본길이 아닌 쪽) */
export function sidePath(b: Board): Set<number> {
  const preds = b.tiles.map(() => 0);
  for (const t of b.tiles) for (const n of t.next) preds[n]++;
  const side = new Set<number>();
  for (const fork of b.tiles.filter((t) => t.next.length > 1)) {
    for (const start of fork.next.slice(1)) {
      let id = start;
      while (preds[id] < 2 && !side.has(id)) {
        side.add(id);
        const t = b.tiles[id];
        if (t.next.length !== 1) break;
        id = t.next[0];
      }
    }
  }
  return side;
}

/** 길 칸 바닥 */
function roadPiece(t: Tile, side: Set<number>, links: Tile[]): string {
  if (side.has(t.id)) return 'dirt';
  if (t.y === HARBOR_ROW) return 'plank_h';
  if (t.y === CANAL_ROW) return 'plank_v';
  const flat = links.every((u) => u.y === t.y);
  const tall = links.every((u) => u.x === t.x);
  if (flat && links.length) return 'road_h';
  if (tall && links.length) return 'road_v';
  return 'road_x';
}

type Cell = [x: number, piece: string];

/** 여러 칸짜리 장식: [그림, fx, fy, wc, 뒤집기]. 길 칸을 밟지 않게 놓는다(tests/village-map.test.ts) */
const BIG_DECO: [string, number, number, number, boolean?][] = [
  // 바다의 배
  ['ship_blue', 3.2, 30.5, 1.7],
  ['ship_red', 9.9, 30.0, 1.7, true],
  ['ship_blue', -2.3, 31.4, 1.7, true],
  ['ship_red', 12.2, 31.6, 1.7],
  // 분수 광장과 풍차 꽃밭
  ['fountain', 7.5, 20.97, 1.75],
  ['windmill', 2.5, 17.97, 1.5],
  ['windmill', 12.0, 13.97, 1.4],
  // 숲의 큰 나무(둘째 갈림길 고리 안쪽에 둥근 나무)
  ['bigtree', 8.0, 12.0, 1.6],
  ['roundtree', 10.9, 12.97, 1.5],
  ['bigtree2', 11.6, 10.98, 1.5],
  ['bigtree2', 0.9, 10.0, 1.4],
  ['roundtree', -1.6, 8.98, 1.5],
  ['roundtree', 7.0, 8.98, 1.3],
  ['bigtree', 12.2, 7.98, 1.5, true],
  // 놀이 공원 앞 정원
  ['roundtree', 6.5, 4.97, 1.25],
  ['fence_white', 5.0, 3.95, 1.6],
  ['fence_white', 7.0, 3.95, 1.6],
  ['fence_wood', 11.0, 5.95, 1.9],
  ['windmill', 11.5, 3.97, 1.35],
];

/** 줄마다 한 칸짜리 장식(길 칸이나 큰 장식 자리는 건너뛴다) */
const ROW_DECO: Record<number, Cell[]> = {
  // 항구 나무 길: 짐 상자
  27: [[-2, 'crate'], [-1, 'crate'], [7, 'crate'], [9, 'crate'], [10, 'crate'], [12, 'crate']],
  // 항구 마을
  26: [[-2, 'house_yellow'], [0, 'house_red'], [1, 'tree'], [3, 'house_blue'], [4, 'crate'], [8, 'house_red'], [9, 'house_yellow'], [10, 'tree'], [11, 'house_blue'], [12, 'herb']],
  25: [[-2, 'tree'], [3, 'flower_yellow'], [9, 'flower_red'], [11, 'tree']],
  24: [[-1, 'house_blue'], [0, 'house_red'], [1, 'tree'], [3, 'house_yellow'], [4, 'house_red'], [5, 'herb'], [9, 'house_blue'], [10, 'house_yellow'], [12, 'tree']],
  23: [[-2, 'tree'], [0, 'herb'], [9, 'house_red'], [10, 'crate'], [12, 'herb']],
  22: [[-2, 'house_red'], [0, 'tree'], [4, 'house_blue'], [5, 'house_red'], [7, 'house_yellow'], [8, 'tree'], [10, 'herb'], [12, 'tree']],
  // 분수 광장
  20: [[0, 'flower_red'], [5, 'flower_yellow'], [10, 'flower_red'], [12, 'tree']],
  19: [[0, 'herb'], [5, 'herb'], [10, 'herb'], [11, 'tree']],
  18: [[-1, 'tree'], [1, 'tree'], [2, 'herb'], [11, 'flower_yellow']],
  // 풍차 꽃밭(첫 갈림길 고리 안쪽은 꽃)
  17: [[0, 'herb'], [4, 'flower_yellow'], [7, 'flower_red'], [8, 'flower_yellow'], [10, 'herb']],
  16: [[-1, 'flower_yellow'], [4, 'flower_red'], [5, 'flower_yellow'], [11, 'tree']],
  15: [[0, 'flower_red'], [1, 'mushroom_blue'], [4, 'herb'], [5, 'flower_red'], [7, 'flower_yellow'], [11, 'herb']],
  // 숲
  13: [[0, 'tree'], [1, 'mushroom_red'], [5, 'herb'], [6, 'tree'], [7, 'mushroom_blue'], [8, 'tree']],
  12: [[0, 'herb'], [1, 'stump'], [2, 'tree'], [6, 'mushroom_red']],
  11: [[0, 'tree'], [2, 'mushroom_blue'], [3, 'tree']],
  10: [[2, 'mushroom_blue'], [3, 'mushroom_red'], [4, 'tree']],
  9: [[2, 'herb'], [3, 'stump'], [10, 'tree']],
  8: [[2, 'tree'], [3, 'mushroom_red'], [10, 'mushroom_blue']],
  7: [[0, 'herb'], [3, 'tree'], [4, 'stump']],
  6: [[0, 'tree'], [3, 'herb'], [4, 'mushroom_red'], [5, 'flower_yellow'], [6, 'stump'], [10, 'tree']],
  // 놀이 공원 앞 정원(골 앞 고리 안쪽은 꽃밭)
  4: [[0, 'tree'], [3, 'flower_red'], [4, 'flower_yellow'], [8, 'flower_yellow'], [9, 'flower_red']],
  3: [[0, 'herb'], [3, 'mushroom_blue'], [8, 'herb'], [9, 'tree']],
  2: [[0, 'flower_yellow']],
  1: [[11, 'tree']],
};

/** 한 칸짜리 장식의 너비(칸 단위) */
function cellWidth(piece: string): number {
  if (piece.startsWith('house')) return 0.9;
  if (piece === 'crate') return 0.78;
  if (piece.startsWith('flower') || piece.startsWith('mushroom')) return 0.74;
  return 0.84;
}

/** 장식이 바닥에 닿는 칸들(가로) */
export function footprint(d: DecoPlace): [number, number][] {
  const y = Math.floor(d.fy - 0.05);
  const x0 = Math.floor(d.fx - d.wc / 2 + 0.1);
  const x1 = Math.floor(d.fx + d.wc / 2 - 0.1);
  const out: [number, number][] = [];
  for (let x = x0; x <= x1; x++) out.push([x, y]);
  return out;
}

/** 칸 단위 범위(그릴 세계 전체) 안의 지형 */
export function villageLayout(b: Board, view: { x0: number; x1: number; y0: number; y1: number }): VillageLayout {
  const at = new Map(b.tiles.map((t) => [`${t.x},${t.y}`, t]));
  const side = sidePath(b);
  const prev = b.tiles.map((): Tile[] => []);
  for (const t of b.tiles) for (const n of t.next) prev[n].push(t);

  const ground: GroundCell[] = [];
  for (let y = view.y0; y <= view.y1; y++) {
    for (let x = view.x0; x <= view.x1; x++) {
      const t = at.get(`${x},${y}`);
      if (!t) { ground.push({ x, y, piece: groundAt(x, y) }); continue; }
      const links = [...t.next.map((n) => b.tiles[n]), ...prev[t.id]];
      ground.push({ x, y, piece: roadPiece(t, side, links) });
    }
  }

  const deco: DecoPlace[] = [];
  const taken = new Set<string>();
  const put = (piece: string, fx: number, fy: number, wc: number, flip = false) => {
    const d = { piece, fx, fy, wc, flip };
    deco.push(d);
    // 큰 장식은 발 줄과 그 위 줄을 차지한다
    for (const [x, y] of footprint(d)) { taken.add(`${x},${y}`); if (wc > 1) taken.add(`${x},${y - 1}`); }
  };
  for (const [piece, fx, fy, wc, flip] of BIG_DECO) put(piece, fx, fy, wc, flip);
  for (const [y, cells] of Object.entries(ROW_DECO)) {
    for (const [x, piece] of cells) {
      const k = `${x},${y}`;
      if (at.has(k) || taken.has(k)) continue;
      put(piece, x + 0.5, Number(y) + 0.97, cellWidth(piece));
    }
  }

  // 위쪽 가장자리: 놀이 공원 울타리(골 앞은 비운다)와 큰 나무
  for (let x = view.x0; x <= 7; x += 2) put('fence_white', x + 0.5, 1.95, 1.9);
  for (let x = view.x0; x <= view.x1; x += 2) {
    put(((x >> 1) & 1) ? 'roundtree' : 'bigtree', x + 0.6, 0.98, 1.5, (x & 2) === 0);
    put(((x >> 1) & 1) ? 'bigtree2' : 'roundtree', x + 1.5, -0.2, 1.6);
  }

  // 왼쪽·오른쪽 바깥: 바다와 마을 위쪽은 나무·덤불·꽃으로 채운다
  for (let x = view.x0; x <= view.x1; x++) {
    if (x >= -1 && x <= b.cols) continue;
    for (let y = 2; y <= 20; y++) {
      // 바깥은 한 칸 걸러 심어 너무 빽빽하지 않게
      if (taken.has(`${x},${y}`) || ((x + y) & 1)) continue;
      const k = (x * 5 + y * 3) & 3;
      const piece = y <= 13 ? ['tree', 'tree', 'herb', 'mushroom_red'][k] : ['tree', 'herb', 'flower_red', 'flower_yellow'][k];
      put(piece, x + 0.5, y + 0.97, cellWidth(piece));
    }
  }
  return { ground, deco };
}
