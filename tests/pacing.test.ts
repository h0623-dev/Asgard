import { describe, expect, it } from 'vitest';
import { QUICK_BATTLE_MS, QUICK_CLASH_MS, animMs, quickBattle } from '../src/shared/protocol.ts';
import type { BattleSide, GameEvent } from '../src/shared/rules.ts';

const side = (seat: number): BattleSide => ({
  seat, role: seat === 0 ? 'atk' : 'def', char: 'dao', helper: 'bazzi', dice: [3], changed: [], wit: 0, weather: 0, bond: 0, bonus: 0,
  before: 3, total: 3, pick: null, damage: 0, blocked: null, push: 0, hpAfter: 10,
});
const fight: GameEvent[] = [
  { e: 'clash', id: 1, a: 0, b: 1, tile: 3, forced: false, ready: [false, false] },
  { e: 'battle', id: 1, tile: 3, a: side(0), b: side(1), winner: 'a', rerolls: 0, swapped: false },
];

describe('화면 시간(서버가 기다리는 시간)', () => {
  it('AI 끼리 싸우면 짧게, 사람이 싸우면 전투 무대만큼 기다린다', () => {
    expect(quickBattle([false, true, true], 1, 2)).toBe(true);
    expect(quickBattle([false, true, true], 0, 1)).toBe(false);
    expect(animMs(fight, [true, true])).toBe(QUICK_CLASH_MS + QUICK_BATTLE_MS);
    expect(animMs(fight, [false, true])).toBe(1400 + 6000);
    // 자리 정보가 없으면(예전 호출) 늘 긴 전투
    expect(animMs(fight)).toBe(1400 + 6000);
  });
});
