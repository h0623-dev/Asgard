/**
 * 게임 컨트롤러 — 상태(GameState)·전투(Battle)·저장을 한곳에서 소유하고
 * Phaser 씬과 DOM UI가 함께 참조한다. 화면에서 하는 모든 조작은 여기를 거친다.
 */
import { applyPartyStats, createBattle, resetStage, step, tapBalloon, type Battle } from '../core/sim';
import { createInitialState, deserialize, serialize, type GameState } from '../core/state';
import { computeOfflineReward, type OfflineReward } from '../core/offline';
import { createRng } from '../core/rng';
import {
  buyItem, buyLevel, rebirth, starUp, summon, togglePartyMember, type BuyMode, type SummonResult,
} from '../core/economy';
import { equipGear, salvageGear } from '../core/gear';
import { partyStats, stageGoldEstimate } from '../core/balance';
import type { ItemId } from '../data/items';
import type { CharacterId } from '../data/characters';
import type { SaveStorage } from '../platform/storage';
import { SAVE_KEY, SIM_STEP } from '../config';

const AUTOSAVE_SECONDS = 10;

export class GameController {
  state: GameState;
  battle: Battle;
  buyMode: BuyMode = 1;
  /** 시작 화면 등에서 시뮬레이션 정지 */
  paused = true;
  private rng = createRng(Date.now() & 0xffffffff);
  private acc = 0;
  private sinceSave = 0;
  private listeners = new Set<() => void>();

  constructor(private storage: SaveStorage) {
    this.state = deserialize(storage.load(SAVE_KEY));
    this.battle = createBattle(this.state, this.rng);
  }

  /** 실시간 delta(초)를 받아 고정 스텝으로 시뮬레이션을 진행한다. */
  advance(deltaSec: number): void {
    if (this.paused) return;
    this.acc += Math.min(deltaSec, 0.25);
    while (this.acc >= SIM_STEP) {
      step(this.state, this.battle, SIM_STEP, this.rng);
      this.acc -= SIM_STEP;
      this.sinceSave += SIM_STEP;
    }
    if (this.sinceSave >= AUTOSAVE_SECONDS) this.save();
  }

  save(): void {
    const now = Date.now();
    this.state.lastSavedAt = now;
    this.storage.save(SAVE_KEY, serialize(this.state, now));
    this.sinceSave = 0;
  }

  /** 앱 복귀/실행 시 방치 보상을 계산한다(아직 지급하지 않음). */
  pendingOfflineReward(now = Date.now()): OfflineReward {
    return computeOfflineReward(this.state, now);
  }

  claimOffline(reward: OfflineReward): void {
    this.state.gold += reward.gold;
    this.state.stats.totalGold += reward.gold;
    this.save();
    this.emit();
  }

  // ── 전투 조작 ──
  /** 빈 칸 터치 → 물풍선 */
  tap(c: number, r: number): boolean {
    return tapBalloon(this.battle, c, r);
  }

  setAutoAdvance(on: boolean): void {
    this.state.autoAdvance = on;
    this.emit();
  }

  /** 반복 사냥 중 최고 스테이지에 다시 도전 */
  challenge(): void {
    this.state.autoAdvance = true;
    if (this.state.stage < this.state.highestStage) {
      this.state.stage = this.state.highestStage;
      resetStage(this.state, this.battle, this.rng);
    }
    this.emit();
  }

  // ── 성장 ──
  private changed(): void {
    applyPartyStats(this.state, this.battle);
    this.emit();
  }

  buyItem(id: ItemId): void {
    if (buyItem(this.state, id, this.buyMode)) this.changed();
  }

  buyLevel(id: CharacterId): void {
    if (buyLevel(this.state, id, this.buyMode)) this.changed();
  }

  starUp(id: CharacterId): void {
    if (starUp(this.state, id)) this.changed();
  }

  toggleParty(id: CharacterId): boolean {
    const ok = togglePartyMember(this.state, id);
    if (ok) this.changed();
    return ok;
  }

  summon(count: 1 | 10): SummonResult[] | null {
    const res = summon(this.state, count, this.rng);
    if (res) {
      this.changed();
      this.save();
    }
    return res;
  }

  equipGear(id: number): void {
    if (equipGear(this.state, id)) this.changed();
  }

  salvageGear(ids: number[]): number {
    const gold = salvageGear(this.state, ids, this.salvageBase());
    if (gold > 0) this.changed();
    return gold;
  }

  salvageBase(): number {
    return stageGoldEstimate(Math.max(1, this.state.highestStage - 1), partyStats(this.state).goldMul);
  }

  rebirth(): number {
    const stars = rebirth(this.state);
    if (stars > 0) {
      resetStage(this.state, this.battle, this.rng);
      this.save();
      this.emit();
    }
    return stars;
  }

  resetProgress(): void {
    this.storage.remove(SAVE_KEY);
    this.state = createInitialState();
    this.battle.events.length = 0;
    resetStage(this.state, this.battle, this.rng);
    this.save();
    this.emit();
  }

  /** 구매 등 즉시 UI 갱신이 필요한 변화 알림 */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(): void {
    for (const fn of this.listeners) fn();
  }
}
