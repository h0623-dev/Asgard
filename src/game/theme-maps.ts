/**
 * 붐힐마을 말고 다른 판들의 지형: 포레스트 · 해적선 · 팩토리 · 베거이 사막 · 아이스리온 랜드 · 버블돔 스타디움(1:1 대결).
 * village-map.ts 처럼 Phaser 없이 '어느 칸에 무엇을 그릴지'만 정하고, 그리는 순서와 규칙도 같다
 * (바닥 → 길 → 장식 → 발판·칸 표시 → 말, 장식은 길 칸을 밟지 않는다 — tests/theme-maps.test.ts).
 *
 * 판마다 정하는 것:
 *  - 바닥: 구역별(해적선은 두 배의 갑판과 바다, 포레스트는 풀밭과 시냇물, 아이스리온 랜드는 얼음판과 언 호수)
 *  - 길 바닥: 발판 아래로 조금 보인다(해적선 바다 위는 나무 다리, 포레스트 시냇물 위는 나무 다리)
 *  - 큰 장식: 손으로 놓는다(돛대, 신전 터, 기계, 트럭, 오아시스, 통나무집…)
 *  - 줄 장식: 줄마다 한 칸 장식(천막 마을, 눈사람 가족…)
 *  - 흩뿌림: 남은 빈칸마다 자리로 정해지는 값으로 고른다(늘 같은 모습)
 * 그림 이름은 public/boomhill/map.json 의 pieces(scripts/boomhill/build_assets.py MAP).
 */
import type { Board, Tile } from '../shared/data.ts';
import { footprint, sidePath, villageLayout, type DecoPlace, type GroundCell, type VillageLayout } from './village-map.ts';

export type View = { x0: number; x1: number; y0: number; y1: number };
type Big = [piece: string, fx: number, fy: number, wc: number, flip?: boolean];
type Cell = [x: number, piece: string];
type Dir = 'h' | 'v' | 'x';

interface Theme {
  /** 길이 아닌 칸 바닥 */
  ground(x: number, y: number, r: number): string;
  /** 길 칸 바닥(dir: 이어진 칸들이 가로로만 h, 세로로만 v, 꺾이면 x) */
  road(t: Tile, dir: Dir, side: boolean): string;
  /** 손으로 놓는 큰 장식 */
  big: Big[];
  /** 줄마다 한 칸 장식 */
  rows?: Record<number, Cell[]>;
  /** 바닥처럼 깔리는 움직이는 장식(컨베이어): 칸을 꽉 채운다 */
  belts?: [y: number, x0: number, x1: number, piece: string][];
  /** 컨베이어 위 짐(칸을 차지한 띠 위에 얹는다) */
  onBelt?: [x: number, y: number, piece: string][];
  /**
   * 빈칸 하나에 놓을 장식(없으면 null). r: 자리마다 정해진 0~1 값,
   * tallOk: 위 칸이 길이 아니라 키 큰 장식을 놓아도 된다, edge: 판 바깥(가장자리) 칸
   */
  scatter(x: number, y: number, r: number, tallOk: boolean, edge: boolean): string | null;
}

/** 자리마다 정해진 0~1 값 */
export function cellHash(x: number, y: number, salt = 0): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

