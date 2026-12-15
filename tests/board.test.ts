import { describe, expect, it } from 'vitest';
import { BOX, COLS, EMPTY, PILLAR, ROWS, blastArms, blastCells, bfsFirstStep, generateLayout, idx, isPillarCell, PARTY_SPAWNS } from '../src/core/board';
import { createRng } from '../src/core/rng';

const emptyBoard = () => new Uint8Array(COLS * ROWS);

describe('blastCells', () => {
  it('십자로 power 칸까지 퍼지고 판 밖은 자른다', () => {
    const cells = emptyBoard();
    const hit = new Set(blastCells(cells, 0, 0, 2));
    expect(hit).toEqual(new Set([idx(0, 0), idx(1, 0), idx(2, 0), idx(0, 1), idx(0, 2)]));
  });
  it('기둥에서 멈추고 기둥 칸은 포함하지 않는다', () => {
    const cells = emptyBoard();
    cells[idx(2, 0)] = PILLAR;
    const hit = blastCells(cells, 0, 0, 5);
    expect(hit).toContain(idx(1, 0));
    expect(hit).not.toContain(idx(2, 0));
    expect(hit).not.toContain(idx(3, 0));
  });
  it('상자 칸까지 닿고 멈춘다', () => {
    const cells = emptyBoard();
    cells[idx(2, 0)] = BOX;
    const hit = blastCells(cells, 0, 0, 5);
    expect(hit).toContain(idx(2, 0));
    expect(hit).not.toContain(idx(3, 0));
    expect(blastArms(cells, 0, 0, 5)).toEqual({ L: 0, R: 2, U: 0, D: 5 });
  });
});

describe('generateLayout', () => {
  it('기둥 배치, 상자 수, 출발 칸 비움, 몬스터는 오른쪽', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { cells, monsterSpawns } = generateLayout(11, 5, seed % 2 === 0, createRng(seed));
      let boxes = 0;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const v = cells[idx(c, r)];
          expect(v === PILLAR).toBe(isPillarCell(c, r));
          if (v === BOX) { boxes++; expect(c).toBeGreaterThanOrEqual(2); }
        }
      }
      expect(boxes).toBe(11);
      for (const [c, r] of PARTY_SPAWNS) expect(cells[idx(c, r)]).toBe(EMPTY);
      for (const [c, r] of monsterSpawns) {
        expect(c).toBeGreaterThanOrEqual(6);
        expect(cells[idx(c, r)]).toBe(EMPTY);
      }
      expect(new Set(monsterSpawns.map(([c, r]) => idx(c, r))).size).toBe(monsterSpawns.length);
    }
  });
});

describe('bfsFirstStep', () => {
  it('가장 가까운 목표로 가는 첫 걸음과 거리', () => {
    const cells = emptyBoard();
    const res = bfsFirstStep(idx(0, 0), (i) => cells[i] === EMPTY, (i) => i === idx(3, 0));
    expect(res).toEqual({ first: idx(1, 0), target: idx(3, 0), dist: 3 });
  });
  it('막혀 있으면 null, 제자리가 목표면 제자리', () => {
    const cells = emptyBoard();
    cells[idx(1, 0)] = PILLAR;
    cells[idx(0, 1)] = PILLAR;
    expect(bfsFirstStep(idx(0, 0), (i) => cells[i] === EMPTY, (i) => i === idx(5, 5))).toBeNull();
    expect(bfsFirstStep(idx(0, 0), () => true, (i) => i === idx(0, 0))?.dist).toBe(0);
  });
});
