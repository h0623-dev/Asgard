/**
 * 주사위 보드게임 규칙 엔진(턴제, 개인전 2~4명 · 2:2 팀전 · 3:3 팀전).
 *
 * - 서버가 이 엔진으로 판을 진행한다(권위 서버). 클라이언트는 결과 이벤트를 받아 그리기만 한다.
 * - 연습 모드(오프라인)는 같은 엔진을 브라우저에서 돌린다.
 * - 난수는 상태 안의 rng 값 하나로만 만든다 → 같은 상태 + 같은 행동 = 같은 결과.
 *
 * 한 턴: (카드·기술 1번씩) → 이동 주사위 → 한 칸씩 이동 → 멈춘 발판 효과.
 * 전투: 덤빈 팀(공격 자리 캐릭터의 공격 주사위) 대 막는 팀(수비 자리 캐릭터의 방어 주사위).
 *   주사위 합 + 작전 보너스 + 날씨 + 인연으로 겨뤄 높은 쪽이 이기고, 진 팀은 체력이 깎이고 차이만큼 밀려난다.
 *   전투 카드·기술은 사람이 고르지 않는다: 두 팀 모두 '안 씀'을 포함해 무작위로 하나가 나온다(battleChoices·startBattle, 2026-12-17 운빨 규칙).
 *   인연(src/shared/bonds.ts): 정해 둔 캐릭터끼리 한 팀이면 판 내내 체력·공격력·전투 값·처음 기술 게이지에 작은 보너스.
 *   체력이 0이 되면 탈락. 골에 먼저 닿거나 상대 2팀을 탈락시키면 승리.
 * 팀전: 자리 번호가 번갈아 두 편(짝수·홀수)으로 나뉜다. 같은 편끼리는 싸우지 않고 함정에도 걸리지 않으며,
 *   카드(바나나·거북)는 상대 편에게만 쓴다. 우리 편 한 명이 골에 닿거나 상대 편이 모두 탈락하면 우리 편이 이긴다.
 *   밀어주기: 움직이다 우리 편이 선 칸을 지나치면 그 편이 내 남은 칸의 반(내림)만큼 먼저 가고, 나는 남은 칸을 그대로 간다.
 *   밀린 편은 주사위를 던진 사람과 같은 규칙으로 간다(함정·멈춘 칸·골). 다만 갈림길은 무작위, 지나치는 상대와는 무조건 전투,
 *   다른 우리 편은 밀지 않는다(passBy, 2026-12-18).
 *   먼저 굴릴 편은 빨강·파랑으로 칠한 주사위를 던져 나온 면의 색으로 정한다(createGame, FIRST_DIE, 2026-12-18).
 * 1:1 대결: 골 없는 둥근 판을 둘이 맞은편에서 출발해 서로 반대 방향으로 돈다. 속성 깃발 칸에 멈추면 그 깃발을 차지하고(상대 것이면 빼앗고),
 *   내 깃발에 멈추면 체력을 조금 회복한다. 깃발 4개를 모두 차지하거나 상대를 탈락시키면 승리.
 *   DUEL_ROUNDS 라운드가 지나면 깃발이 많은 쪽, 같으면 남은 체력 비율이 높은 쪽이 이긴다.
 *   한 바퀴 돌아 내 출발 칸에 닿을 때마다 카드 1장.
 */
import {
  BOARDS, CHARACTERS, DEFAULT_DECK, ELEMENT_RIVAL, HAND_MAX, HAND_START, ITEMS, ITEM_IDS, JOKER_POOL, MODES, charStats, deckError, deckList, sideOf,
  type Board, type CharId, type DeckCards, type Element, type ItemId, type ModeId, type Tile, type TileType,
} from './data.ts';
import { bondFx, bondsOf, type BondId } from './bonds.ts';
import { randomInt } from './rng.ts';

export const MAX_ROUNDS = 30;
/**
 * 개인전 자리별 출발 칸(늦게 굴리는 자리 보정). 봇끼리 재어 고른 값(2026-12-17): 예전 [0,1,2,3] 은 1번 24%·3번 26.4% 로
 * 쏠렸고, 3번 자리를 한 칸 물린 지금 표는 1~4번 1등 24.5~25.5%(3명 판 33~34%, 2명 판 49~51%). 팀전은 headStart
 */
export const HEAD_START = [0, 1, 1, 3];
/** 이동한 칸마다 차는 기술 게이지(%) */
export const GAUGE_PER_STEP = 4;
export const GAUGE_TILE = 25;
export const GAUGE_MAX = 100;
export const JAIL_TURNS = 3;
export const PEACE_TURNS = 3;
/** 전투에서 진 팀이 밀려나는 최대 칸 수 */
export const MAX_PUSH = 10;
export const WEATHER_BONUS = 2;
/** 개인전: 상대를 이만큼 탈락시키면 승리 */
export const KO_TO_WIN = 2;
export const HEAL_GINSENG = 10;
export const BANANA_STEPS = 3;
/** 팀전 선공 주사위의 면(1~6)마다 칠한 편: 홀수 면 빨강(0), 짝수 면 파랑(1) */
export const FIRST_DIE: readonly number[] = [0, 1, 0, 1, 0, 1];
/** 선공 주사위에서 그 편 색을 칠한 면 */
export const firstFaces = (side: number): number[] => FIRST_DIE.flatMap((s, i) => (s === side ? [i + 1] : []));
/** 팀전에서 나중에 굴리는 편이 더 앞에서 출발하는 칸(모든 판 같음, headStart). 1·2·3칸을 재어 먼저 굴린 편 승률 평균 50.5%(1칸 51.5, 3칸 48.9)인 2칸(docs/02 6장) */
export const SECOND_HEAD = 2;
/** 1:1 대결 라운드 수 */
export const DUEL_ROUNDS = 20;
/** 내 깃발 칸에 멈추면 회복하는 체력 */
export const FLAG_HEAL = 5;
/** 둥근 판에서 기억하는 지나온 길(뒤로 밀릴 때 쓰는 만큼) */
export const TRAIL_KEEP = 16;

export interface TeamMember { id: CharId; level: number }
/** deck: 카드 덱(DECK_SIZE 장). 없거나 규칙에 맞지 않으면 기본 덱 */
export interface PlayerSetup { name: string; bot: boolean; team: TeamMember[]; deck?: ItemId[] }

export type Luck = 'hi' | 'lo' | null;

export interface PlayerState {
  seat: number;
  /** 편(개인전은 자리 번호, 팀전은 0·1) */
  side: number;
  name: string;
  bot: boolean;
  /** [공격, 수비, 작전] */
  team: TeamMember[];
  /** 이 팀에서 켜진 인연(src/shared/bonds.ts). 판 내내 그대로 */
  bonds: BondId[];
  hp: number;
  maxHp: number;
  tile: number;
  /** 출발부터 지나온 칸(뒤로 밀릴 때 씀) */
  trail: number[];
  hand: ItemId[];
  /** 카드 덱(판 내내 그대로)과 뽑을 더미(끝이 맨 위). 더미가 비면 덱을 다시 섞어 채운다 */
  deck: ItemId[];
  pile: ItemId[];
  /** 기술 게이지 0~100 */
  gauge: number;
  /** 물풍선 함정에 갇혀 쉬는 턴 */
  skip: number;
  /** 감옥에 남은 턴 */
  jail: number;
  /** 다음 이동 주사위: hi 4~6, lo 1~3 */
  luck: Luck;
  /** 전투하지 않는 남은 턴(부엉이) */
  peace: number;
  /** 체력 0으로 탈락 */
  out: boolean;
  finished: boolean;
  stats: { wins: number; kos: number; battles: number };
}

export type Phase = 'act' | 'branch' | 'challenge' | 'battle' | 'ended';
export interface Trap { tile: number; owner: number; turns: number }
/** 속성 깃발(1:1 대결): side = 차지한 편(아직 아무도 없으면 null) */
export interface FlagState { tile: number; el: Element; side: number | null }

// ── 이야기 판(혼자 하는 판, 단계 정보는 src/shared/story.ts) ──
/** 졸개 몬스터가 쓰러지며 주는 것: 기술 게이지, 체력, 카드 1장 */
export type MonDrop = 'gauge' | 'heal' | 'card';
/**
 * 이야기 판 몬스터. 칸에 서 있다가 그 칸을 지나가거나 멈춘 팀과 꼭 싸운다(덤빌지 고르지 않는다, 부엉이가 지켜 주면 졸개는 그냥 지나간다).
 * kind: 그림·이름(story.ts 의 MONSTERS). 졸개는 한 번 지면 사라지고, 보스(boss)는 체력(hp)이 0 이 될 때까지 골 칸을 지킨다.
 * dice·add: 몬스터의 전투 주사위 수와 더하는 값, power: 이겼을 때 주는 피해(+ 차이의 절반).
 * next: 보스의 두 번째 모습. 체력이 0 이 되면 한 번 변신해(form 2) 이 값으로 다시 일어난다(남은 피해는 넘어가지 않는다).
 */