/** 한 칸 장식 너비(칸 단위). 1.2 보다 작아야 한 칸에 들어간다 */
const WIDTH: Record<string, number> = {
  tree: 0.84, herb: 0.8, stump: 0.8, stump2: 0.86, plant0: 0.9, plant1: 0.86, plant2: 0.86, rock_moss: 0.86, rock_stone: 0.86,
  hedge: 0.9, hedge2: 0.9, apple_box: 0.8, mushroom_red: 0.74, mushroom_blue: 0.74, flower_red: 0.74, flower_yellow: 0.74,
  cargo: 0.8, cargo_gold: 0.8, barrel: 0.78, barrel_water: 0.78, chest_blue: 0.8, chest_red: 0.8, bollard: 0.7, metal_box: 0.8,
  lamp: 0.8, cabin_door: 0.92, cabin_round: 0.92, crate: 0.78,
  tank_blue: 0.8, tank_green: 0.8, box_blue: 0.82, box_sky: 0.82, paper_box: 0.78, cone: 0.7, arrow_green: 0.76, arrow_blue: 0.76,
  hazard: 0.92, steel_block: 0.92,
  cactus: 0.74, cactus2: 0.74, cactus_flower: 0.74, palm: 1.15, palm2: 1.15, tent_blue: 0.92, tent_orange: 0.92, tent_red: 0.92,
  hut_green: 0.92, hut_blue: 0.92, hut_olive: 0.92, desert_rock: 0.84, sand_brick: 0.86, desert_barrel: 0.84,
  pine: 0.9, snowman_blue: 0.84, snowman_orange: 0.84, snowman_green: 0.84, snowman_gray: 0.84, ice_block: 0.88, ice_block2: 0.88,
  bucket_red: 0.76, bucket_green: 0.76, logs: 0.86, stump_snow: 0.84,
};
const widthOf = (piece: string) => WIDTH[piece] ?? 0.84;
const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];
/** 구간 [0, …) 을 차례로 나눠 고른다: [[확률, 그림], …] */
function chance(r: number, table: [number, string][]): string | null {
  let acc = 0;
  for (const [p, piece] of table) { acc += p; if (r < acc) return piece; }
  return null;
}

// ── 포레스트: 풀밭 사이 흙길, 가운데 신전 터, 아래쪽에 시냇물과 샘 ──
const FOREST_STREAM = 23;
const forest: Theme = {
  ground: (x, y, r) => {
    if (y === FOREST_STREAM) return (x & 1) ? 'canal1' : 'canal0';
    return r < 0.06 ? 'meadow0' : r < 0.1 ? 'meadow1' : pick(['lawn0', 'lawn0', 'lawn2', 'lawn3', 'lawn1'], (r - 0.1) / 0.9);
  },
  road: (t) => (t.y === FOREST_STREAM ? 'plank_v' : 'dirt'),
  big: [
    ['temple', 5.0, 18.97, 4.0],
    ['well', 7.5, 26.97, 2.9],
    ['bigtree', 5.2, 5.97, 1.7],
    ['bigtree3', 2.0, 5.0, 1.7, true],
    ['bigtree2', 8.3, 9.97, 1.7],
    ['bigtree', 3.0, 12.97, 1.7, true],
    ['bigtree2', 8.0, 22.97, 1.7],
    ['bigtree3', 2.5, 22.97, 1.7],
    ['bigtree3', 9.2, 1.97, 1.7],
  ],
  rows: {
    16: [[2, 'flower_red'], [3, 'flower_yellow'], [7, 'flower_yellow'], [8, 'flower_red']],
    15: [[4, 'mushroom_red'], [6, 'mushroom_blue']],
    19: [[2, 'plant0'], [8, 'plant1']],
    27: [[3, 'apple_box'], [4, 'hedge'], [5, 'hedge2']],
  },
  scatter: (_x, y, r, tallOk, edge) => {
    if (y === FOREST_STREAM) return null;
    if (edge) return chance(r, [[0.3, 'tree'], [0.12, 'plant0'], [0.1, 'stump'], [0.1, 'mushroom_red'], [0.08, 'rock_moss']]);
    return chance(r, [
      [0.1, 'tree'], [0.06, 'plant0'], [0.05, 'plant1'], [0.04, 'plant2'], [0.04, 'mushroom_red'], [0.03, 'mushroom_blue'],
      [0.04, 'flower_red'], [0.03, 'flower_yellow'], [0.03, 'stump'], [0.03, 'stump2'], [0.03, 'rock_moss'], [0.02, 'rock_stone'],
      [tallOk ? 0.03 : 0, 'hedge'],
    ]);
  },
};

