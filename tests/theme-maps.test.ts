import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BACKDROPS, mapLayout } from '../src/game/theme-maps.ts';
import { footprint, villageLayout, worldView } from '../src/game/village-map.ts';
import { BOARDS, BOARD_IDS } from '../src/shared/data.ts';

/** 에셋 스크립트(scripts/boomhill/build_assets.py)의 MAP 이름들 */
function builtPieces(): Set<string> {
  const py = readFileSync(new URL('../scripts/boomhill/build_assets.py', import.meta.url), 'utf8');
  const block = py.slice(py.indexOf('MAP = {'), py.indexOf('MAP_SHEET_W'));
  return new Set([...block.matchAll(/^\s+'([a-z_0-9]+)': \('Tile/gm)].map((m) => m[1]));
}

/** 판마다 꼭 있어야 하는 그림(판 테마) */
const SIGNATURE: Record<string, string[]> = {
  village: ['fountain', 'windmill', 'house_red'],
  forest: ['temple', 'well', 'bigtree', 'canal0'],
  pirate: ['mast', 'deck0', 'sea', 'ship_blue', 'chest_red'],
  factory: ['machine_big', 'belt_r', 'truck_red', 'pool', 'plate0'],
  desert: ['oasis', 'tent_red', 'cactus', 'palm', 'sand0'],
  ice: ['cabin', 'pine', 'snowman_blue', 'icewater', 'ice0'],
  stadium: ['well', 'fence_white', 'lamp', 'ship_blue', 'grass0', 'sea'],
};

describe.each(BOARD_IDS)('%s map layout', (id) => {
  const board = BOARDS[id];
  const view = worldView(board);
  const layout = mapLayout(board, view);
  const onPath = new Set(board.tiles.map((t) => `${t.x},${t.y}`));
  const at = (x: number, y: number) => layout.ground.find((g) => g.x === x && g.y === y)?.piece;

  it('covers every cell in view once', () => {
    const cells = (view.x1 - view.x0 + 1) * (view.y1 - view.y0 + 1);
    expect(layout.ground).toHaveLength(cells);
    expect(new Set(layout.ground.map((g) => `${g.x},${g.y}`)).size).toBe(cells);
  });

  it('keeps every decoration off the path', () => {
    for (const d of layout.deco) {
      for (const [x, y] of footprint(d)) expect(onPath.has(`${x},${y}`), `${d.piece} at ${d.fx},${d.fy}`).toBe(false);
    }
  });

  it('draws its own theme', () => {
    const used = new Set([...layout.ground.map((g) => g.piece), ...layout.deco.map((d) => d.piece)]);
    for (const p of SIGNATURE[id]) expect(used.has(p), p).toBe(true);
    // 다른 판과 같은 그림만 쓰지 않는다(빌리지 장식은 붐힐마을에만)
    if (id !== 'village') for (const p of ['house_red', 'fountain', 'windmill']) expect(used.has(p), p).toBe(false);
  });

  it('only uses pieces the asset script builds', () => {
    const built = builtPieces();
    const used = new Set([...layout.ground.map((g) => g.piece), ...layout.deco.map((d) => d.piece)]);
    for (const p of used) expect(built.has(p), p).toBe(true);
    const look = BACKDROPS[id];
    for (const p of [look.center, ...look.left, ...look.right, ...look.floor, ...(look.fence ? [look.fence] : [])]) expect(built.has(p), p).toBe(true);
  });

  it('is the same every time (no randomness)', () => {
    expect(mapLayout(board, view)).toEqual(layout);
  });

  it('puts path tiles on walkable ground', () => {
    // 길 칸은 물(바다·호수·시냇물)이 아닌 바닥이나 다리
    for (const t of board.tiles) expect(at(t.x, t.y), `${t.x},${t.y}`).not.toMatch(/^(sea|icewater|ice_floe|canal)/);
  });
});

describe('theme specifics', () => {
  it('keeps the village layout for 붐힐마을', () => {
    const b = BOARDS.village;
    expect(mapLayout(b, worldView(b))).toEqual(villageLayout(b, worldView(b)));
  });

  it('pirate: two decks with the sea between, crossed only by plank bridges', () => {
    const b = BOARDS.pirate;
    const layout = mapLayout(b, worldView(b));
    const at = (x: number, y: number) => layout.ground.find((g) => g.x === x && g.y === y)?.piece;
    for (const t of b.tiles) {
      if (t.x >= 5 && t.x <= 7) expect(at(t.x, t.y)).toBe('plank_h');
      else expect(at(t.x, t.y)).toBe('deck_path');
    }
    expect(at(6, 15)).toBe('sea');
    expect(at(1, 15)).toMatch(/^deck/);
  });

  it('forest: the stream crosses the path once, on a bridge', () => {
    const b = BOARDS.forest;
    const layout = mapLayout(b, worldView(b));
    const row = layout.ground.filter((g) => g.y === 23);
    const bridges = row.filter((g) => g.piece === 'plank_v');
    expect(bridges).toHaveLength(1);
    expect(row.filter((g) => g.piece.startsWith('canal'))).toHaveLength(row.length - 1);
  });
});