export interface Monster {
  id: number; kind: string; tile: number; dice: number; add: number; power: number; drop?: MonDrop; boss?: boolean; hp?: number; maxHp?: number;
  next?: MonForm; form?: number;
}
/** 보스의 두 번째 모습: 체력·전투 주사위 수·더하는 값·피해 */
export interface MonForm { hp: number; dice: number; add: number; power: number }
/** 이야기 판 단계를 여는 값(createGame 의 opts.story). rounds: 턴 제한, from: 출발 칸(없으면 판의 출발), bomb: 물폭탄 피해(없으면 물폭탄 없음) */
export interface StorySetup { stage: string; rounds: number; from?: number; mons: Omit<Monster, 'id'>[]; bomb?: number }
/** 이야기 판이 끝났을 때: 깼는지, 쓴 턴, 쓰러뜨린 졸개 수, 남은 체력, 물폭탄 맞은 수, 몬스터에게 진 수(별 조건은 story.ts 의 starsOf) */
export interface StoryResult { clear: boolean; turns: number; kills: number; hp: number; maxHp: number; bombHits: number; losses: number }
/** 물폭탄: tile 에 놓였다가 내 차례가 끝날 때 터진다(그 칸에 서 있으면 damage). 터지면 다음 물폭탄을 바로 놓는다 */
export interface StoryState { stage: string; rounds: number; mons: Monster[]; bomb: { damage: number; tile: number | null } | null; kills: number; bombHits: number; losses: number; result?: StoryResult }
/** 몬스터 싸움의 몬스터 쪽: damage = 보스에게 준 피해, hpAfter = 보스 남은 체력(졸개는 0) */
export interface MonSide { dice: number[]; changed: number[]; add: number; before: number; total: number; damage: number; hpAfter: number }

export type Pick = { k: 'none' } | { k: 'card'; slot: number } | { k: 'skill'; idx: number };

export interface BattleState {
  id: number;
  /** 덤빈 팀(공격) */
  a: number;
  /** 막는 팀(수비) */
  b: number;
  tile: number;
  /** 이긴 뒤: land = 멈춘 칸 효과, continue = 남은 칸 계속 이동 */
  resume: 'land' | 'continue';
  steps: number;
  forced: boolean;
  /** 밀어주기로 밀려 가다 지나친 상대와의 피할 수 없는 전투 */
  pushed?: boolean;
  /** 무작위로 나온 카드·기술(덤빈 팀, 막는 팀) */
  picks: [Pick, Pick];
}

export interface GameState {
  v: 3;
  board: string;
  mode: ModeId;
  rng: number;
  round: number;
  turn: number;
  phase: Phase;
  usedItem: boolean;
  usedSkill: boolean;
  /** 이번 턴 이동 주사위 추가 개수(신발 등) */
  turnDice: number;
  /** 이번 턴 이동 칸 추가(로켓 신발) */
  turnSteps: number;
  /** 이번 턴에 물살을 탔는지(한 턴에 1번) */
  boosted: boolean;
  /**
   * 진행 중인 이동(남은 칸). seat: 움직이는 자리(없으면 차례인 사람, 밀어주기로 밀린 편이면 그 자리).
   * recheck: 지금 선 칸을 다시 지나가는 칸으로 본다(밀어 준 뒤 이어 갈 때, 같은 칸의 다른 우리 편·상대)
   */
  move: { seat?: number; steps: number; choice?: number; recheck?: boolean } | null;
  /** 먼저 굴리는 자리(차례는 여기서부터 자리 번호 순, 이 자리 차례가 오면 라운드가 바뀐다). 개인전·1:1 대결은 0 */
  first?: number;
  /** 팀전 선공 주사위: 빨강·파랑으로 칠한 면 가운데 나온 면(1~6)과 그 색의 편(FIRST_DIE) */
  firstRoll?: { face: number; side: number };
  /** 밀어주기로 잠깐 멈춘 이동들(밀린 편의 이동이 끝나면 맨 뒤 것부터 이어 간다) */
  resume?: { seat: number; steps: number }[];
  /** 이번 턴에 이미 밀어 준 자리(한 턴에 한 번) */
  helped?: number[];
  /** 갈림길 선택 대기 */
  pending: { steps: number; options: number[] } | null;
  /** 상대를 지나가는 중: 덤빌지 고르기 */
  challenge: { foe: number; tile: number } | null;
  battle: BattleState | null;
  battleSeq: number;
  weather: Element | null;
  traps: Trap[];
  /** 속성 깃발(둥근 판만, 다른 판은 빈 목록) */
  flags: FlagState[];
  players: PlayerState[];
  /** 탈락한 순서(자리 번호) */
  outs: number[];
  winner: number | null;
  /** 끝났을 때 순위(자리 번호) */
  ranking: number[] | null;
  /** 이야기 판만: 몬스터·물폭탄·턴 제한 */
  story?: StoryState;
}

export type Action =
  | { t: 'roll' }
  | { t: 'item'; slot: number }
  | { t: 'skill'; idx: number }
  | { t: 'branch'; choice: number }
  | { t: 'challenge'; fight: boolean };

export interface BattleSide {
  seat: number;
  role: 'atk' | 'def';
  /** 싸운 캐릭터(공격 자리 또는 수비 자리) */
  char: CharId;
  /** 작전 자리 캐릭터 */
  helper: CharId;
  dice: number[];
  /** 슈퍼스타·저격으로 바뀐 주사위 자리 */
  changed: number[];
  wit: number;
  weather: number;
  /** 인연으로 더한 값 */
  bond: number;
  /** 기술로 더한 값 */
  bonus: number;
  /** 악마로 바뀌기 전 값 */
  before: number;
  total: number;
  pick: { card?: ItemId; skill?: CharId; cost?: number } | null;
  damage: number;
  blocked: 'shield' | 'guard' | null;
  push: number;
  hpAfter: number;
}

export type FateResult = 'lucky' | 'back3' | 'back6' | 'start';

export type GameEvent =
  | { e: 'turn'; seat: number; round: number }
  | { e: 'skip'; seat: number; left: number }
  | { e: 'roll'; seat: number; dice: number[]; total: number; luck: Luck; bonus: number }
  | { e: 'move'; seat: number; path: number[] }
  | { e: 'branch'; seat: number; options: number[]; steps: number }
  | { e: 'meet'; seat: number; foe: number; tile: number; steps: number }
  | { e: 'pass'; seat: number; foe: number }
  /** boss: 이야기 판 보스를 이겼지만 아직 버티는 보스에게 튕겨 나감 */
  | { e: 'push'; seat: number; path: number[]; reason: PushReason }
  /** 팀전 밀어주기: seat 이 지나치며 우리 편 ally 를 steps 칸 보냄(left = 내 남은 칸, 나는 그대로 다 간다). 밀린 편의 이동은 뒤따르는 move 등 */
  | { e: 'help'; seat: number; ally: number; left: number; steps: number }
  | { e: 'jump'; seat: number; to: number; reason: 'warp' | 'fate' }
  | { e: 'boost'; seat: number; steps: number }
  | { e: 'tile'; seat: number; tile: number; kind: TileType; gauge?: number; luck?: Luck; weather?: Element; lost?: number }
  | { e: 'joker'; seat: number; tile: number; as: TileType }
  | { e: 'fate'; seat: number; dice: [number, number]; result: FateResult }
  | { e: 'jail'; seat: number; turns: number; needle: boolean }
  | { e: 'escape'; seat: number; dice: [number, number]; ok: boolean; left: number }
  | { e: 'draw'; seat: number; item?: ItemId; full?: boolean }
  | { e: 'item'; seat: number; item: ItemId; target?: number; heal?: number; tile?: number }
  | { e: 'skill'; seat: number; char: CharId; cost: number; heal?: number }
  | { e: 'trap'; seat: number; tile: number; owner: number; needle: boolean; turns: number }
  | { e: 'clash'; id: number; a: number; b: number; tile: number; forced: boolean; pushed?: boolean }
  | { e: 'battle'; id: number; tile: number; a: BattleSide; b: BattleSide; winner: 'a' | 'b'; rerolls: number; swapped: boolean }
  | { e: 'steal'; from: number; to: number; items: (ItemId | undefined)[] }
  | { e: 'out'; seat: number; by: number }
  | { e: 'finish'; seat: number }
  /** 속성 깃발 칸: from = 전에 차지했던 편(from 이 내 편이면 이미 내 깃발 → heal 만큼 회복) */
  | { e: 'flag'; seat: number; tile: number; el: Element; from: number | null; heal: number }
  /** 한 바퀴 돌아 내 출발 칸에 닿음(카드 1장은 뒤따르는 draw) */
  | { e: 'lap'; seat: number }
  /** 이야기 판: 몬스터와 마주침(싸움 결과는 뒤따르는 mfight) */
  | { e: 'mclash'; seat: number; mon: number; tile: number }
  /** 이야기 판 몬스터 싸움. me = 내 팀(공격 자리), foe = 몬스터. 끝까지 같으면 몬스터가 이긴다 */
  /** form: 두 번째 모습 보스면 2(이름·얼굴이 바뀐다) */
  | { e: 'mfight'; seat: number; mon: number; kind: string; tile: number; boss: boolean; me: BattleSide; foe: MonSide; winner: 'me' | 'mon'; rerolls: number; swapped: boolean; form?: number }
  /** 몬스터가 쓰러짐. drop: 준 것(카드는 뒤따르는 draw) */
  | { e: 'mdown'; seat: number; mon: number; kind: string; tile: number; boss: boolean; drop?: MonDrop; heal?: number; gauge?: number }
  /** 보스가 두 번째 모습으로 변신해 다시 일어남(hp: 새 체력 = 최대 체력) */
  | { e: 'mform'; seat: number; mon: number; kind: string; tile: number; form: number; hp: number; dice: number; add: number; power: number }
  /** 물폭탄을 tile 에 놓음(내 차례가 끝날 때 터진다). null 이면 놓을 칸이 없음 */
  | { e: 'bomb'; tile: number | null }
  /** 물폭탄이 터짐: 그 칸에 서 있던 팀(seat, 없으면 null)이 damage 만큼 */
  | { e: 'boom'; tile: number; seat: number | null; damage: number; hpAfter: number }
  /** side: 이긴 편(개인전은 이긴 자리). story: 이야기 판 결과 */
  | { e: 'end'; ranking: number[]; reason: EndReason; winner: number; side: number; story?: StoryResult };

export type PushReason = 'banana' | 'lose' | 'fate' | 'boss';