// ── 해적선: 왼쪽 배를 올라 위쪽 다리를 건너 오른쪽 배로. 두 배 사이와 바깥은 바다 ──
const PIRATE_DECKS: [number, number][] = [[-1, 4], [8, 13]];
const pirateDeck = (x: number, y: number) => y >= 3 && y <= 28 && PIRATE_DECKS.some(([a, b]) => x >= a && x <= b);
/** 짐칸 덮개(창살) 자리 */
const PIRATE_GRATES = new Set(['3,8', '4,8', '3,9', '4,9', '3,16', '4,16', '3,17', '4,17', '3,24', '4,24', '8,8', '9,8', '8,9', '9,9', '8,16', '9,16', '8,17', '9,17', '8,24', '9,24']);
const pirate: Theme = {
  ground: (x, y) => {
    if (pirateDeck(x, y)) {
      if (PIRATE_GRATES.has(`${x},${y}`)) return 'deck_grate';
      if ((x === 0 || x === 12) && (y === 5 || y === 18)) return 'deck_hatch';
      return (x & 1) ? 'deck1' : 'deck0';
    }
    return y === 29 && pirateDeck(x, 28) ? 'sea_edge' : 'sea';
  },
  road: (t) => (pirateDeck(t.x, t.y) ? 'deck_path' : 'plank_h'),
  big: [
    ['mast', 1.0, 14.97, 2.8],
    ['mast', 1.0, 22.97, 2.8],
    ['mast', 11.6, 14.97, 2.8, true],
    ['mast', 11.6, 22.97, 2.8, true],
    // 두 배 사이 물길과 바깥 바다의 작은 배
    ['ship_blue', 6.5, 13.0, 1.7],
    ['ship_red', 6.5, 21.5, 1.7, true],
    ['ship_blue', 6.4, 27.8, 1.6, true],
    ['ship_red', 1.5, 1.9, 1.7],
    ['ship_blue', 10.8, 1.6, 1.7, true],
    ['ship_red', 3.0, 31.3, 1.7],
    ['ship_blue', 10.0, 31.0, 1.7, true],
  ],
  rows: {
    3: [[-1, 'lamp'], [2, 'cargo'], [3, 'cargo_gold'], [10, 'cargo_gold'], [13, 'lamp']],
    28: [[-1, 'lamp'], [0, 'cabin_door'], [1, 'cabin_round'], [3, 'chest_blue'], [9, 'chest_red'], [11, 'cabin_round'], [12, 'cabin_door'], [13, 'lamp']],
    10: [[-1, 'lamp'], [13, 'lamp']],
    19: [[-1, 'lamp'], [13, 'lamp']],
  },
  scatter: (x, y, r, tallOk) => {
    if (!pirateDeck(x, y) || PIRATE_GRATES.has(`${x},${y}`)) return null;
    return chance(r, [
      [0.08, 'cargo'], [0.06, 'cargo_gold'], [0.06, 'barrel'], [0.04, 'barrel_water'], [0.03, 'chest_blue'], [0.03, 'chest_red'],
      [0.04, 'bollard'], [0.03, 'metal_box'],
    ]) ?? (tallOk && r > 0.97 ? 'lamp' : null);
  },
};

