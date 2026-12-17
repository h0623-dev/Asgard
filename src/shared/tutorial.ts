/**
 * 튜토리얼(따라 하기 판): 정해 둔 흐름으로 한 판의 앞부분을 직접 해 본다.
 *
 * 판은 기기 안에서 돈다(src/net/tutorial-match.ts). 규칙(rules.ts)은 그대로 쓰고, 주사위만
 * 원하는 결과가 나오는 씨앗(rng)을 찾아 맞춘다(rigAct). 카드는 뽑을 더미를 미리 정해 둔다.
 * 끝까지 하면 서버가 처음 한 번만 코인을 준다(completeTutorial).
 */
import type { ItemId } from './data.ts';
import { STARTER_TEAM, type Profile, type ProfileResult } from './progression.ts';
import { act, boardOf, createGame, type Action, type GameEvent, type GameState, type TeamMember } from './rules.ts';

/** 튜토리얼을 처음 끝내면 받는 코인 */
export const TUTORIAL_COINS = 300;

/** 튜토리얼 판: 마을 판, 개인전 2자리(0 나, 1 AI) */
export const TUTORIAL_BOARD = 'village';
/** 나는 처음 팀(디지니·다오·배찌) 1레벨: 누구나 같은 설명을 보게 */
export const TUTORIAL_TEAM: TeamMember[] = STARTER_TEAM.map((id) => ({ id, level: 1 }));
export const TUTORIAL_FOE: TeamMember[] = [{ id: 'marid', level: 1 }, { id: 'sue', level: 1 }, { id: 'uni', level: 1 }];
export const TUTORIAL_FOE_NAME = 'AI 마리드';
/** AI 가 처음 서 있는 칸(마을 판 본길 3번째 칸) */
export const TUTORIAL_FOE_TILE = 3;
/** 들고 시작하는 카드와 뽑을 더미(끝이 다음 카드): 선물 상자에서 슈퍼스타, 그다음 산삼 */
const MY_HAND: ItemId[] = ['shoe'];
const MY_PILE: ItemId[] = ['potion', 'shield', 'banana', 'turtle', 'owl', 'ginseng', 'star'];
const FOE_PILE: ItemId[] = ['potion', 'banana', 'ginseng', 'shield', 'turtle'];

/** 튜토리얼 판의 처음 상태 */
export function tutorialGame(name: string): GameState {
  const s = createGame([
    { name, bot: false, team: TUTORIAL_TEAM },
    { name: TUTORIAL_FOE_NAME, bot: true, team: TUTORIAL_FOE },
  ], 1, TUTORIAL_BOARD, 'solo', { bonds: false }); // 정해진 흐름(체력·전투 값)이 바뀌지 않게 인연은 끈다
  const [me, foe] = s.players;
  me.hand = [...MY_HAND];
  me.pile = [...MY_PILE];
  foe.hand = [];
  foe.pile = [...FOE_PILE];
  foe.tile = TUTORIAL_FOE_TILE;
  foe.trail = [...boardOf(s).route[TUTORIAL_FOE_TILE]];
  return s;
}

export type RigCheck = (events: GameEvent[], after: GameState) => boolean;

/**
 * 원하는 결과(check)가 나오도록 씨앗을 골라 행동한다. 상태를 복사해 씨앗을 바꿔 가며 해 보고,
 * 처음 맞는 씨앗으로 진짜 상태에서 한 번 더 한다(규칙이 결정적이라 결과가 같다).
 * 맞는 씨앗이 없으면 지금 씨앗 그대로 한다.
 */
export function rigAct(s: GameState, seat: number, a: Action, check?: RigCheck, tries = 4000): ReturnType<typeof act> {
  if (check) {
    for (let seed = 1; seed <= tries; seed++) {
      const copy = structuredClone(s);
      copy.rng = seed;
      const r = act(copy, seat, a);
      if (!r.ok) return r;
      if (check(r.events, copy)) { s.rng = seed; break; }
    }
  }
  return act(s, seat, a);
}

/** 튜토리얼을 끝냈다: 처음이면 코인 */
export function completeTutorial(p: Profile): ProfileResult {
  if (p.tutorial) return { ok: true, profile: p };
  return { ok: true, profile: { ...p, tutorial: true, coins: p.coins + TUTORIAL_COINS }, note: `튜토리얼 완료! ${TUTORIAL_COINS} 코인을 받았어요` };
}
