/**
 * 보드 지형 배치(붐힐마을 한 바퀴). Phaser 없이 '어느 칸에 무엇을 그릴지'만 정한다.
 *
 * 아래(남쪽)에서 위(북쪽)로: 바다와 항구 → 항구 마을 → 운하 → 분수 광장 → 꽃밭과 풍차 → 서쪽 숲 → 놀이 공원 앞.
 * 세계관(lore/20_places.md): 붐힐마을 남쪽은 바다·항구, 마을에는 운하와 분수·풍차, 서쪽은 숲, 북쪽에 놀이 공원.
 *
 * - 길 칸: 큰길은 찻길, 샛길은 흙길, 출발 줄은 항구의 나무 길, 운하를 건너는 칸은 나무 다리.
 * - 길이 아닌 칸: 구역마다 바닥과 장식. 키 큰 장식은 위 칸(길)을 조금 가릴 수 있어서,
 *   그리는 순서는 바닥 → 길 → 장식 → 칸 표시 → 말 이다(칸 표시와 말은 장식에 가리지 않음).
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

/** 운하가 흐르는 줄 */
const CANAL_ROW = 9;

/** 길이 아닌 칸 바닥: 구역별 */
function groundAt(b: Board, x: number, y: number): string {
  if (y >= b.rows) return y === b.rows ? 'sea_edge' : 'sea';
  if (y === CANAL_ROW) return (x & 1) ? 'canal1' : 'canal0';
  if (y <= 1) return ((x + y) & 1) ? 'meadow1' : 'lawn1';
  if (y <= 3) return ((x * 3 + y) % 4 === 0) ? 'lawn1' : 'lawn0';
  return ((x + y) & 1) ? 'grass1' : 'grass0';
}

/** 갈림길에서 갈라진 샛길 칸(본길이 아닌 쪽) */
function sidePath(b: Board): Set<number> {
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
function roadPiece(b: Board, t: Tile, side: Set<number>, links: Tile[]): string {
  if (side.has(t.id)) return 'dirt';
  if (t.y === b.rows - 1) return 'plank_h';
  const flat = links.every((u) => u.y === t.y);
  const tall = links.every((u) => u.x === t.x);
  if (t.y === CANAL_ROW) return 'plank_v';
  if (flat && links.length) return 'road_h';
  if (tall && links.length) return 'road_v';
  return 'road_x';
}

/** 칸 단위 범위(화면 가장자리 바깥 조금까지) 안의 지형 */
export function villageLayout(b: Board, view: { x0: number; x1: number; y0: number; y1: number }): VillageLayout {
  const at = new Map(b.tiles.map((t) => [`${t.x},${t.y}`, t]));
  const side = sidePath(b);
  const prev = b.tiles.map((): Tile[] => []);
  for (const t of b.tiles) for (const n of t.next) prev[n].push(t);

  const ground: GroundCell[] = [];
  for (let y = view.y0; y <= view.y1; y++) {
    for (let x = view.x0; x <= view.x1; x++) {
      const t = at.get(`${x},${y}`);
      if (!t) { ground.push({ x, y, piece: groundAt(b, x, y) }); continue; }
      const links = [...t.next.map((n) => b.tiles[n]), ...prev[t.id]];
      ground.push({ x, y, piece: roadPiece(b, t, side, links) });
    }
  }

  const deco: DecoPlace[] = [];
  const put = (piece: string, fx: number, fy: number, wc: number, flip = false) => deco.push({ piece, fx, fy, wc, flip });
  /** 줄 y 의 칸 x 에 한 칸짜리 장식 */
  const cellDeco = (y: number, xs: [number, string, number?][]) => {
    for (const [x, piece, wc] of xs) if (!at.has(`${x},${y}`)) put(piece, x + 0.5, y + 0.97, wc ?? 0.82);
  };

  // 바다: 항구 앞 배
  put('ship_blue', 1.6, b.rows + 0.95, 0.72);
  put('ship_red', 6.8, b.rows + 0.9, 0.72, true);

  // 11줄 항구 마을: 집과 짐 상자
  cellDeco(11, [[0, 'house_red', 0.86], [1, 'tree'], [2, 'house_yellow', 0.86], [3, 'crate', 0.78], [4, 'house_blue', 0.86], [5, 'house_red', 0.86], [6, 'crate', 0.78], [7, 'herb']]);

  // 9줄 운하: 바닥만(물길). 길과 만나는 칸은 나무 다리

  // 7줄 분수 광장(왼쪽 네 칸)
  cellDeco(7, [[0, 'flower_red', 0.78], [3, 'flower_yellow', 0.78]]);
  put('fountain', 2.0, 7.98, 1.55);

  // 5줄 꽃밭과 풍차
  put('fence_white', 2.0, 5.92, 1.9);
  cellDeco(5, [[3, 'flower_red', 0.78], [4, 'herb'], [5, 'flower_yellow', 0.78]]);
  put('windmill', 6.5, 5.98, 1.12);
  put('fence_wood', 8.0, 5.92, 1.9);

  // 3줄 서쪽 숲
  cellDeco(3, [[0, 'tree'], [1, 'mushroom_blue', 0.8], [3, 'mushroom_red', 0.8]]);
  put('bigtree', 2.5, 3.98, 1.25);

  // 1줄 놀이 공원 앞
  cellDeco(1, [[2, 'flower_yellow', 0.78], [3, 'herb'], [5, 'mushroom_red', 0.8], [6, 'flower_red', 0.78], [8, 'herb']]);
  put('roundtree', 1.5, 1.98, 1.2);
  put('bigtree2', 4.5, 1.98, 1.2);
  put('tree', 7.5, 1.97, 0.82);

  // 보드 위쪽 가장자리: 울타리와 큰 나무
  for (let x = view.x0; x <= view.x1 + 1; x += 2) put('fence_white', x + 0.5, -0.06, 1.9);
  for (const x of [view.x0 + 0.5, 3, 6, view.x1 + 0.5]) put(x % 2 ? 'roundtree' : 'bigtree', x, -0.9, 1.4);

  // 왼쪽·오른쪽 가장자리(화면이 넓으면 여러 줄): 나무와 덤불로 채운다
  for (let x = view.x0; x <= view.x1; x++) {
    if (x >= 0 && x < b.cols) continue;
    for (let y = 0; y < b.rows; y++) {
      if (y === CANAL_ROW) continue;
      const k = (x * 5 + y * 3) & 3;
      if (y <= 3) put(k < 2 ? 'bigtree' : 'roundtree', x + 0.5, y + 0.97, 1.15, k === 1);
      else put(k === 0 ? 'herb' : 'tree', x + 0.5, y + 0.97, 0.85);
    }
  }
  return { ground, deco };
}