// ── 팩토리: 철판 바닥 위를 지그재그로. 컨베이어가 돌고 기계·탱크·트럭이 늘어선 물풍선 공장 ──
const factory: Theme = {
  ground: (x, y, r) => (r < 0.05 ? 'plate_vent' : r < 0.09 ? 'plate_x' : r < 0.2 ? 'plate_bolt' : ((x + y) & 1) ? 'plate1' : 'plate0'),
  road: () => 'plate_path',
  big: [
    ['machine_big', 3.0, 4.0, 4.0],
    ['machine', 9.5, 4.97, 3.0],
    ['truck_red', 11.0, 23.97, 1.9],
    ['truck_green', 11.0, 27.97, 1.9],
    ['pool', 1.5, 15.97, 2.0],
  ],
  belts: [
    [10, 4, 11, 'belt_r'],
    [18, 4, 11, 'belt_l'],
    [22, -3, 8, 'belt_r'],
    [1, 5, 14, 'belt_l'],
  ],
  onBelt: [[6, 10, 'paper_box'], [9, 10, 'box_sky'], [5, 18, 'paper_box'], [8, 18, 'box_blue'], [11, 18, 'paper_box'], [0, 22, 'paper_box'], [4, 22, 'box_blue'], [7, 22, 'paper_box'], [8, 1, 'paper_box'], [12, 1, 'box_sky']],
  rows: {
    6: [[4, 'tank_blue'], [5, 'tank_green'], [8, 'tank_blue'], [9, 'tank_green']],
    13: [[4, 'cone'], [5, 'hazard'], [6, 'hazard'], [7, 'hazard'], [8, 'cone']],
    15: [[7, 'arrow_green'], [8, 'arrow_blue']],
    21: [[1, 'tank_green'], [2, 'tank_blue'], [7, 'cone']],
  },
  scatter: (_x, _y, r, tallOk, edge) => {
    if (edge) return chance(r, [[0.08, 'steel_block'], [0.06, 'box_blue'], [0.04, 'paper_box'], [tallOk ? 0.03 : 0, 'tank_blue']]);
    return chance(r, [
      [0.05, 'box_blue'], [0.03, 'box_sky'], [0.04, 'paper_box'], [0.03, 'cone'], [tallOk ? 0.02 : 0, 'tank_blue'],
      [tallOk ? 0.015 : 0, 'tank_green'], [tallOk ? 0.015 : 0, 'arrow_green'], [0.02, 'hazard'], [0.02, 'steel_block'],
    ]);
  },
};

// ── 베거이 사막: 모래 언덕을 지그재그로 오른다. 오아시스 두 곳과 천막 마을 ──
const desert: Theme = {
  ground: (_x, _y, r) => (r < 0.15 ? 'sand1' : r < 0.27 ? 'sand2' : 'sand0'),
  road: () => 'sand_path',
  big: [
    ['oasis', 3.6, 10.0, 3.6],
    ['oasis', 4.0, 24.97, 3.4, true],
  ],
  rows: {
    2: [[6, 'hut_olive'], [7, 'hut_green'], [9, 'palm']],
    4: [[7, 'tent_red'], [9, 'tent_blue']],
    6: [[0, 'palm2']],
    10: [[0, 'palm'], [6, 'palm2']],
    14: [[6, 'tent_red'], [8, 'tent_blue']],
    16: [[5, 'tent_orange'], [7, 'tent_red'], [9, 'tent_blue']],
    18: [[7, 'hut_green'], [9, 'hut_blue']],
    21: [[0, 'palm']],
    25: [[0, 'palm2']],
    27: [[8, 'hut_green'], [9, 'hut_blue'], [10, 'hut_olive']],
    28: [[5, 'desert_barrel'], [7, 'tent_orange'], [9, 'tent_blue']],
  },
  scatter: (_x, _y, r, tallOk, edge) => chance(r, [
    [edge ? 0.1 : 0.07, 'cactus'], [0.05, 'cactus2'], [0.03, 'cactus_flower'], [0.05, 'desert_rock'], [0.03, 'sand_brick'],
    [tallOk ? 0.03 : 0, 'palm'], [0.02, 'desert_barrel'],
  ]),
};

