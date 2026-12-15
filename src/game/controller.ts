/**
 * 게임 컨트롤러 — 상태(GameState)·전투(Battle)·저장을 한곳에서 소유하고
 * Phaser 씬과 DOM UI가 함께 참조한다.
 */
import { createBattle, resetWave, step, type Battle } from '../core/sim';
import { createInitialState, deserialize, serialize, type GameState } from '../core/state';
import { computeOfflineReward, type OfflineReward } from '../core/offline';
import { createRng } from '../core/rng';
import type { BuyMode } from '../core/economy';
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
    this.battle = createBattle(this.state);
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

  claimOffline(reward: OfflineReward, multiplier = 1): void {
    const gold = reward.gold * multiplier;
    this.state.gold += gold;
    this.state.stats.totalGold += gold;
    this.save();
    this.emit();
  }

  setAutoAdvance(on: boolean): void {
    this.state.autoAdvance = on;
    this.emit();
  }

  resetProgress(): void {
    this.storage.remove(SAVE_KEY);
    this.state = createInitialState();
    this.battle.events.length = 0;
    resetWave(this.state, this.battle);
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
