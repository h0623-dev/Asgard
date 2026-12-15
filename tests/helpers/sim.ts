import { botAction } from '../../src/shared/ai.ts';
import { act, createGame, type GameEvent, type GameState, type PlayerSetup, type TeamMember } from '../../src/shared/rules.ts';
import type { CharId } from '../../src/shared/data.ts';

export const team = (ids: CharId[], level = 1): TeamMember[] => ids.map((id) => ({ id, level }));

export function setups(teams: TeamMember[][]): PlayerSetup[] {
  return teams.map((t, i) => ({ name: `P${i}`, bot: true, team: t }));
}

/** 봇끼리 한 판을 끝까지 둔다 */
export function playBotGame(seed: number, teams: TeamMember[][]): { state: GameState; events: GameEvent[]; actions: number } {
  const state = createGame(setups(teams), seed);
  const events: GameEvent[] = [];
  let actions = 0;
  while (state.phase !== 'ended') {
    const r = act(state, state.turn, botAction(state, state.turn));
    if (!r.ok) throw new Error(`bot action failed: ${r.error}`);
    events.push(...r.events);
    if (++actions > 5000) throw new Error('game did not end');
  }
  return { state, events, actions };
}