// ── 아이스리온 랜드: 얼음판 위 나무 길. 언 호수 두 곳과 통나무집, 눈사람 가족 ──
const iceLake = (x: number, y: number) => (y >= 15 && y <= 17 && x >= 3 && x <= 9) || (y === 18 && x >= 6 && x <= 9) || (y >= 22 && y <= 24 && x >= 2 && x <= 7);
const ice: Theme = {
  ground: (x, y, r) => (iceLake(x, y) ? (r < 0.18 ? 'ice_floe' : ((x + y) & 1) ? 'icewater2' : 'icewater') : r < 0.45 ? 'ice1' : 'ice0'),
  road: (_t, dir) => (dir === 'v' ? 'plank_v' : 'plank_h'),
  big: [
    ['cabin', 5.0, 10.97, 3.6],
  ],
  rows: {
    2: [[5, 'snowman_blue'], [6, 'snowman_orange'], [8, 'snowman_green'], [9, 'snowman_gray']],
    11: [[1, 'logs'], [2, 'stump_snow']],
    19: [[6, 'snowman_orange'], [8, 'bucket_red']],
    25: [[2, 'snowman_green'], [3, 'bucket_green'], [5, 'snowman_blue']],
  },
  scatter: (x, y, r, tallOk, edge) => {
    if (iceLake(x, y)) return null;
    if (edge) return chance(r, [[tallOk ? 0.35 : 0, 'pine'], [0.08, 'ice_block'], [0.06, 'snowman_gray']]);
    return chance(r, [
      [tallOk ? 0.12 : 0, 'pine'], [0.03, 'snowman_blue'], [0.02, 'snowman_orange'], [0.05, 'ice_block'], [0.04, 'ice_block2'],
      [0.03, 'logs'], [0.03, 'stump_snow'], [0.02, 'bucket_red'],
    ]);
  },
};

// ── 버블돔 스타디움(1:1 대결): 항구 옆 둥근 경기장. 가운데 잔디 경기장과 물웅덩이, 아래는 부두와 바다 ──
/** 고리 길 안쪽 경기장(칸) */
const stadiumField = (x: number, y: number) => x >= 2 && x <= 6 && y >= 3 && y <= 9;
const STADIUM_QUAY = 11;
const STADIUM_SHORE = 12;
const stadium: Theme = {
  ground: (x, y, r) => {
    if (y >= STADIUM_SHORE) return y === STADIUM_SHORE ? 'sea_edge' : 'sea';
    if (y === STADIUM_QUAY) return (x & 1) ? 'deck1' : 'deck0';
    if (stadiumField(x, y)) return (y & 1) ? 'grass0' : 'grass1';
    return r < 0.06 ? 'meadow0' : r < 0.1 ? 'meadow1' : pick(['lawn0', 'lawn0', 'lawn2', 'lawn3'], (r - 0.1) / 0.9);
  },
  road: (_t, dir) => (dir === 'h' ? 'road_h' : dir === 'v' ? 'road_v' : 'road_x'),
  big: [
    ['well', 4.5, 6.97, 2.8],
    ['roundtree', -1.6, 0.97, 1.7],
    ['bigtree', 10.4, 0.97, 1.7, true],
    ['bigtree2', -1.8, 6.97, 1.7],
    ['roundtree', 10.6, 6.97, 1.7, true],
    ['ship_blue', 1.6, 13.97, 1.7],
    ['ship_red', 7.4, 14.6, 1.7, true],
  ],
  rows: {
    // 경기장 둘레 울타리(위)와 불빛
    1: [[-1, 'lamp'], [0, 'fence_white'], [1, 'fence_white'], [2, 'fence_white'], [3, 'flower_red'], [4, 'lamp'], [5, 'flower_yellow'],
      [6, 'fence_white'], [7, 'fence_white'], [8, 'fence_white'], [9, 'lamp']],
    3: [[2, 'lamp'], [6, 'lamp']],
    4: [[0, 'hedge'], [8, 'hedge2']],
    5: [[2, 'flower_red'], [6, 'flower_yellow']],
    9: [[2, 'lamp'], [3, 'flower_yellow'], [5, 'flower_red'], [6, 'lamp']],
    8: [[0, 'hedge2'], [8, 'hedge']],
    // 부두
    11: [[-2, 'cargo'], [-1, 'barrel'], [0, 'bollard'], [2, 'crate'], [4, 'bollard'], [6, 'barrel_water'], [8, 'bollard'], [9, 'cargo_gold'], [10, 'chest_red']],
  },
  scatter: (x, y, r, tallOk, edge) => {
    if (y >= STADIUM_SHORE || y === STADIUM_QUAY || stadiumField(x, y)) return null;
    if (edge) return chance(r, [[tallOk ? 0.3 : 0, 'tree'], [0.1, 'hedge'], [0.06, 'flower_red'], [0.06, 'flower_yellow'], [0.06, 'plant0']]);
    return chance(r, [[tallOk ? 0.08 : 0, 'tree'], [0.06, 'flower_red'], [0.05, 'flower_yellow'], [0.04, 'plant1']]);
  },
};