/** 판이 끝난 까닭: 골, 상대 탈락, 깃발 4개, 라운드 끝 */
export type EndReason = 'goal' | 'ko' | 'flags' | 'rounds';

// ── 보기(숨긴 정보 가리기) ──
/** 다른 팀의 카드는 장수만. 더미는 남은 장수만, 덱은 내 것만(다른 자리·관전은 빈 목록) */
export interface PlayerView extends Omit<PlayerState, 'hand' | 'deck' | 'pile'> { hand: (ItemId | null)[]; deck: ItemId[]; pile: number }
export type BattleView = Omit<BattleState, 'picks'>;
export interface GameView extends Omit<GameState, 'rng' | 'players' | 'battle'> { players: PlayerView[]; battle: BattleView | null }

/** 읽기만 하는 함수는 서버 상태(GameState)와 클라이언트가 받은 보기(GameView) 모두 받는다 */
export type AnyState = GameState | GameView;
type AnyPlayer = PlayerState | PlayerView;
export const boardOf = (s: AnyState): Board => BOARDS[s.board];
const tileOf = (s: AnyState, id: number): Tile => boardOf(s).tiles[id];

export function teamMaxHp(team: TeamMember[]): number {
  return team.reduce((sum, m) => sum + charStats(m.id, m.level).hp, 0);
}

/** 팀 공격력: 공격 자리 캐릭터 + 인연 */
export function teamPower(p: { team: TeamMember[]; bonds?: readonly BondId[] }): number {
  return charStats(p.team[0].id, p.team[0].level).power + bondFx(p.bonds).power;
}

/** bonds: false 면 인연을 켜지 않는다(정해진 흐름대로 가야 하는 튜토리얼 판). story: 이야기 판 단계(혼자 하는 판, 1명) */
export interface GameOptions { bonds?: boolean; story?: StorySetup }

export function createGame(setups: PlayerSetup[], seed: number, board = 'village', mode: ModeId = 'solo', opts: GameOptions = {}): GameState {
  const def = MODES[mode];
  if (!def) throw new Error('없는 판 방식입니다');
  const story = opts.story;
  if (story) {
    if (mode !== 'solo' || setups.length !== 1) throw new Error('이야기 판은 혼자 하는 개인전입니다');
  } else if (mode === 'solo' ? setups.length < 2 || setups.length > 4 : setups.length !== def.seats) {
    throw new Error(mode === 'solo' ? '2~4명이 필요합니다' : `${def.seats}명이 필요합니다`);
  }
  const b = BOARDS[board];
  if (!b) throw new Error('없는 판입니다');
  if (!!b.ring !== def.ring) throw new Error(`${def.name}에서 쓸 수 없는 판입니다`);
  const players: PlayerState[] = setups.map((su, seat) => {
    if (su.team.length !== 3) throw new Error('팀은 3명입니다');
    const bonds = opts.bonds === false ? [] : bondsOf(su.team);
    const fx = bondFx(bonds);
    const maxHp = teamMaxHp(su.team) + fx.hp;
    const start = b.starts?.[seat] ?? b.start;
    return {
      seat, side: sideOf(mode, seat), name: su.name, bot: su.bot, team: su.team.map((m) => ({ ...m })), bonds,
      hp: maxHp, maxHp, tile: start, trail: [start], hand: [], deck: setupDeck(su.deck), pile: [], gauge: Math.min(GAUGE_MAX, fx.gauge), skip: 0, jail: 0,
      luck: null, peace: 0, out: false, finished: false, stats: { wins: 0, kos: 0, battles: 0 },
    };
  });
  const s: GameState = {
    v: 3, board, mode, rng: seed >>> 0, round: 1, turn: 0, first: 0, phase: 'act', usedItem: false, usedSkill: false,
    turnDice: 0, turnSteps: 0, boosted: false, move: null, resume: [], helped: [], pending: null, challenge: null, battle: null,
    battleSeq: 0, weather: null, traps: [], flags: b.tiles.filter((t) => t.type === 'flag').map((t) => ({ tile: t.id, el: t.el ?? 'water', side: null })),
    players, outs: [], winner: null, ranking: null,
  };
  if (isTeamMode(s)) {
    // 선공 주사위: 나온 면의 색 편이 먼저 굴린다(그 편의 맨 앞자리부터, 차례는 두 편이 번갈아)
    const face = 1 + randomInt(s, 6);
    const side = FIRST_DIE[face - 1];
    s.firstRoll = { face, side };
    s.first = s.turn = players.find((p) => p.side === side)!.seat;
  }
  if (story) {
    s.story = {
      stage: story.stage, rounds: story.rounds, kills: 0, bombHits: 0, losses: 0,
      mons: story.mons.map((m, i) => ({ ...m, id: i + 1, ...(m.boss ? { hp: m.hp ?? m.maxHp ?? 1, maxHp: m.maxHp ?? m.hp ?? 1 } : {}) })),
      bomb: story.bomb ? { damage: story.bomb, tile: null } : null,
    };
    const from = story.from ?? b.start;
    players[0].tile = from;
    players[0].trail = [...b.route[from]];
  }
  for (const p of players) {
    // 늦게 굴리는 자리 보정(headStart)
    for (let i = 0; i < headStart(s, p.seat); i++) { p.tile = b.tiles[p.tile].next[0]; p.trail.push(p.tile); }
    for (let i = 0; i < HAND_START; i++) p.hand.push(nextCard(s, p));
  }
  if (s.story?.bomb) placeBomb(s);
  return s;
}

/**
 * 출발할 때 앞서 있는 칸 수(늦게 굴리는 자리 보정). 개인전은 HEAD_START, 팀전은 굴리는 순서(선공 자리부터 0, 1, 2…)만큼에
 * 나중에 굴리는 편이 SECOND_HEAD 칸(판 정보 secondHead 로 바꿀 수 있지만 지금은 모든 판이 같다)만큼 더. 둥근 판은 맞은편에서 출발하니 0.
 * 2026-12-18: 먼저 굴릴 편을 주사위 색으로 정하게 되면서 '빨강 편이 늘 먼저'가 없어졌고, 판마다 다르게 맞추던 칸(2~4칸)은 되돌렸다(6장).
 */
export function headStart(s: { board: string; mode?: ModeId; first?: number }, seat: number): number {
  const b = BOARDS[s.board];
  if (b.ring) return 0;
  const mode = s.mode ?? 'solo';
  if (!isTeamMode(s)) return HEAD_START[seat];
  const n = MODES[mode].seats;
  const first = s.first ?? 0;
  return (seat - first + n) % n + (sideOf(mode, seat) !== sideOf(mode, first) ? b.secondHead ?? SECOND_HEAD : 0);
}

/** 이 판의 마지막 라운드(이야기 판은 단계의 턴 제한. 혼자 하니 라운드 = 내 턴) */
export const roundsOf = (s: { mode?: ModeId; story?: { rounds: number } }): number =>
  (s.story ? s.story.rounds : (s.mode ?? 'solo') === 'duel' ? DUEL_ROUNDS : MAX_ROUNDS);
/** 자리의 출발 칸(둥근 판은 자리마다 다르다) */
export function startOf(s: AnyState, seat: number): number {
  const b = boardOf(s);
  return b.starts?.[seat] ?? b.start;
}
/** 자리가 도는 방향(둥근 판만 -1 이 있다) */
export function moveDir(s: AnyState, seat: number): number {
  return boardOf(s).dirs?.[seat] ?? 1;
}
/** 이 자리가 t 칸에서 갈 수 있는 다음 칸(둥근 판을 거꾸로 도는 자리는 번호가 하나 작은 칸) */
export function nextOf(s: AnyState, seat: number, t: Tile): number[] {
  const b = boardOf(s);
  if (b.ring && moveDir(s, seat) < 0) return [(t.id - 1 + b.tiles.length) % b.tiles.length];
  return t.next;
}
/** 그 편이 차지한 속성 깃발 수 */
export function flagCount(s: AnyState, side: number): number {
  return (s.flags ?? []).filter((f) => f.side === side).length;
}

/** 지금 행동해야 하는 자리(전투는 기다리지 않으므로 늘 차례인 자리 하나) */
export function waitingSeats(s: AnyState): number[] {
  if (s.phase === 'ended') return [];
  return [s.turn];
}

const alive = (p: AnyPlayer) => !p.out && !p.finished;

/** 팀전인지(같은 편이 있는지) */
export const isTeamMode = (s: { mode?: ModeId }): boolean => MODES[s.mode ?? 'solo'].sideSize > 1;
/** 승패로 끝나는 판인지(팀전·1:1 대결): 결과가 이김 1 · 짐 2 */
export const isVersus = (s: { mode?: ModeId }): boolean => MODES[s.mode ?? 'solo'].versus;
/** 두 자리가 서로 상대인지(같은 편이 아닌지) */
export function areFoes(s: AnyState, a: number, b: number): boolean {
  return a !== b && s.players[a].side !== s.players[b].side;
}

/** 골에 가장 가까운 상대 편(바나나·거북 대상) */
export function leaderFoe(s: AnyState, seat: number): number | null {
  const b = boardOf(s);
  let best: number | null = null;
  for (const o of s.players) {
    if (!areFoes(s, seat, o.seat) || !alive(o)) continue;
    if (best === null || b.dist[o.tile] < b.dist[s.players[best].tile]) best = o.seat;
  }
  return best;
}

