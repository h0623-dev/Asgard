import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { villageLayout } from '../src/game/village-map.ts';
import { BOARDS } from '../src/shared/data.ts';

const board = BOARDS.village;
const view = { x0: -1, x1: board.cols, y0: -2, y1: board.rows + 1 };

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
    for (const t of board.tiles) {
      if (t.y === board.rows - 1) expect(at(t.x, t.y)).toBe('plank_h');
    }
    const forks = board.tiles.filter((t) => t.next.length > 1);
    expect(forks).toHaveLength(2);
    for (const f of forks) expect(at(board.tiles[f.next[1]].x, board.tiles[f.next[1]].y)).toBe('dirt');
    expect(at(board.tiles[forks[0].next[0]].x, board.tiles[forks[0].next[0]].y)).not.toBe('dirt');
    // 운하를 건너는 칸은 나무 다리, 운하 줄 나머지는 물길
    expect(at(0, 9)).toBe('plank_v');
    for (let x = 1; x < board.cols; x++) expect(at(x, 9)).toMatch(/^canal/);
    // 길이 아닌 칸은 길 그림을 쓰지 않는다
    const onPath = new Set(board.tiles.map((t) => `${t.x},${t.y}`));
    for (const g of layout.ground) if (!onPath.has(`${g.x},${g.y}`)) expect(roads.has(g.piece)).toBe(false);
    expect(at(3, board.rows)).toBe('sea_edge');
  });

  it('puts no single-cell decoration on a path tile', () => {
    const onPath = new Set(board.tiles.map((t) => `${t.x},${t.y}`));
    for (const d of layout.deco) {
      if (d.wc > 1) continue;
      expect(onPath.has(`${Math.floor(d.fx)},${Math.ceil(d.fy) - 1}`), `${d.piece} at ${d.fx},${d.fy}`).toBe(false);
    }
    expect(layout.deco.some((d) => d.piece === 'fountain')).toBe(true);
    expect(layout.deco.some((d) => d.piece === 'windmill')).toBe(true);
  });

  it('only uses pieces the asset script builds', () => {
    const built = builtPieces();
    expect(built.size).toBeGreaterThan(20);
    const used = new Set([...layout.ground.map((g) => g.piece), ...layout.deco.map((d) => d.piece)]);
    for (const p of used) expect(built.has(p), p).toBe(true);
  });
});