const THEMES: Record<string, Theme> = { forest, pirate, factory, desert, ice, stadium };

/** 이어진 칸들로 본 길 방향 */
function dirOf(t: Tile, links: Tile[]): Dir {
  if (links.length && links.every((u) => u.y === t.y)) return 'h';
  if (links.length && links.every((u) => u.x === t.x)) return 'v';
  return 'x';
}

/** 판 테마에 따라 지형 배치 */
export function themeLayout(b: Board, view: View, theme: Theme): VillageLayout {
  const at = new Map(b.tiles.map((t) => [`${t.x},${t.y}`, t]));
  const side = sidePath(b);
  const prev = b.tiles.map((): Tile[] => []);
  for (const t of b.tiles) for (const n of t.next) prev[n].push(t);

  const ground: GroundCell[] = [];
  for (let y = view.y0; y <= view.y1; y++) {
    for (let x = view.x0; x <= view.x1; x++) {
      const t = at.get(`${x},${y}`);
      if (!t) { ground.push({ x, y, piece: theme.ground(x, y, cellHash(x, y, 1)) }); continue; }
      const links = [...t.next.map((n) => b.tiles[n]), ...prev[t.id]];
      ground.push({ x, y, piece: theme.road(t, dirOf(t, links), side.has(t.id)) });
    }
  }

  const deco: DecoPlace[] = [];
  const taken = new Set<string>();
  const onPath = (d: DecoPlace) => footprint(d).some(([x, y]) => at.has(`${x},${y}`));
  /** 길을 밟는 장식은 놓지 않는다. mark: 자리를 차지(큰 장식은 발 줄과 그 위 줄) */
  const put = (piece: string, fx: number, fy: number, wc: number, flip = false, mark = true): boolean => {
    const d = { piece, fx, fy, wc, flip };
    if (onPath(d)) return false;
    deco.push(d);
    if (mark) for (const [x, y] of footprint(d)) { taken.add(`${x},${y}`); if (wc > 1) taken.add(`${x},${y - 1}`); }
    return true;
  };
  for (const [y, x0, x1, piece] of theme.belts ?? []) {
    for (let x = Math.max(x0, view.x0); x <= Math.min(x1, view.x1); x++) {
      if (!at.has(`${x},${y}`) && !taken.has(`${x},${y}`)) put(piece, x + 0.5, y + 1, 1);
    }
  }
  // 띠와 같은 깊이(발 줄)라 나중에 넣은 짐이 띠 위에 그려진다
  for (const [x, y, piece] of theme.onBelt ?? []) put(piece, x + 0.5, y + 1, widthOf(piece), false, false);
  for (const [piece, fx, fy, wc, flip] of theme.big) put(piece, fx, fy, wc, flip);
  for (const [y, cells] of Object.entries(theme.rows ?? {})) {
    for (const [x, piece] of cells) {
      const k = `${x},${y}`;
      if (at.has(k) || taken.has(k)) continue;
      put(piece, x + 0.5, Number(y) + 0.97, widthOf(piece));
    }
  }
  for (let y = view.y0; y <= view.y1; y++) {
    for (let x = view.x0; x <= view.x1; x++) {
      const k = `${x},${y}`;
      if (at.has(k) || taken.has(k)) continue;
      const tallOk = !at.has(`${x},${y - 1}`);
      const edge = x < 0 || x >= b.cols || y < 0 || y >= b.rows;
      const piece = theme.scatter(x, y, cellHash(x, y, 2), tallOk, edge);
      if (piece) put(piece, x + 0.5, y + 0.97, widthOf(piece), cellHash(x, y, 3) < 0.4);
    }
  }
  return { ground, deco };
}

/** 판에 맞는 지형 배치(붐힐마을은 village-map.ts) */
export function mapLayout(b: Board, view: View): VillageLayout {
  const theme = THEMES[b.id];
  return theme ? themeLayout(b, view, theme) : villageLayout(b, view);
}

