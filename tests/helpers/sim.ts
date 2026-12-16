import { botAction } from '../../src/shared/ai.ts';
import { act, createGame, waitingSeats, type GameEvent, type GameState, type PlayerSetup, type TeamMember } from '../../src/shared/rules.ts';
import type { CharId, ModeId } from '../../src/shared/data.ts';

export const team = (ids: CharId[], level = 1): TeamMember[] => ids.map((id) => ({ id, level }));

export function setups(teams: TeamMember[][]): PlayerSetup[] {
  return teams.map((t, i) => ({ name: `P${i}`, bot: true, team: t }));
}

/** 봇 한 번: 기다리는 자리 중 첫 번째가 둔다 */
export function botStep(state: GameState): GameEvent[] {
  const seat = waitingSeats(state)[0];
  const r = act(state, seat, botAction(state, seat));
  if (!r.ok) throw new Error(`bot action failed: ${r.error} (phase ${state.phase}, seat ${seat})`);
  return r.events;
}

/** 봇끼리 한 판을 끝까지 둔다 */
export function playBotGame(seed: number, teams: TeamMember[][], board = 'village', mode: ModeId = 'solo'): { state: GameState; events: GameEvent[]; actions: number } {
  const state = createGame(setups(teams), seed, board, mode);
  const events: GameEvent[] = [];
  let actions = 0;
  while (state.phase !== 'ended') {
    events.push(...botStep(state));
    if (++actions > 5000) throw new Error('game did not end');
  }
  return { state, events, actions };
}