/** 내 차례 카드를 지금 쓸 수 있는지(못 쓰면 이유) */
export function itemBlockReason(s: AnyState, seat: number, slot: number): string | null {
  const p = s.players[seat];
  const item = p.hand[slot];
  if (!item) return '카드가 없습니다';
  const def = ITEMS[item];
  if (def.use === 'auto') return '이 카드는 필요할 때 저절로 쓰입니다';
  if (def.use === 'battle') return '전투 때 무작위로 나오는 카드입니다';
  if (s.phase !== 'act' || s.turn !== seat) return '내 차례에 주사위를 굴리기 전에만 쓸 수 있습니다';
  if (s.usedItem) return '카드는 한 턴에 한 장만 쓸 수 있습니다';
  if (item === 'shoe' && p.jail > 0) return '감옥에서는 쓸 수 없습니다';
  if (item === 'ginseng' && p.hp >= p.maxHp) return '체력이 가득 찼습니다';
  if (item === 'owl' && p.peace > 0) return '이미 부엉이가 지켜 주고 있습니다';
  if (item === 'turtle' || item === 'banana') {
    const t = leaderFoe(s, seat);
    if (t === null) return '대상이 될 상대가 없습니다';
    if (item === 'banana' && s.players[t].trail.length <= 1) return '상대가 출발점에 있습니다';
  }
  if (item === 'balloon') {
    if (s.story) return '이야기 판에서는 쓸 수 없습니다';
    const t = tileOf(s, p.tile);
    if (t.type === 'start' || t.type === 'goal') return '출발·골 칸에는 놓을 수 없습니다';
  }
  return null;
}

/** 내 차례 기술을 지금 쓸 수 있는지 */
export function skillBlockReason(s: AnyState, seat: number, idx: number): string | null {
  const p = s.players[seat];
  const m = p.team[idx];
  if (!m) return '기술이 없습니다';
  const sk = CHARACTERS[m.id].skill;
  if (sk.when === 'battle') return '전투 때 무작위로 나오는 기술입니다';
  if (s.phase !== 'act' || s.turn !== seat) return '내 차례에 주사위를 굴리기 전에만 쓸 수 있습니다';
  if (s.usedSkill) return '기술은 한 턴에 한 번만 쓸 수 있습니다';
  if (p.gauge < sk.cost) return `기술 게이지가 모자랍니다 (${p.gauge}/${sk.cost}%)`;
  if ((m.id === 'bazzi' || m.id === 'mos') && p.jail > 0) return '감옥에서는 쓸 수 없습니다';
  if (m.id === 'uni' && p.hp >= p.maxHp) return '체력이 가득 찼습니다';
  if (m.id === 'sue' && p.hp >= p.maxHp && p.hand.length >= HAND_MAX) return '체력과 카드가 가득 찼습니다';
  return null;
}

/**
 * 전투 때 나올 수 있는 것: '안 씀' + 손에 든 전투 카드(같은 카드는 하나로 친다) + 게이지가 되는 전투 기술.
 * 사람이 고르지 않고 이 가운데 하나가 같은 확률로 나온다(사용자 2026-12-17: 모든 유저 무조건 무작위, 운빨 게임).
 */
export function battleChoices(p: AnyPlayer): Pick[] {
  const out: Pick[] = [{ k: 'none' }];
  const seen = new Set<ItemId>();
  p.hand.forEach((item, slot) => {
    if (!item || ITEMS[item].use !== 'battle' || seen.has(item)) return;
    seen.add(item);
    out.push({ k: 'card', slot });
  });
  p.team.forEach((m, idx) => {
    const sk = CHARACTERS[m.id].skill;
    if (sk.when === 'battle' && p.gauge >= sk.cost) out.push({ k: 'skill', idx });
  });
  return out;
}

/** 날씨 보정: 싸우는 캐릭터 속성과 같으면 +2, 약한 속성이면 -2 */
export function weatherMod(weather: Element | null, char: CharId): number {
  if (!weather) return 0;
  const el = CHARACTERS[char].el;
  if (el === weather) return WEATHER_BONUS;
  if (ELEMENT_RIVAL[el] === weather) return -WEATHER_BONUS;
  return 0;
}

/** 인연으로 더하는 전투 값: 덤빌 때(atk)·막을 때(def) */
export function bondBattle(p: { bonds?: readonly BondId[] }, role: 'atk' | 'def'): number {
  const fx = bondFx(p.bonds);
  return role === 'atk' ? fx.atk : fx.def;
}

/** 전투에 쓰는 값(카드·기술 빼고): 주사위 수와 더하는 값(작전·날씨·인연) */
export function battleBase(s: AnyState, seat: number, role: 'atk' | 'def'): { char: CharId; dice: number; add: number } {
  const p = s.players[seat];
  const m = p.team[role === 'atk' ? 0 : 1];
  const st = charStats(m.id, m.level);
  const helper = p.team[2];
  return { char: m.id, dice: role === 'atk' ? st.atk : st.def, add: charStats(helper.id, helper.level).wit + weatherMod(s.weather, m.id) + bondBattle(p, role) };
}

/** 행동 하나를 처리한다. 상태를 직접 바꾸고 일어난 일을 이벤트로 돌려준다. */
export function act(s: GameState, seat: number, a: Action): { ok: true; events: GameEvent[] } | { ok: false; error: string } {
  if (s.phase === 'ended') return { ok: false, error: '판이 끝났습니다' };
  if (!a || typeof a !== 'object') return { ok: false, error: '잘못된 행동입니다' };
  const ev: GameEvent[] = [];

  if (s.turn !== seat) return { ok: false, error: '내 차례가 아닙니다' };
  const p = s.players[seat];

  switch (a.t) {
    case 'item': {
      const why = itemBlockReason(s, seat, a.slot);
      if (why) return { ok: false, error: why };
      useItem(s, p, a.slot, ev);
      return { ok: true, events: ev };
    }
    case 'skill': {
      const why = skillBlockReason(s, seat, a.idx);
      if (why) return { ok: false, error: why };
      useTurnSkill(s, p, a.idx, ev);
      return { ok: true, events: ev };
    }
    case 'roll': {
      if (s.phase !== 'act') return { ok: false, error: s.phase === 'branch' ? '갈림길을 먼저 골라 주세요' : '덤빌지 먼저 골라 주세요' };
      roll(s, p, ev);
      return { ok: true, events: ev };
    }
    case 'branch': {
      if (s.phase !== 'branch' || !s.pending || !s.move) return { ok: false, error: '지금은 고를 갈림길이 없습니다' };
      const { options } = s.pending;
      if (!Number.isInteger(a.choice) || a.choice < 0 || a.choice >= options.length) return { ok: false, error: '잘못된 선택입니다' };
      s.move.choice = options[a.choice];
      s.pending = null;
      s.phase = 'act';
      advance(s, ev);
      return { ok: true, events: ev };
    }
    case 'challenge': {
      if (s.phase !== 'challenge' || !s.challenge) return { ok: false, error: '지금은 덤빌 상대가 없습니다' };
      const foe = s.players[s.challenge.foe];
      s.challenge = null;
      s.phase = 'act';
      if (a.fight) startBattle(s, p, foe, 'continue', false, ev);
      else { ev.push({ e: 'pass', seat, foe: foe.seat }); advance(s, ev); }
      return { ok: true, events: ev };
    }
    default:
      return { ok: false, error: '잘못된 행동입니다' };
  }
}

// ── 이동 ──
function rollDie(s: GameState, luck: Luck): number {
  if (luck === 'hi') return 4 + randomInt(s, 3);
  if (luck === 'lo') return 1 + randomInt(s, 3);
  return 1 + randomInt(s, 6);
}

function roll(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  if (p.jail > 0) {
    const dice: [number, number] = [1 + randomInt(s, 6), 1 + randomInt(s, 6)];
    if (dice[0] === dice[1]) {
      p.jail = 0;
      ev.push({ e: 'escape', seat: p.seat, dice, ok: true, left: 0 });
      s.move = { steps: dice[0] + dice[1] };
      advance(s, ev);
    } else {
      p.jail--;
      ev.push({ e: 'escape', seat: p.seat, dice, ok: false, left: p.jail });
      endTurn(s, ev);
    }
    return;
  }
  const luck = p.luck;
  p.luck = null;
  const dice = Array.from({ length: 1 + s.turnDice }, () => rollDie(s, luck));
  const total = dice.reduce((a, b) => a + b, 0) + s.turnSteps;
  ev.push({ e: 'roll', seat: p.seat, dice, total, luck, bonus: s.turnSteps });
  s.move = { steps: total };
  advance(s, ev);
}

function foeAt(s: GameState, p: PlayerState, tile: number): PlayerState | null {
  if (p.peace > 0) return null;
  return s.players.find((o) => areFoes(s, p.seat, o.seat) && alive(o) && o.tile === tile && o.peace === 0) ?? null;
}

/** 이 칸에서 나를 잡는 함정(같은 편이 놓은 것은 걸리지 않는다) */
function trapFor(s: GameState, p: PlayerState, tile: number): Trap | undefined {
  return s.traps.find((tr) => tr.tile === tile && areFoes(s, tr.owner, p.seat));
}

/** 지금 움직이는 사람: 보통은 차례인 사람, 밀어주기로 밀린 편이 가는 동안은 그 편 */
const moverOf = (s: GameState): PlayerState => s.players[s.move?.seat ?? s.turn];

/**
 * s.move 의 남은 칸만큼 한 칸씩 간다.
 * 멈추는 곳: 갈림길(고르기), 상대를 지나갈 때(덤빌지 고르기, 결투장이면 바로 전투), 물풍선 함정, 골.
 * 밀어주기로 밀린 편(차례가 아닌 사람)은 갈림길을 무작위로 고르고 지나치는 상대와 무조건 싸운다(고를 것이 없다).
 */