/** 전투 장면 뒤 배경: 가운데 큰 그림, 좌우로 늘어선 그림, 바닥 두 조각(번갈아), 울타리 */
export interface Backdrop { center: string; left: string[]; right: string[]; floor: [string, string]; fence?: string; sky: [number, number] }

export const BACKDROPS: Record<string, Backdrop> = {
  village: {
    center: 'fountain',
    right: ['house_blue', 'roundtree', 'house_red', 'windmill', 'bigtree', 'house_yellow', 'bigtree2', 'house_blue', 'roundtree'],
    left: ['house_red', 'bigtree', 'house_yellow', 'windmill', 'roundtree', 'house_blue', 'bigtree2', 'house_red', 'bigtree'],
    floor: ['grass0', 'grass1'], fence: 'fence_white', sky: [0x3f9cff, 0xc8eeff],
  },
  forest: {
    center: 'temple',
    right: ['bigtree', 'plant0', 'bigtree3', 'rock_moss', 'bigtree2', 'stump', 'bigtree', 'mushroom_red', 'bigtree3'],
    left: ['bigtree2', 'mushroom_blue', 'bigtree', 'plant1', 'bigtree3', 'rock_stone', 'bigtree2', 'stump2', 'bigtree'],
    floor: ['lawn0', 'lawn2'], fence: 'hedge', sky: [0x46a6e8, 0xd6f3d0],
  },
  pirate: {
    center: 'mast',
    right: ['cargo', 'barrel', 'lamp', 'chest_red', 'cabin_door', 'barrel_water', 'cargo_gold', 'lamp', 'cabin_round'],
    left: ['cargo_gold', 'barrel_water', 'lamp', 'chest_blue', 'cabin_round', 'barrel', 'cargo', 'lamp', 'cabin_door'],
    floor: ['deck0', 'deck1'], sky: [0x2f8fe8, 0xbfe9ff],
  },
  factory: {
    center: 'machine_big',
    right: ['tank_blue', 'box_blue', 'arrow_green', 'truck_green', 'tank_green', 'paper_box', 'machine', 'box_sky', 'truck_red'],
    left: ['tank_green', 'box_sky', 'arrow_blue', 'truck_red', 'tank_blue', 'paper_box', 'machine', 'box_blue', 'truck_green'],
    floor: ['plate0', 'plate1'], fence: 'hazard', sky: [0x5d7fa8, 0xd4dde8],
  },
  desert: {
    center: 'oasis',
    right: ['palm', 'tent_red', 'cactus', 'hut_green', 'palm2', 'tent_blue', 'cactus_flower', 'hut_blue', 'tent_orange'],
    left: ['palm2', 'tent_orange', 'cactus2', 'hut_olive', 'palm', 'tent_red', 'desert_rock', 'hut_green', 'tent_blue'],
    floor: ['sand0', 'sand2'], sky: [0x4aa6f0, 0xffe6b0],
  },
  ice: {
    center: 'cabin',
    right: ['pine', 'snowman_blue', 'pine', 'ice_block', 'snowman_orange', 'pine', 'logs', 'snowman_green', 'pine'],
    left: ['pine', 'snowman_gray', 'pine', 'ice_block2', 'snowman_green', 'pine', 'stump_snow', 'snowman_blue', 'pine'],
    floor: ['ice0', 'ice1'], sky: [0x6fb6f0, 0xeaf7ff],
  },
  stadium: {
    center: 'well',
    right: ['lamp', 'roundtree', 'flower_red', 'ship_blue', 'lamp', 'bigtree', 'hedge', 'ship_red', 'lamp'],
    left: ['lamp', 'bigtree2', 'flower_yellow', 'ship_red', 'lamp', 'roundtree', 'hedge2', 'ship_blue', 'lamp'],
    floor: ['grass0', 'grass1'], fence: 'fence_white', sky: [0x3a96f4, 0xd2f0ff],
  },
};
