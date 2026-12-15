/**
 * 격자 맵: 크레이지아케이드처럼 바닥 칸, 부서지지 않는 기둥(집·나무), 부서지는 상자로 이루어진다.
 */
export const COLS = 9;
export const ROWS = 7;
export const EMPTY = 0;
export const PILLAR = 1;
export const BOX = 2;

export type Dir = 'L' | 'R' | 'U' | 'D';
export const DIRS: readonly { d: Dir; dc: number; dr: number }[] = [
  { d: 'L', dc: -1, dr: 0 }, { d: 'R', dc: 1, dr: 0 }, { d: 'U', dc: 0, dr: -1 }, { d: 'D', dc: 0, dr: 1 },
];

export const idx = (c: number, r: number) => r * COLS + c;
export const inBounds = (c: number, r: number) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
export const isPillarCell = (c: number, r: number) => c % 2 === 1 && r % 2 === 1 && c < COLS - 1;

/** 파티 출발 칸 (왼쪽 끝 열) */
export const PARTY_SPAWNS: readonly [number, number][] = [[0, 3], [0, 1], [0, 5], [0, 2]];
/** 보스 등장 칸 */
export const BOSS_SPAWN: [number, number] = [7, 2];

export interface Layout {
  cells: Uint8Array;
  monsterSpawns: [number, number][];
}

/** 스테이지 맵 만들기. 왼쪽 두 열은 비워 두고, 몬스터는 오른쪽 세 열에서 나온다. */
export function generateLayout(boxes: number, monsters: number, boss: boolean, rng: () => number): Layout {
  const cells = new Uint8Array(COLS * ROWS);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (isPillarCell(c, r)) cells[idx(c, r)] = PILLAR;

  const free = (c: number, r: number) => cells[idx(c, r)] === EMPTY;
  const pick = <T,>(list: T[]) => list.splice(Math.floor(rng() * list.length), 1)[0];

  const monsterSpawns: [number, number][] = [];
  const spawnPool: [number, number][] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 6; c < COLS; c++) if (free(c, r)) spawnPool.push([c, r]);
  if (boss) {
    monsterSpawns.push([...BOSS_SPAWN]);
    const i = spawnPool.findIndex(([c, r]) => c === BOSS_SPAWN[0] && r === BOSS_SPAWN[1]);
    if (i >= 0) spawnPool.splice(i, 1);
  }
  for (let i = 0; i < monsters && spawnPool.length > 0; i++) monsterSpawns.push(pick(spawnPool));

  const reserved = new Set(monsterSpawns.map(([c, r]) => idx(c, r)));
  if (boss) for (const { dc, dr } of DIRS) reserved.add(idx(BOSS_SPAWN[0] + dc, BOSS_SPAWN[1] + dr));
  const boxPool: [number, number][] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 2; c < COLS; c++) if (free(c, r) && !reserved.has(idx(c, r))) boxPool.push([c, r]);
  for (let i = 0; i < boxes && boxPool.length > 0; i++) {
    const [c, r] = pick(boxPool);
    cells[idx(c, r)] = BOX;
  }
  return { cells, monsterSpawns };
}

/** (c,r)에서 세기 power 물풍선이 터질 때 물줄기가 닿는 칸. 기둥에서 멈추고, 상자는 그 칸까지 닿고 멈춘다. */
export function blastCells(cells: Uint8Array, c: number, r: number, power: number, out: number[] = []): number[] {
  out.length = 0;
  out.push(idx(c, r));
  for (const { dc, dr } of DIRS) {
    for (let k = 1; k <= power; k++) {
      const x = c + dc * k;
      const y = r + dr * k;
      if (!inBounds(x, y)) break;
      const cell = cells[idx(x, y)];
      if (cell === PILLAR) break;
      out.push(idx(x, y));
      if (cell === BOX) break;
    }
  }
  return out;
}

/** 각 방향 물줄기 길이(렌더링용) */
export function blastArms(cells: Uint8Array, c: number, r: number, power: number): Record<Dir, number> {
  const arms = { L: 0, R: 0, U: 0, D: 0 } as Record<Dir, number>;
  for (const { d, dc, dr } of DIRS) {
    for (let k = 1; k <= power; k++) {
      const x = c + dc * k;
      const y = r + dr * k;
      if (!inBounds(x, y)) break;
      const cell = cells[idx(x, y)];
      if (cell === PILLAR) break;
      arms[d] = k;
      if (cell === BOX) break;
    }
  }
  return arms;
}

/**
 * 너비 우선 탐색. start에서 passable 칸만 지나 goal(cell)을 만족하는 가장 가까운 칸까지의 "첫 걸음"을 돌려준다.
 * start 자체가 goal이면 start를 돌려준다. 없으면 null.
 */
export function bfsFirstStep(
  start: number,
  passable: (i: number) => boolean,
  goal: (i: number) => boolean,
): { first: number; target: number; dist: number } | null {
  if (goal(start)) return { first: start, target: start, dist: 0 };
  const prev = new Int16Array(COLS * ROWS).fill(-1);
  const dist = new Int16Array(COLS * ROWS).fill(-1);
  const queue = [start];
  dist[start] = 0;
  for (let q = 0; q < queue.length; q++) {
    const cur = queue[q];
    const c = cur % COLS;
    const r = (cur - c) / COLS;
    for (const { dc, dr } of DIRS) {
      const x = c + dc;
      const y = r + dr;
      if (!inBounds(x, y)) continue;
      const n = idx(x, y);
      if (dist[n] >= 0 || !passable(n)) continue;
      dist[n] = dist[cur] + 1;
      prev[n] = cur;
      if (goal(n)) {
        let step = n;
        while (prev[step] !== start) step = prev[step];
        return { first: step, target: n, dist: dist[n] };
      }
      queue.push(n);
    }
  }
  return null;
}

/** start 에서 passable 칸만 지나 닿는 모든 칸까지의 거리(닿지 못하면 -1) */
export function bfsDistances(start: number, passable: (i: number) => boolean): Int16Array {
  const dist = new Int16Array(COLS * ROWS).fill(-1);
  const queue = [start];
  dist[start] = 0;
  for (let q = 0; q < queue.length; q++) {
    const cur = queue[q];
    const c = cur % COLS;
    const r = (cur - c) / COLS;
    for (const { dc, dr } of DIRS) {
      const x = c + dc;
      const y = r + dr;
      if (!inBounds(x, y)) continue;
      const n = idx(x, y);
      if (dist[n] >= 0 || !passable(n)) continue;
      dist[n] = dist[cur] + 1;
      queue.push(n);
    }
  }
  return dist;
}