function advance(s: GameState, ev: GameEvent[]): void {
  const p = moverOf(s);
  const mv = s.move!;
  const pushed = p.seat !== s.turn;
  let path: number[] = [];
  const flush = () => { if (path.length) { ev.push({ e: 'move', seat: p.seat, path }); path = []; } };
  if (mv.recheck) {
    mv.recheck = false;
    if (mv.steps > 0 && passBy(s, p, p.tile, ev, flush)) return;
  }
  while (mv.steps > 0) {
    const next = nextOf(s, p.seat, tileOf(s, p.tile));
    if (next.length === 0) { mv.steps = 0; break; }
    let nxt: number;
    if (mv.choice !== undefined) { nxt = mv.choice; mv.choice = undefined; }
    else if (next.length > 1 && pushed) nxt = next[randomInt(s, next.length)];
    else if (next.length > 1) {
      flush();
      s.phase = 'branch';
      s.pending = { steps: mv.steps, options: [...next] };
      ev.push({ e: 'branch', seat: p.seat, options: [...next], steps: mv.steps });
      return;
    } else nxt = next[0];
    p.tile = nxt;
    p.trail.push(nxt);
    path.push(nxt);
    mv.steps--;
    p.gauge = Math.min(GAUGE_MAX, p.gauge + GAUGE_PER_STEP);
    const t = tileOf(s, nxt);
    if (t.type === 'goal') {
      flush();
      // 이야기 판: 보스가 골 칸을 지키고 있으면 보스와 싸운다
      const boss = bossAt(s, nxt);
      if (boss) { startMonFight(s, p, boss, 'goal', ev); return; }
      s.move = null;
      finish(s, p, ev);
      return;
    }
    if (boardOf(s).ring) {
      if (p.trail.length > TRAIL_KEEP) p.trail.splice(0, p.trail.length - TRAIL_KEEP);
      // 한 바퀴: 내 출발 칸에 닿으면 카드 1장
      if (nxt === startOf(s, p.seat)) { flush(); ev.push({ e: 'lap', seat: p.seat }); drawCard(s, p, ev); }
    }
    const trap = trapFor(s, p, nxt);
    if (trap) {
      flush();
      s.move = null;
      springTrap(s, p, trap, ev);
      endTurn(s, ev);
      return;
    }
    if (mv.steps > 0 && passBy(s, p, nxt, ev, flush)) return;
  }
  flush();
  s.move = null;
  land(s, p, ev);
}

/**
 * 남은 칸이 있는 채로 tile 을 지나갈 때. 멈추면(밀어주기·덤빌지 고르기·전투) true.
 * 팀전 밀어주기: 그 칸의 우리 편을 내 남은 칸의 반(내림)만큼 먼저 보낸다. 나는 남은 칸을 그대로 갖고 기다렸다가,
 * 밀린 편의 이동(전투·함정·멈춘 칸 효과까지)이 끝나면 이 칸부터 이어 간다(s.resume, endTurn).
 * 미는 것은 주사위를 던진 사람뿐(밀린 편은 밀지 않는다). 물풍선에 갇혔거나 감옥에 있는 편, 이번 턴에 이미 밀린 편은 밀지 않고,
 * 남은 칸이 1칸이면 밀지 않는다.
 */
function passBy(s: GameState, p: PlayerState, tile: number, ev: GameEvent[], flush: () => void): boolean {
  const mv = s.move!;
  const mon = monAt(s, p, tile);
  if (mon) { flush(); startMonFight(s, p, mon, 'continue', ev); return true; }
  const ally = pushTarget(s, p, tile);
  if (ally) {
    flush();
    const steps = Math.floor(mv.steps / 2);
    (s.helped ??= []).push(ally.seat);
    (s.resume ??= []).push({ seat: p.seat, steps: mv.steps });
    ev.push({ e: 'help', seat: p.seat, ally: ally.seat, left: mv.steps, steps });
    s.move = { seat: ally.seat, steps };
    advance(s, ev);
    return true;
  }
  const foe = foeAt(s, p, tile);
  if (!foe) return false;
  flush();
  if (tileOf(s, tile).type === 'arena') { startBattle(s, p, foe, 'continue', true, ev); return true; }
  if (p.seat !== s.turn) { startBattle(s, p, foe, 'continue', false, ev, true); return true; }
  s.phase = 'challenge';
  s.challenge = { foe: foe.seat, tile };
  ev.push({ e: 'meet', seat: p.seat, foe: foe.seat, tile, steps: mv.steps });
  return true;
}

function pushTarget(s: GameState, p: PlayerState, tile: number): PlayerState | null {
  // 주사위를 던진 사람만 민다(밀린 편은 다른 우리 편을 밀지 않는다, 사용자 2026-12-18)
  if (!isTeamMode(s) || boardOf(s).ring || !s.move || s.move.steps < 2 || p.seat !== s.turn) return null;
  const busy = new Set([s.turn, ...(s.resume ?? []).map((r) => r.seat), ...(s.helped ?? [])]);
  return s.players.find((a) => a.seat !== p.seat && !areFoes(s, p.seat, a.seat) && a.tile === tile && alive(a)
    && a.skip === 0 && a.jail === 0 && !busy.has(a.seat)) ?? null;
}

/** 멈춘 칸: 상대가 있으면 전투, 없으면 발판 효과 */
function land(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  const t = tileOf(s, p.tile);
  if (s.story && t.type !== 'start') {
    // 이야기 판: 멈춘 칸의 몬스터(골 칸에 그대로 있으면 보스와 다시)
    const mon = t.type === 'goal' ? bossAt(s, p.tile) : monAt(s, p, p.tile);
    if (mon) { startMonFight(s, p, mon, t.type === 'goal' ? 'goal' : 'land', ev); return; }
  }
  if (t.type !== 'start') {
    const foe = foeAt(s, p, p.tile);
    if (foe) { startBattle(s, p, foe, 'land', false, ev); return; }
  }
  tileEffect(s, p, t.type, t, ev);
}

/** 발판 효과. 끝나면 턴을 넘긴다(물살은 이어서 이동) */
function tileEffect(s: GameState, p: PlayerState, kind: TileType, t: Tile, ev: GameEvent[]): void {
  const base = { e: 'tile' as const, seat: p.seat, tile: t.id, kind };
  switch (kind) {
    case 'item':
      ev.push(base);
      drawCard(s, p, ev);
      break;
    case 'bless':
      ev.push(base);
      if (p.hand.length >= HAND_MAX) ev.push({ e: 'draw', seat: p.seat, full: true });
      while (p.hand.length < HAND_MAX) drawCard(s, p, ev);
      break;
    case 'curse': {
      const lost = p.hand.length;
      p.hand = [];
      ev.push({ ...base, lost });
      break;
    }
    case 'boost': {
      if (s.boosted) { ev.push(base); break; }
      s.boosted = true;
      const steps = t.n ?? 3;
      ev.push({ e: 'boost', seat: p.seat, steps });
      s.move = { seat: p.seat, steps };
      advance(s, ev);
      return;
    }
    case 'jail':
      enterJail(p, ev);
      break;
    case 'warp': {
      const to = t.pair!;
      p.tile = to;
      p.trail = [...boardOf(s).route[to]];
      ev.push({ e: 'jump', seat: p.seat, to, reason: 'warp' });
      break;
    }
    case 'fate': {
      const dice: [number, number] = [1 + randomInt(s, 6), 1 + randomInt(s, 6)];
      const diff = Math.abs(dice[0] - dice[1]);
      const result: FateResult = diff === 0 ? 'lucky' : diff <= 2 ? 'back3' : diff <= 4 ? 'back6' : 'start';
      ev.push({ e: 'fate', seat: p.seat, dice, result });
      if (result === 'lucky') { drawCard(s, p, ev); drawCard(s, p, ev); }
      else if (result === 'back3') pushBack(p, 3, 'fate', ev);
      else if (result === 'back6') pushBack(p, 6, 'fate', ev);
      else {
        const start = startOf(s, p.seat);
        p.tile = start;
        p.trail = [start];
        ev.push({ e: 'jump', seat: p.seat, to: start, reason: 'fate' });
      }
      break;
    }
    case 'gauge': {
      const before = p.gauge;
      p.gauge = Math.min(GAUGE_MAX, p.gauge + GAUGE_TILE);
      ev.push({ ...base, gauge: p.gauge - before });
      break;
    }
    case 'lucky':
    case 'unlucky':
      p.luck = kind === 'lucky' ? 'hi' : 'lo';
      ev.push({ ...base, luck: p.luck });
      break;
    case 'weather':
      s.weather = t.el ?? null;
      ev.push({ ...base, weather: t.el });
      break;
    case 'arena':
      ev.push(base);
      break;
    case 'joker': {
      const as = JOKER_POOL[randomInt(s, JOKER_POOL.length)];
      ev.push({ e: 'joker', seat: p.seat, tile: t.id, as });
      tileEffect(s, p, as, t, ev);
      return;
    }
    case 'flag': {
      const f = s.flags.find((x) => x.tile === t.id);
      if (!f) { ev.push(base); break; }
      if (f.side === p.side) { ev.push({ e: 'flag', seat: p.seat, tile: t.id, el: f.el, from: f.side, heal: heal(p, FLAG_HEAL) }); break; }
      const from = f.side;
      f.side = p.side;
      ev.push({ e: 'flag', seat: p.seat, tile: t.id, el: f.el, from, heal: 0 });
      if (s.flags.every((x) => x.side === p.side)) { endGame(s, 'flags', p.seat, ev); return; }
      break;
    }
    default:
      break;
  }
  endTurn(s, ev);
}

function enterJail(p: PlayerState, ev: GameEvent[]): void {
  const needle = takeCard(p, 'needle');
  if (!needle) p.jail = JAIL_TURNS;
  ev.push({ e: 'jail', seat: p.seat, turns: needle ? 0 : JAIL_TURNS, needle });
}

function heal(p: PlayerState, amount: number): number {
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + Math.max(0, amount));
  return p.hp - before;
}

