/** 장비 획득, 장착, 분해 */
import { GEAR_GRADE_RATE, GEAR_INVENTORY_MAX, GEAR_SLOTS, gearSalvageGold, gearValue, type Gear, type GearGrade } from '../data/gear';
import { STAGES_PER_CHAPTER } from '../data/enemies';
import type { GameState } from './state';

export function rollGear(state: GameState, stage: number, rng: () => number): Gear {
  const slot = GEAR_SLOTS[Math.floor(rng() * GEAR_SLOTS.length)];
  let roll = rng();
  let grade: GearGrade = 0;
  for (let g = 0; g < GEAR_GRADE_RATE.length; g++) {
    if (roll < GEAR_GRADE_RATE[g]) { grade = g as GearGrade; break; }
    roll -= GEAR_GRADE_RATE[g];
  }
  const tier = Math.floor((stage - 1) / STAGES_PER_CHAPTER);
  return { id: state.gear.nextId++, slot, grade, tier, value: gearValue(grade, tier) };
}

/** 더 좋으면 바로 장착(빠진 장비는 가방으로), 아니면 가방에 넣는다. 가방이 차면 가장 약한 것을 분해. 장착했으면 true */
export function receiveGear(state: GameState, gear: Gear, salvageBase: number): boolean {
  const cur = state.gear.equipped[gear.slot];
  let equipped = false;
  let toBag: Gear | null = gear;
  if (!cur || gear.value > cur.value) {
    state.gear.equipped[gear.slot] = gear;
    toBag = cur;
    equipped = true;
  }
  if (toBag) {
    state.gear.inventory.push(toBag);
    if (state.gear.inventory.length > GEAR_INVENTORY_MAX) {
      state.gear.inventory.sort((a, b) => b.value - a.value);
      const weakest = state.gear.inventory.pop()!;
      state.gold += gearSalvageGold(weakest, salvageBase);
    }
  }
  return equipped;
}

export function equipGear(state: GameState, id: number): boolean {
  const i = state.gear.inventory.findIndex((g) => g.id === id);
  if (i < 0) return false;
  const gear = state.gear.inventory[i];
  const cur = state.gear.equipped[gear.slot];
  state.gear.equipped[gear.slot] = gear;
  state.gear.inventory.splice(i, 1);
  if (cur) state.gear.inventory.push(cur);
  return true;
}

export function salvageGear(state: GameState, ids: number[], salvageBase: number): number {
  let gold = 0;
  state.gear.inventory = state.gear.inventory.filter((g) => {
    if (!ids.includes(g.id)) return true;
    gold += gearSalvageGold(g, salvageBase);
    return false;
  });
  state.gold += gold;
  return gold;
}
