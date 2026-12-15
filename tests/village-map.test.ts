import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CANAL_ROW, HARBOR_ROW, SHORE_ROW, footprint, villageLayout, worldView } from '../src/game/village-map.ts';
import { BOARDS } from '../src/shared/data.ts';

const board = BOARDS.village;
const view = worldView(board);

/** 에셋 스크립트(scripts/boomhill/build_assets.py)의 MAP 이름들 */
function builtPieces(): Set<string> {
  const py = readFileSync(new URL('../scripts/boomhill/build_assets.py', import.meta.url), 'utf8');
  const block = py.slice(py.indexOf('MAP = {'), py.indexOf('MAP_SHEET_W'));
  return new Set([...block.matchAll(/^\s+'([a-z_0-9]+)': \('Tile/gm)].map((m) => m[1]));
}

describe('village map layout', () => {
  const layout = villageLayout(board, view);
  const at = (x: number, y: number) => layout.ground.find((g) => g.x === x && g.y === y)?.piece;

  it('covers every cell in view once', () => {
    const cells = (view.x1 - view.x0 + 1) * (view.y1 - view.y0 + 1);
    expect(layout.ground).toHaveLength(cells);
    expect(new Set(layout.ground.map((g) => `${g.x},${g.y}`)).size).toBe(cells);
  });

  it('draws every path tile as a road, the side paths as dirt, the start row as a boardwalk', () => {
    const roads = new Set(['road_h', 'road_v', 'road_x', 'dirt', 'plank_h', 'plank_v']);
    for (const t of board.tiles) expect(roads.has(at(t.x, t.y)!), `${t.x},${t.y}`).toBe(true);
    const start = board.tiles[board.start];
    expect(start.y).toBe(HARBOR_ROW);
    for (const t of board.tiles) if (t.y === HARBOR_ROW) expect(at(t.x, t.y)).toBe('plank_h');
    const forks = board.tiles.filter((t) => t.next.length > 1);
    expect(forks).toHaveLength(2);
    for (const f of forks) expect(at(board.tiles[f.next[1]].x, board.tiles[f.next[1]].y)).toBe('dirt');
    expect(at(board.tiles[forks[0].next[0]].x, board.tiles[forks[0].next[0]].y)).not.toBe('dirt');
    // 운하는 길과 한 칸에서만 만나고, 그 칸은 세로 나무 다리
    const crossing = board.tiles.filter((t) => t.y === CANAL_ROW);
    expect(crossing).toHaveLength(1);
    expect(at(crossing[0].x, CANAL_ROW)).toBe('plank_v');
    for (let x = view.x0; x <= view.x1; x++) if (x !== crossing[0].x) expect(at(x, CANAL_ROW)).toMatch(/^canal/);
    // 길이 아닌 칸은 찻길·흙길 그림을 쓰지 않는다
    const onPath = new Set(board.tiles.map((t) => `${t.x},${t.y}`));
    for (const g of layout.ground) if (!onPath.has(`${g.x},${g.y}`)) expect(['road_h', 'road_v', 'road_x', 'dirt']).not.toContain(g.piece);
    // 판 아래쪽은 바다, 판 위아래 끝까지 그린다
    expect(at(4, SHORE_ROW)).toBe('sea_edge');
    expect(at(4, view.y1)).toBe('sea');
    expect(Math.max(...board.tiles.map((t) => t.y))).toBeLessThan(SHORE_ROW);
  });

  it('keeps every decoration off the path', () => {
    const onPath = new Set(board.tiles.map((t) => `${t.x},${t.y}`));
    for (const d of layout.deco) {
      for (const [x, y] of footprint(d)) expect(onPath.has(`${x},${y}`), `${d.piece} at ${d.fx},${d.fy}`).toBe(false);
    }
    for (const p of ['fountain', 'windmill', 'ship_blue', 'house_red', 'bigtree']) expect(layout.deco.some((d) => d.piece === p), p).toBe(true);
  });

  it('only uses pieces the asset script builds', () => {
    const built = builtPieces();
    expect(built.size).toBeGreaterThan(20);
    const used = new Set([...layout.ground.map((g) => g.piece), ...layout.deco.map((d) => d.piece)]);
    for (const p of used) expect(built.has(p), p).toBe(true);
  });
});