/** 판에 가져온 덱: 규칙에 맞으면 그대로, 아니면 기본 덱 */
function setupDeck(deck: ItemId[] | undefined): ItemId[] {
  if (!Array.isArray(deck)) return deckList(DEFAULT_DECK);
  const cards: DeckCards = {};
  for (const id of deck) {
    if (!(ITEM_IDS as readonly string[]).includes(id)) return deckList(DEFAULT_DECK);
    cards[id] = (cards[id] ?? 0) + 1;
  }
  return deckError(cards) ? deckList(DEFAULT_DECK) : [...deck];
}

/** 더미 맨 위 카드. 더미가 비었으면 덱을 섞어 새 더미를 만든다 */
function nextCard(s: GameState, p: PlayerState): ItemId {
  if (!p.pile.length) {
    const pile = [...p.deck];
    for (let i = pile.length - 1; i > 0; i--) {
      const j = randomInt(s, i + 1);
      [pile[i], pile[j]] = [pile[j], pile[i]];
    }
    p.pile = pile;
  }
  return p.pile.pop()!;
}

function drawCard(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  if (p.hand.length >= HAND_MAX) { ev.push({ e: 'draw', seat: p.seat, full: true }); return; }
  const pick = nextCard(s, p);
  p.hand.push(pick);
  ev.push({ e: 'draw', seat: p.seat, item: pick });
}

function takeCard(p: PlayerState, item: ItemId): boolean {
  const i = p.hand.indexOf(item);
  if (i < 0) return false;
  p.hand.splice(i, 1);
  return true;
}

/** 물풍선 함정에 걸림. 바늘이 있으면 저절로 빠져나온다 */
function springTrap(s: GameState, p: PlayerState, trap: Trap, ev: GameEvent[]): void {
  const needle = takeCard(p, 'needle');
  s.traps = s.traps.filter((t) => t !== trap);
  if (!needle) p.skip += trap.turns;
  ev.push({ e: 'trap', seat: p.seat, tile: p.tile, owner: trap.owner, needle, turns: needle ? 0 : trap.turns });
}

function pushBack(p: PlayerState, n: number, reason: PushReason, ev: GameEvent[]): void {
  const idx = Math.max(0, p.trail.length - 1 - n);
  const path = p.trail.slice(idx, p.trail.length - 1).reverse();
  if (!path.length) return;
  p.trail = p.trail.slice(0, idx + 1);
  p.tile = p.trail[p.trail.length - 1];
  ev.push({ e: 'push', seat: p.seat, path, reason });
}

function finish(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  p.finished = true;
  ev.push({ e: 'finish', seat: p.seat });
  endGame(s, 'goal', p.seat, ev);
}

/**
 * 순위: 승자 → 골인 → 살아남은 팀(골까지 남은 칸이 적은 순, 체력 비율) → 탈락한 팀(늦게 탈락한 순).
 * 팀전은 편끼리 묶는다: 맨 앞 사람의 편이 먼저(승자가 있으면 승자의 편), 편 안에서는 위 순서.
 */
export function standings(s: AnyState): number[] {
  const solo = soloStandings(s);
  if (!isTeamMode(s)) return solo;
  const sideRank = (seat: number) => solo.findIndex((o) => s.players[o].side === s.players[seat].side);
  return [...solo].sort((x, y) => sideRank(x) - sideRank(y) || solo.indexOf(x) - solo.indexOf(y));
}

/** 끝난 판에서 seat 의 결과: 개인전은 등수, 팀전은 이긴 편 1 · 진 편 2 */
export function resultPlace(s: AnyState, seat: number): number {
  const ranking = s.ranking ?? standings(s);
  if (!isTeamMode(s)) return ranking.indexOf(seat) + 1;
  return s.players[seat].side === s.players[ranking[0]].side ? 1 : 2;
}

function soloStandings(s: AnyState): number[] {
  const b = boardOf(s);
  const outAt = (seat: number) => s.outs.indexOf(seat);
  return [...s.players].sort((x, y) =>
    Number(y.seat === s.winner) - Number(x.seat === s.winner)
    || Number(y.finished) - Number(x.finished)
    || Number(x.out) - Number(y.out)
    || (x.out && y.out ? outAt(y.seat) - outAt(x.seat) : 0)
    || flagCount(s, y.side) - flagCount(s, x.side)
    || b.dist[x.tile] - b.dist[y.tile]
    || y.hp / y.maxHp - x.hp / x.maxHp
    || x.seat - y.seat,
  ).map((p) => p.seat);
}

function endGame(s: GameState, reason: EndReason, winner: number | null, ev: GameEvent[]): void {
  s.phase = 'ended';
  s.move = null;
  s.resume = [];
  s.pending = null;
  s.challenge = null;
  s.battle = null;
  s.winner = winner;
  s.ranking = standings(s);
  s.winner = s.ranking[0];
  if (s.story) {
    const p = s.players[0];
    s.story.result = { clear: reason === 'goal', turns: Math.min(s.round, s.story.rounds), kills: s.story.kills, hp: p.hp, maxHp: p.maxHp, bombHits: s.story.bombHits, losses: s.story.losses ?? 0 };
  }
  ev.push({ e: 'end', ranking: [...s.ranking], reason, winner: s.winner, side: s.players[s.winner].side, ...(s.story?.result ? { story: { ...s.story.result } } : {}) });
}

/** 지금 움직이던 사람의 일이 끝남: 밀어주기로 멈춰 둔 이동이 있으면 그것부터 이어 가고, 없으면 다음 차례로 */
function endTurn(s: GameState, ev: GameEvent[]): void {
  if (s.phase === 'ended') return;
  const back = s.resume?.pop();
  if (back) {
    s.phase = 'act';
    s.pending = null;
    s.challenge = null;
    s.battle = null;
    s.move = { seat: back.seat, steps: back.steps, recheck: true };
    if (!alive(s.players[back.seat])) { s.move = null; endTurn(s, ev); return; }
    advance(s, ev);
    return;
  }
  s.helped = [];
  const me = s.players[s.turn];
  if (me.peace > 0) me.peace--;
  // 이야기 판 물폭탄: 내 차례가 끝날 때 터지고 다음 것을 놓는다
  if (s.story?.bomb && bombTurn(s, ev)) return;
  s.move = null;
  s.pending = null;
  s.challenge = null;
  s.battle = null;
  const n = s.players.length;
  for (let guard = 0; guard < n * 8; guard++) {
    s.turn = (s.turn + 1) % n;
    if (s.turn === (s.first ?? 0)) {
      s.round++;
      if (s.round > roundsOf(s)) { endGame(s, 'rounds', null, ev); return; }
    }
    // 함정은 놓은 사람의 다음 턴이 오면 사라진다
    s.traps = s.traps.filter((t) => t.owner !== s.turn);
    const p = s.players[s.turn];
    if (!alive(p)) continue;
    if (p.skip > 0) {
      p.skip--;
      ev.push({ e: 'skip', seat: p.seat, left: p.skip });
      continue;
    }
    break;
  }
  s.phase = 'act';
  s.usedItem = false;
  s.usedSkill = false;
  s.turnDice = 0;
  s.turnSteps = 0;
  s.boosted = false;
  ev.push({ e: 'turn', seat: s.turn, round: s.round });
}

// ── 카드·기술(내 차례) ──
function useItem(s: GameState, p: PlayerState, slot: number, ev: GameEvent[]): void {
  const item = p.hand[slot];
  p.hand.splice(slot, 1);
  s.usedItem = true;
  switch (item) {
    case 'shoe':
      s.turnDice++;
      ev.push({ e: 'item', seat: p.seat, item });
      break;
    case 'turtle': {
      const target = s.players[leaderFoe(s, p.seat)!];
      target.luck = 'lo';
      ev.push({ e: 'item', seat: p.seat, item, target: target.seat });
      break;
    }
    case 'balloon':
      s.traps = s.traps.filter((t) => t.tile !== p.tile);
      s.traps.push({ tile: p.tile, owner: p.seat, turns: 1 });
      ev.push({ e: 'item', seat: p.seat, item, tile: p.tile });
      break;
    case 'banana': {
      const target = s.players[leaderFoe(s, p.seat)!];
      ev.push({ e: 'item', seat: p.seat, item, target: target.seat });
      pushBack(target, BANANA_STEPS, 'banana', ev);
      break;
    }
    case 'ginseng':
      ev.push({ e: 'item', seat: p.seat, item, heal: heal(p, HEAL_GINSENG) });
      break;
    case 'owl':
      p.peace = PEACE_TURNS;
      ev.push({ e: 'item', seat: p.seat, item });
      break;
    default:
      break;
  }
}

function useTurnSkill(s: GameState, p: PlayerState, idx: number, ev: GameEvent[]): void {
  const char = p.team[idx].id;
  const cost = CHARACTERS[char].skill.cost;
  p.gauge -= cost;
  s.usedSkill = true;
  switch (char) {
    case 'bazzi':
      s.turnDice++;
      ev.push({ e: 'skill', seat: p.seat, char, cost });
      break;
    case 'mos':
      s.turnSteps += 4;
      ev.push({ e: 'skill', seat: p.seat, char, cost });
      break;
    case 'uni':
      ev.push({ e: 'skill', seat: p.seat, char, cost, heal: heal(p, 10) });
      break;
    case 'sue':
      ev.push({ e: 'skill', seat: p.seat, char, cost, heal: heal(p, 6) });
      drawCard(s, p, ev);
      break;
    default:
      ev.push({ e: 'skill', seat: p.seat, char, cost });
      break;
  }
}

// ── 전투 ──
/** 둘 다 기다리지 않는다: 카드·기술을 무작위로 정하고 바로 결과를 낸다 */
function startBattle(s: GameState, a: PlayerState, b: PlayerState, resume: 'land' | 'continue', forced: boolean, ev: GameEvent[], pushed = false): void {
  s.phase = 'battle';
  s.battle = {
    id: ++s.battleSeq, a: a.seat, b: b.seat, tile: a.tile, resume, steps: s.move?.steps ?? 0, forced,
    picks: [randomPick(s, a), randomPick(s, b)],
  };
  if (pushed) s.battle.pushed = true;
  s.move = null;
  ev.push({ e: 'clash', id: s.battle.id, a: a.seat, b: b.seat, tile: a.tile, forced, ...(pushed ? { pushed } : {}) });
  resolveBattle(s, ev);
}

/** 나올 수 있는 것 가운데 하나(하나뿐이면 난수를 쓰지 않는다) */
function randomPick(s: GameState, p: PlayerState): Pick {
  const all = battleChoices(p);
  return all.length === 1 ? all[0] : all[randomInt(s, all.length)];
}

interface Mods { dice: number; flat: number; reroll: boolean; star: boolean; snipe: boolean; devil: boolean; shield: boolean; guard: boolean; loot: boolean }

function applyPick(p: PlayerState, pick: Pick | null): { mods: Mods; info: BattleSide['pick'] } {
  const mods: Mods = { dice: 0, flat: 0, reroll: false, star: false, snipe: false, devil: false, shield: false, guard: false, loot: false };
  if (!pick || pick.k === 'none') return { mods, info: null };
  if (pick.k === 'card') {
    const item = p.hand.splice(pick.slot, 1)[0];
    if (item === 'potion') mods.dice += 1;
    else if (item === 'shield') mods.shield = true;
    else if (item === 'devil') mods.devil = true;
    else if (item === 'star') mods.star = true;
    return { mods, info: { card: item } };
  }
  const char = p.team[pick.idx].id;
  const cost = CHARACTERS[char].skill.cost;
  p.gauge -= cost;
  switch (char) {
    case 'dao': mods.dice += 2; break;
    case 'dizni': mods.flat += 7; break;
    case 'marid': mods.reroll = true; break;
    case 'kephi': mods.guard = true; break;
    case 'ethi': mods.snipe = true; break;
    case 'lodumani': mods.loot = true; break;
    default: break;
  }
  return { mods, info: { skill: char, cost } };
}

function rollSet(s: GameState, n: number, reroll: boolean): number[] {
  const once = () => Array.from({ length: Math.max(1, n) }, () => 1 + randomInt(s, 6));
  const a = once();
  if (!reroll) return a;
  const b = once();
  const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
  return sum(b) > sum(a) ? b : a;
}

/** 값이 작은(big=false) 또는 큰 주사위 k개의 자리 */
function pickIdx(dice: number[], k: number, big: boolean): number[] {
  return dice.map((v, i) => ({ v, i })).sort((x, y) => (big ? y.v - x.v : x.v - y.v) || x.i - y.i).slice(0, k).map((x) => x.i);
}

function resolveBattle(s: GameState, ev: GameEvent[]): void {
  const bt = s.battle!;
  const A = s.players[bt.a];
  const B = s.players[bt.b];
  const pa = applyPick(A, bt.picks[0]);
  const pb = applyPick(B, bt.picks[1]);
  const baseA = battleBase(s, A.seat, 'atk');
  const baseB = battleBase(s, B.seat, 'def');
  const witA = charStats(A.team[2].id, A.team[2].level).wit;
  const witB = charStats(B.team[2].id, B.team[2].level).wit;
  const wA = weatherMod(s.weather, baseA.char);
  const wB = weatherMod(s.weather, baseB.char);
  const bA = bondBattle(A, 'atk');
  const bB = bondBattle(B, 'def');

  let rerolls = 0;
  let dA: number[] = [];
  let dB: number[] = [];
  let chA: number[] = [];
  let chB: number[] = [];
  let tA = 0;
  let tB = 0;
  let rawA = 0;
  let rawB = 0;
  const swapped = pa.mods.devil !== pb.mods.devil;
  for (;;) {
    dA = rollSet(s, baseA.dice + pa.mods.dice, pa.mods.reroll);
    dB = rollSet(s, baseB.dice + pb.mods.dice, pb.mods.reroll);
    chA = [];
    chB = [];
    if (pa.mods.star) for (const i of pickIdx(dA, 2, false)) { dA[i] = 6; chA.push(i); }
    if (pb.mods.star) for (const i of pickIdx(dB, 2, false)) { dB[i] = 6; chB.push(i); }
    if (pa.mods.snipe) for (const i of pickIdx(dB, 2, true)) { dB[i] = 1; chB.push(i); }
    if (pb.mods.snipe) for (const i of pickIdx(dA, 2, true)) { dA[i] = 1; chA.push(i); }
    const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
    rawA = Math.max(0, sum(dA) + witA + wA + bA + pa.mods.flat);
    rawB = Math.max(0, sum(dB) + witB + wB + bB + pb.mods.flat);
    [tA, tB] = swapped ? [rawB, rawA] : [rawA, rawB];
    if (tA !== tB || rerolls >= 5) break;
    rerolls++;
  }
  // 끝까지 같으면 막는 쪽이 이긴다
  const winner: 'a' | 'b' = tA > tB ? 'a' : 'b';
  const [W, L, wm, lm] = winner === 'a' ? [A, B, pa.mods, pb.mods] : [B, A, pb.mods, pa.mods];
  const diff = Math.abs(tA - tB);
  const blocked: BattleSide['blocked'] = lm.guard ? 'guard' : lm.shield ? 'shield' : null;
  // 피해: 이긴 팀 공격력 + 차이의 절반(크게 이길수록 더 아프다, 2026-12-17 밸런스)
  const damage = blocked ? 0 : teamPower(W) + Math.floor(diff / 2) + (wm.loot ? 4 : 0);
  const push = lm.guard ? 0 : Math.min(diff, MAX_PUSH);
  L.hp = Math.max(0, L.hp - damage);

  const side = (p: PlayerState, role: 'atk' | 'def', base: { char: CharId }, dice: number[], changed: number[], wit: number, weather: number, bond: number, mods: Mods, info: BattleSide['pick'], raw: number, total: number): BattleSide => ({
    seat: p.seat, role, char: base.char, helper: p.team[2].id, dice, changed: [...new Set(changed)], wit, weather, bond, bonus: mods.flat,
    before: raw, total, pick: info, damage: p === L ? damage : 0, blocked: p === L ? blocked : null,
    push: p === L && L.hp > 0 ? push : 0, hpAfter: p.hp,
  });
  ev.push({
    e: 'battle', id: bt.id, tile: bt.tile, winner, rerolls, swapped,
    a: side(A, 'atk', baseA, dA, chA, witA, wA, bA, pa.mods, pa.info, rawA, tA),
    b: side(B, 'def', baseB, dB, chB, witB, wB, bB, pb.mods, pb.info, rawB, tB),
  });
  A.stats.battles++;
  B.stats.battles++;
  W.stats.wins++;
  if (wm.loot && L.hand.length) {
    const taken: ItemId[] = [];
    for (let i = 0; i < 2 && L.hand.length && W.hand.length < HAND_MAX; i++) {
      const item = L.hand.splice(randomInt(s, L.hand.length), 1)[0];
      W.hand.push(item);
      taken.push(item);
    }
    if (taken.length) ev.push({ e: 'steal', from: L.seat, to: W.seat, items: taken });
  }
  s.battle = null;
  s.phase = 'act';
  if (L.hp <= 0) {
    retire(s, L, W, ev);
    if ((s.phase as Phase) === 'ended') return;
  } else if (push > 0) pushBack(L, push, 'lose', ev);

  if (winner === 'a' && alive(A)) {
    if (bt.resume === 'continue' && bt.steps > 0) {
      s.move = { seat: A.seat, steps: bt.steps };
      advance(s, ev);
      return;
    }
    if (bt.resume === 'land') {
      const t = tileOf(s, A.tile);
      tileEffect(s, A, t.type, t, ev);
      return;
    }
  }
  endTurn(s, ev);
}

/** 체력 0: 탈락. 개인전은 상대 2팀을 탈락시켰거나 혼자 남으면, 팀전은 상대 편이 모두 탈락하면 승리 */
function retire(s: GameState, p: PlayerState, by: PlayerState, ev: GameEvent[]): void {
  p.out = true;
  p.hp = 0;
  p.skip = 0;
  p.jail = 0;
  s.outs.push(p.seat);
  s.traps = s.traps.filter((t) => t.owner !== p.seat);
  by.stats.kos++;
  ev.push({ e: 'out', seat: p.seat, by: by.seat });
  const left = s.players.filter(alive);
  const sides = new Set(left.map((o) => o.side));
  if (!isTeamMode(s) && by.stats.kos >= KO_TO_WIN && alive(by)) endGame(s, 'ko', by.seat, ev);
  else if (sides.size <= 1) endGame(s, 'ko', alive(by) ? by.seat : left[0]?.seat ?? by.seat, ev);
}

// ── 이야기 판: 몬스터 싸움·물폭탄 ──
/** 몬스터에게 졌을 때 가장 많이 밀려나는 칸(싸움 차이만큼, 적어도 1칸. 철벽이면 0) */
export const MON_PUSH = 4;
/** 보스를 이겼지만 보스가 버티면 튕겨 나가는 칸 */
export const BOSS_BOUNCE = 3;
/** 졸개가 주는 것: 기술 게이지·체력 */
export const MON_GAUGE = 20;
export const MON_HEAL = 5;

/** 이 칸을 지키는 졸개(부엉이가 지켜 주면 없음) */
function monAt(s: GameState, p: PlayerState, tile: number): Monster | null {
  if (!s.story || p.peace > 0) return null;
  return s.story.mons.find((m) => !m.boss && m.tile === tile) ?? null;
}
/** 이 칸(골)을 지키는 보스 */
function bossAt(s: GameState, tile: number): Monster | null {
  return s.story?.mons.find((m) => m.boss && m.tile === tile) ?? null;
}

/**
 * 몬스터와 싸움: 덤빌지 고르지 않고 바로 싸운다. 내 팀은 보통 전투처럼(공격 자리 주사위 + 작전·날씨·인연, 무작위 카드·기술),
 * 몬스터는 정해 둔 주사위 + 더하는 값. 끝까지 같으면 몬스터가 이긴다.
 * 이기면: 졸개는 쓰러지고(주는 것을 받고) 남은 칸을 계속 가거나(continue) 멈춘 칸 효과(land). 보스는 공격력 + 차이의 절반만큼 체력이 줄고,
 *   0 이 되면 골인, 버티면 BOSS_BOUNCE 칸 튕겨 나간다. 두 번째 모습(next)이 있는 보스는 처음 0 이 되면 변신해 다시 일어난다(튕겨 나간다).
 * 지면: 몬스터 공격력 + 차이의 절반만큼 피해(방패·철벽은 0), 차이만큼(1~MON_PUSH칸) 밀려나고 차례가 끝난다. 체력이 0 이면 실패.
 */
function startMonFight(s: GameState, p: PlayerState, mon: Monster, resume: 'land' | 'continue' | 'goal', ev: GameEvent[]): void {
  const steps = s.move?.steps ?? 0;
  s.move = null;
  ev.push({ e: 'mclash', seat: p.seat, mon: mon.id, tile: mon.tile });
  const pk = applyPick(p, randomPick(s, p));
  const mods = pk.mods;
  const base = battleBase(s, p.seat, 'atk');
  const wit = charStats(p.team[2].id, p.team[2].level).wit;
  const w = weatherMod(s.weather, base.char);
  const bd = bondBattle(p, 'atk');
  const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
  const swapped = mods.devil;
  let rerolls = 0;
  let dP: number[] = [];
  let dM: number[] = [];
  let chP: number[] = [];
  let chM: number[] = [];
  let rawP = 0;
  let rawM = 0;
  let tP = 0;
  let tM = 0;
  for (;;) {
    dP = rollSet(s, base.dice + mods.dice, mods.reroll);
    dM = rollSet(s, mon.dice, false);
    chP = [];
    chM = [];
    if (mods.star) for (const i of pickIdx(dP, 2, false)) { dP[i] = 6; chP.push(i); }
    if (mods.snipe) for (const i of pickIdx(dM, 2, true)) { dM[i] = 1; chM.push(i); }
    rawP = Math.max(0, sum(dP) + wit + w + bd + mods.flat);
    rawM = Math.max(0, sum(dM) + mon.add);
    [tP, tM] = swapped ? [rawM, rawP] : [rawP, rawM];
    if (tP !== tM || rerolls >= 5) break;
    rerolls++;
  }
  const win = tP > tM;
  const diff = Math.abs(tP - tM);
  p.stats.battles++;
  let dealt = 0;
  let damage = 0;
  let push = 0;
  let blocked: BattleSide['blocked'] = null;
  if (win) {
    p.stats.wins++;
    if (mon.boss) {
      dealt = teamPower(p) + Math.floor(diff / 2) + (mods.loot ? 4 : 0);
      mon.hp = Math.max(0, (mon.hp ?? 0) - dealt);
    }
  } else {
    blocked = mods.guard ? 'guard' : mods.shield ? 'shield' : null;
    damage = blocked ? 0 : mon.power + Math.floor(diff / 2);
    p.hp = Math.max(0, p.hp - damage);
    push = mods.guard || p.hp <= 0 ? 0 : Math.max(1, Math.min(diff, MON_PUSH));
  }
  ev.push({
    e: 'mfight', seat: p.seat, mon: mon.id, kind: mon.kind, tile: mon.tile, boss: !!mon.boss, winner: win ? 'me' : 'mon', rerolls, swapped,
    ...((mon.form ?? 1) > 1 ? { form: mon.form } : {}),
    me: {
      seat: p.seat, role: 'atk', char: base.char, helper: p.team[2].id, dice: dP, changed: [...new Set(chP)], wit, weather: w, bond: bd, bonus: mods.flat,
      before: rawP, total: tP, pick: pk.info, damage, blocked, push, hpAfter: p.hp,
    },
    foe: { dice: dM, changed: [...new Set(chM)], add: mon.add, before: rawM, total: tM, damage: dealt, hpAfter: mon.boss ? mon.hp ?? 0 : win ? 0 : 1 },
  });
  const st = s.story!;
  if (!win) {
    st.losses = (st.losses ?? 0) + 1;
    if (p.hp <= 0) { storyOut(s, p, ev); return; }
    if (push > 0) pushBack(p, push, 'lose', ev);
    endTurn(s, ev);
    return;
  }
  if (mon.boss && (mon.hp ?? 0) <= 0 && mon.next) {
    // 두 번째 모습으로 변신: 체력·주사위가 새로 채워진다
    const nx = mon.next;
    delete mon.next;
    Object.assign(mon, { form: (mon.form ?? 1) + 1, hp: nx.hp, maxHp: nx.hp, dice: nx.dice, add: nx.add, power: nx.power });
    ev.push({ e: 'mform', seat: p.seat, mon: mon.id, kind: mon.kind, tile: mon.tile, form: mon.form!, hp: nx.hp, dice: nx.dice, add: nx.add, power: nx.power });
  }
  if (mon.boss && (mon.hp ?? 0) > 0) {
    pushBack(p, BOSS_BOUNCE, 'boss', ev);
    endTurn(s, ev);
    return;
  }
  // 몬스터가 쓰러짐
  st.mons = st.mons.filter((m) => m !== mon);
  const down: Extract<GameEvent, { e: 'mdown' }> = { e: 'mdown', seat: p.seat, mon: mon.id, kind: mon.kind, tile: mon.tile, boss: !!mon.boss };
  if (mon.boss) {
    ev.push(down);
    finish(s, p, ev);
    return;
  }
  st.kills++;
  p.stats.kos++;
  if (mon.drop === 'gauge') {
    const before = p.gauge;
    p.gauge = Math.min(GAUGE_MAX, p.gauge + MON_GAUGE);
    ev.push({ ...down, drop: 'gauge', gauge: p.gauge - before });
  } else if (mon.drop === 'heal') ev.push({ ...down, drop: 'heal', heal: heal(p, MON_HEAL) });
  else if (mon.drop === 'card') { ev.push({ ...down, drop: 'card' }); drawCard(s, p, ev); }
  else ev.push(down);
  if (resume === 'continue' && steps > 0) {
    s.move = { seat: p.seat, steps };
    advance(s, ev);
    return;
  }
  const t = tileOf(s, p.tile);
  tileEffect(s, p, t.type, t, ev);
}

/** 이야기 판 실패(체력 0) */
function storyOut(s: GameState, p: PlayerState, ev: GameEvent[]): void {
  p.out = true;
  p.hp = 0;
  p.skip = 0;
  p.jail = 0;
  s.outs.push(p.seat);
  ev.push({ e: 'out', seat: p.seat, by: -1 });
  endGame(s, 'ko', null, ev);
}

/** 물폭탄을 내 앞 2~7칸(본길 쪽, 골 칸은 빼고)에 놓는다. 갈림길에서 다른 길로 가면 피할 수 있다 */
function placeBomb(s: GameState, ev?: GameEvent[]): void {
  const bomb = s.story!.bomb!;
  const p = s.players[0];
  const far = 2 + randomInt(s, 6);
  let t = p.tile;
  let at: number | null = null;
  for (let i = 0; i < far; i++) {
    const next = tileOf(s, t).next;
    if (!next.length) break;
    t = next[0];
    if (tileOf(s, t).type === 'goal') break;
    at = t;
  }
  bomb.tile = at;
  ev?.push({ e: 'bomb', tile: at });
}

/** 내 차례 끝: 물폭탄이 터지고 다음 것을 놓는다. 물폭탄에 쓰러져 판이 끝나면 true */
function bombTurn(s: GameState, ev: GameEvent[]): boolean {
  const st = s.story!;
  const bomb = st.bomb!;
  if (bomb.tile !== null) {
    const tile = bomb.tile;
    const hit = s.players.find((o) => alive(o) && o.tile === tile) ?? null;
    if (hit) {
      hit.hp = Math.max(0, hit.hp - bomb.damage);
      st.bombHits++;
    }
    ev.push({ e: 'boom', tile, seat: hit?.seat ?? null, damage: hit ? bomb.damage : 0, hpAfter: hit?.hp ?? 0 });
    if (hit && hit.hp <= 0) { storyOut(s, hit, ev); return true; }
  }
  placeBomb(s, ev);
  return false;
}

/** seat 자리에서 보이는 상태: 다른 팀의 카드는 장수만. seat=-1은 관전 */
export function viewFor(s: GameState, seat: number): GameView {
  const { rng: _rng, players, battle, ...rest } = s;
  void _rng;
  let bv: BattleView | null = null;
  if (battle) {
    const { picks: _p, ...b } = battle;
    void _p;
    bv = structuredClone(b);
  }
  return {
    ...structuredClone(rest),
    battle: bv,
    players: players.map((p) => ({
      ...structuredClone(p),
      hand: p.seat === seat ? [...p.hand] : p.hand.map(() => null),
      deck: p.seat === seat ? [...p.deck] : [],
      pile: p.pile.length,
    })),
  };
}

/** seat 자리에 보낼 이벤트: 남이 뽑거나 뺏은 카드 종류는 가린다 */
export function eventFor(e: GameEvent, seat: number): GameEvent {
  if (e.e === 'draw' && e.seat !== seat && e.item) return { ...e, item: undefined };
  if (e.e === 'steal' && e.from !== seat && e.to !== seat) return { ...e, items: e.items.map(() => undefined) };
  return e;
}

export function charName(id: CharId): string { return CHARACTERS[id].name; }
