/**
 * 이야기 판(혼자 하는 판): 장·단계 정보, 몬스터, 별 조건, 보상, 대사.
 *
 * - 한 단계는 붐힐마을 판 위에 몬스터를 세워 두고 혼자 골까지 가는 판이다(규칙은 rules.ts 의 opts.story).
 * - 몬스터는 칸을 지키다가 그 칸을 지나가거나 멈춘 팀과 꼭 싸운다. 졸개는 한 번 지면 사라지고 작은 선물을 준다.
 *   보스는 골 칸을 지키며 체력이 0 이 될 때까지 버틴다.
 * - 별 3개: 깨기 + 단계마다 다른 조건 2개(starsOf). 별을 모으면 별 상자(STAR_BOXES)를 연다.
 * - 처음 깨면 다음 단계가 열리고 처음 보상, 다시 깨면 작은 보상(서버가 준다, server/game-server.ts).
 * - 장마다 판이 다르다(CHAPTERS.board): 1장 붐힐마을, 2장 포레스트.
 * - 2장 보스 대왕골렘은 두 모습(form2): 나무 몸의 체력이 0 이 되면 돌 몸으로 변신해 다시 일어난다(rules.ts 의 Monster.next).
 * - 그림은 붐힐 공식 에셋 070_monster(scripts/boomhill/build_assets.py 의 몬스터)만 쓴다.
 *   이야기와 이름은 붐힐 세계관(Boomhill lore: 포레스트의 맑은 물, 대왕골렘, 숲을 굴러다니는 바위 골렘, 마법 보석)을 따랐다.
 *
 * 2026-12-19 사용자 '이야기 판 1장 만들어줘', 같은 날 '이야기를 이어서 만들어줘'(2장).
 * 수치는 봇 시뮬레이션(scripts/story-balance.ts)으로 맞췄다.
 */
import type { BoardId, CharId } from './data.ts';
import type { Profile, ProfileResult } from './progression.ts';
import type { MonDrop, StoryResult, StorySetup } from './rules.ts';

export type MonKind = 'red' | 'orange' | 'purple' | 'slime' | 'skull' | 'seal' | 'acorn' | 'pebble' | 'slug' | 'totem' | 'golem';

export interface MonDef {
  name: string;
  /** 전투 주사위 수와 더하는 값, 이겼을 때 주는 피해 */
  dice: number;
  add: number;
  power: number;
  drop?: MonDrop;
  /** 보스만: 체력 */
  hp?: number;
  boss?: boolean;
  /** 보스의 두 번째 모습: 체력이 0 이 되면 한 번 변신해 이 값으로 다시 일어난다 */
  form2?: { name: string; hp: number; dice: number; add: number; power: number };
  desc: string;
}

/** 몬스터. 그림은 붐힐 070_monster 의 SM00·SM22·SM21·SM09·SM23·BM02(1장), SM06·SM16·SM10·SM15·BM07(2장) */
export const MONSTERS: Record<MonKind, MonDef> = {
  red: { name: '빨강 두건 졸개', dice: 1, add: 4, power: 3, drop: 'gauge', desc: '가장 약한 졸개. 이기면 기술 게이지' },
  orange: { name: '주황 두건 졸개', dice: 2, add: 2, power: 4, drop: 'card', desc: '조금 센 졸개. 이기면 카드 1장' },
  purple: { name: '보라 두건 졸개', dice: 2, add: 3, power: 4, drop: 'heal', desc: '이기면 체력 회복' },
  slime: { name: '초록 말랑이', dice: 2, add: 4, power: 5, drop: 'gauge', desc: '말랑말랑 튼튼한 몬스터' },
  skull: { name: '해골 투구 졸개', dice: 3, add: 2, power: 6, drop: 'card', desc: '투구를 쓴 센 졸개' },
  seal: { name: '황제물개', dice: 3, add: 3, power: 7, hp: 40, boss: true, desc: '마을 물을 빼앗은 물개 군단의 우두머리' },
  // 2장 포레스트
  acorn: { name: '도토리 졸개', dice: 1, add: 5, power: 3, drop: 'gauge', desc: '숲에 사는 겁 많은 도토리. 이기면 기술 게이지' },
  pebble: { name: '꼬마 바위', dice: 2, add: 3, power: 4, drop: 'card', desc: '숲을 데굴데굴 굴러다니는 작은 바위 골렘. 이기면 카드 1장' },
  slug: { name: '보라 민달팽이', dice: 2, add: 4, power: 5, drop: 'heal', desc: '끈적끈적 느리지만 튼튼하다. 이기면 체력 회복' },
  totem: { name: '돌장승', dice: 3, add: 3, power: 6, drop: 'card', desc: '옛 사원을 지키던 돌 골렘' },
  golem: {
    name: '대왕골렘', dice: 3, add: 2, power: 7, hp: 30, boss: true,
    form2: { name: '대왕골렘(돌 몸)', hp: 24, dice: 3, add: 4, power: 8 },
    desc: '고대 마법으로 움직이는 큰 바위. 쓰러뜨리면 돌 몸으로 변신해 다시 일어난다',
  },
};

/** 몬스터 이름(모르는 종류면 '몬스터'). form 2 면 두 번째 모습 이름 */
export const monName = (kind: string, form = 1): string => {
  const d = MONSTERS[kind as MonKind];
  if (!d) return '몬스터';
  return form >= 2 && d.form2 ? d.form2.name : d.name;
};

/** 별 조건: 턴 안에 깨기, 체력 절반 넘게 남기기, 졸개 n마리 이상, 물폭탄 n번 이하 맞기, 몬스터에게 n번 이하로 지기 */
export type StarRule = { k: 'turns'; n: number } | { k: 'hp' } | { k: 'kills'; n: number } | { k: 'bomb'; n: number } | { k: 'lose'; n: number };

/** 대사 한 줄: who = 말하는 캐릭터나 몬스터 */
export interface TalkLine { who: CharId | MonKind; text: string }

export interface StageDef {
  id: string;
  chapter: number;
  /** 장 안의 번호(1~5) */
  n: number;
  name: string;
  /** 목표 한 줄 */
  goal: string;
  /** 턴 제한 */
  rounds: number;
  /** 몬스터: 서 있는 칸(마을 판 번호). 보스는 골 칸 */
  mons: { kind: MonKind; tile: number }[];
  /** 물폭탄 피해(없으면 물폭탄 없음) */
  bomb?: number;
  /** 별 2·3번째 조건(1번째는 깨기) */
  stars: [StarRule, StarRule];
  /** 처음 깨면(코인·반짝 조각), 다시 깨면(코인) */
  first: { coins: number; sparks?: number };
  again: number;
  /** 시작 전·깬 뒤 대사 */
  before: TalkLine[];
  after: TalkLine[];
  /** 시작 창에 보이는 보스 기술 설명 */
  tip?: string;
}

export interface ChapterDef { n: number; name: string; desc: string; board: BoardId }

export const CHAPTERS: ChapterDef[] = [
  { n: 1, name: '붐힐마을', desc: '황제물개 군단이 마을 물을 빼앗았다!', board: 'village' },
  { n: 2, name: '포레스트', desc: '숲의 맑은 물이 막혔다! 쿵쿵 굴러다니는 바위의 정체는?', board: 'forest' },
];

/** 마을 판: 골 68번. 본길 0~68, 갈림길 24→69~72→29, 44→73~76→49 */
const GOAL = 68;
/**
 * 포레스트 판: 골 66번. 본길 0~66.
 * 20번에서 오른쪽 본길(21~33)과 왼쪽 샛길(67~79, 길이 같음)로 갈라져 34번에서 만나고, 49번에서 짧은 샛길(80~83)이 54번으로 이어진다
 */
const FOREST_GOAL = 66;

export const STAGES: StageDef[] = [
  {
    id: '1-1', chapter: 1, n: 1, name: '골까지 가기', goal: '졸개를 헤치고 골까지 가기', rounds: 24,
    mons: [{ kind: 'red', tile: 10 }, { kind: 'red', tile: 32 }, { kind: 'red', tile: 56 }],
    stars: [{ k: 'turns', n: 19 }, { k: 'hp' }],
    first: { coins: 200 }, again: 30,
    before: [
      { who: 'dao', text: '큰일이야! 분수 광장에 물이 하나도 없어!' },
      { who: 'bazzi', text: '저기 두건 쓴 녀석들이 물을 퍼 가고 있어!' },
      { who: 'red', text: '물은 황제님 거다! 비켜라!' },
      { who: 'dizni', text: '길을 막는 녀석은 물풍선으로 혼내 주자. 골까지 가자!' },
    ],
    after: [
      { who: 'bazzi', text: '졸개들이 도망갔어!' },
      { who: 'dao', text: '그런데 황제님이라니… 누굴까?' },
    ],
  },
  {
    id: '1-2', chapter: 1, n: 2, name: '졸개 무찌르기', goal: '졸개를 무찌르며 골까지 가기', rounds: 24,
    mons: [
      { kind: 'red', tile: 5 }, { kind: 'orange', tile: 13 }, { kind: 'purple', tile: 20 },
      { kind: 'orange', tile: 34 }, { kind: 'red', tile: 46 }, { kind: 'purple', tile: 58 },
    ],
    stars: [{ k: 'kills', n: 6 }, { k: 'hp' }],
    first: { coins: 250 }, again: 30,
    before: [
      { who: 'orange', text: '이번엔 우리가 상대다! 물통은 못 돌려줘!' },
      { who: 'dizni', text: '하나씩 무찌르면 물통을 되찾을 수 있어!' },
    ],
    after: [
      { who: 'dao', text: '물통을 몇 개 되찾았어. 아직 한참 모자라.' },
      { who: 'purple', text: '흥, 황제물개님이 가만두지 않을 거다!' },
    ],
  },
  {
    id: '1-3', chapter: 1, n: 3, name: '서둘러 골인!', goal: '턴이 모자라기 전에 골까지', rounds: 19,
    mons: [{ kind: 'orange', tile: 12 }, { kind: 'slime', tile: 28 }, { kind: 'orange', tile: 41 }, { kind: 'slime', tile: 61 }],
    stars: [{ k: 'turns', n: 15 }, { k: 'hp' }],
    first: { coins: 300 }, again: 30,
    before: [
      { who: 'bazzi', text: '졸개들이 물통을 들고 공원 쪽으로 달아난다!' },
      { who: 'dao', text: '빨리 쫓아가자! 늦으면 놓쳐!' },
    ],
    after: [
      { who: 'bazzi', text: '휴, 겨우 따라잡았다!' },
      { who: 'slime', text: '말랑… 황제님은 마을 끝 골 앞에 계신다…' },
    ],
  },
  {
    id: '1-4', chapter: 1, n: 4, name: '물폭탄 조심', goal: '빨간 칸을 피해 골까지', rounds: 24, bomb: 4,
    mons: [{ kind: 'purple', tile: 9 }, { kind: 'slime', tile: 22 }, { kind: 'orange', tile: 38 }, { kind: 'skull', tile: 52 }, { kind: 'purple', tile: 63 }],
    stars: [{ k: 'bomb', n: 1 }, { k: 'hp' }],
    first: { coins: 350 }, again: 30,
    tip: '물폭탄: 빨간 칸에 미리 놓이고, 내 차례가 끝날 때 터져요. 그 칸에 서 있으면 펑!',
    before: [
      { who: 'seal', text: '여기까지 오다니! 내 물폭탄 맛 좀 봐라!' },
      { who: 'dizni', text: '빨간 칸이 터질 곳이야. 거기서 멈추지 않게 조심하자!' },
    ],
    after: [
      { who: 'dao', text: '물폭탄을 피했다! 황제물개가 바로 앞이야.' },
      { who: 'seal', text: '끄응… 골 앞에서 기다리겠다!' },
    ],
  },
  {
    id: '1-5', chapter: 1, n: 5, name: '보스: 황제물개', goal: '골 앞을 지키는 황제물개 쓰러뜨리기', rounds: 26, bomb: 4,
    mons: [
      { kind: 'red', tile: 6 }, { kind: 'orange', tile: 14 }, { kind: 'purple', tile: 21 }, { kind: 'slime', tile: 30 },
      { kind: 'orange', tile: 40 }, { kind: 'skull', tile: 48 }, { kind: 'purple', tile: 55 }, { kind: 'slime', tile: 62 },
      { kind: 'seal', tile: GOAL },
    ],
    stars: [{ k: 'turns', n: 22 }, { k: 'hp' }],
    first: { coins: 500, sparks: 3 }, again: 40,
    tip: '물폭탄: 빨간 칸에 미리 놓이고, 내 차례가 끝날 때 터져요. 골 칸의 황제물개를 이기면 체력이 줄고, 버티면 3칸 튕겨 나가요.',
    before: [
      { who: 'seal', text: '붐힐마을 물은 우리 거다! 한 방울도 못 돌려준다!' },
      { who: 'dao', text: '마을 사람들이 목말라 하고 있어. 꼭 이기자!' },
      { who: 'bazzi', text: '골 앞의 황제물개를 쓰러뜨리면 돼!' },
    ],
    after: [
      { who: 'seal', text: '으아악… 물은 돌려주마! 하지만 다음엔 안 진다!' },
      { who: 'dizni', text: '분수에 물이 다시 솟는다!' },
      { who: 'dao', text: '붐힐마을을 지켜 냈어. 다음엔 어디로 갔을까?' },
    ],
  },
  // ── 2장 포레스트 ──
  {
    id: '2-1', chapter: 2, n: 1, name: '숲 어귀', goal: '숲 어귀의 졸개를 헤치고 골까지', rounds: 24,
    mons: [
      { kind: 'orange', tile: 8 }, { kind: 'acorn', tile: 15 }, { kind: 'red', tile: 24 },
      { kind: 'acorn', tile: 37 }, { kind: 'pebble', tile: 46 }, { kind: 'acorn', tile: 58 },
    ],
    stars: [{ k: 'turns', n: 19 }, { k: 'hp' }],
    first: { coins: 300 }, again: 40,
    before: [
      { who: 'dao', text: '분수엔 물이 돌아왔는데, 이번엔 물풍선 공장이 멈췄대!' },
      { who: 'bazzi', text: '물풍선은 포레스트의 맑은 물로 만들잖아. 숲에 무슨 일이 생겼나 봐.' },
      { who: 'orange', text: '쉿! 황제님은 숲에 숨으셨다… 아, 아무 말도 안 했다!' },
      { who: 'dizni', text: '물개 군단이 숲까지 왔구나. 가 보자!' },
    ],
    after: [
      { who: 'acorn', text: '도토리… 숲이 쿵쿵 흔들려요… 바위가 굴러와요…' },
      { who: 'dao', text: '바위가 굴러온다고? 무슨 말이지?' },
    ],
  },
  {
    id: '2-2', chapter: 2, n: 2, name: '구르는 바위', goal: '굴러다니는 꼬마 바위를 무찌르며 골까지', rounds: 24,
    mons: [
      { kind: 'pebble', tile: 7 }, { kind: 'acorn', tile: 13 }, { kind: 'pebble', tile: 18 }, { kind: 'pebble', tile: 24 },
      { kind: 'pebble', tile: 31 }, { kind: 'slug', tile: 41 }, { kind: 'pebble', tile: 52 }, { kind: 'pebble', tile: 61 },
    ],
    stars: [{ k: 'kills', n: 7 }, { k: 'hp' }],
    first: { coins: 350 }, again: 40,
    tip: '갈림길의 오른쪽 본길에 꼬마 바위가 더 많아요. 별을 받으려면 많이 무찔러요!',
    before: [
      { who: 'bazzi', text: '저기 봐! 바위가 혼자 데굴데굴 굴러다녀!' },
      { who: 'pebble', text: '데굴데굴… 숲에서 나가라!' },
      { who: 'dizni', text: '바위가 말을 해?! 바위처럼 생긴 몬스터였어!' },
    ],
    after: [
      { who: 'dao', text: '꼬마 바위가 깨지니까 반짝이는 가루가 나와.' },
      { who: 'dizni', text: '반짝이는 가루… 혹시 마법 보석 조각일까?' },
    ],
  },
  {
    id: '2-3', chapter: 2, n: 3, name: '두 갈래 오솔길', goal: '오솔길을 골라 서둘러 골까지', rounds: 20,
    mons: [
      { kind: 'pebble', tile: 10 },
      // 오른쪽 본길은 센 몬스터, 왼쪽 샛길은 약한 몬스터
      { kind: 'totem', tile: 23 }, { kind: 'slug', tile: 29 }, { kind: 'acorn', tile: 70 }, { kind: 'pebble', tile: 75 },
      { kind: 'slug', tile: 42 }, { kind: 'totem', tile: 51 }, { kind: 'acorn', tile: 60 },
    ],
    stars: [{ k: 'turns', n: 16 }, { k: 'lose', n: 1 }],
    first: { coins: 400 }, again: 40,
    tip: '갈림길: 오른쪽 길엔 센 돌장승, 왼쪽 샛길엔 약한 졸개가 있어요. 두 길은 길이가 같아요.',
    before: [
      { who: 'dao', text: '오솔길이 두 갈래로 갈라져 있어.' },
      { who: 'totem', text: '…돌아가라… 이 숲은… 깨어나신 분의 것…' },
      { who: 'bazzi', text: '깨어나신 분? 누군지 몰라도 서둘러 가 보자!' },
    ],
    after: [
      { who: 'slug', text: '끈적… 위쪽 숲 옛 사원에서… 커다란 바위가 깨어났어…' },
      { who: 'dizni', text: '옛 사원 옆이 바로 계곡물이 솟는 곳이야!' },
    ],
  },
  {
    id: '2-4', chapter: 2, n: 4, name: '물개의 숲', goal: '물폭탄을 피하며 골까지', rounds: 24, bomb: 5,
    mons: [
      { kind: 'red', tile: 8 }, { kind: 'purple', tile: 16 }, { kind: 'slug', tile: 26 }, { kind: 'pebble', tile: 72 },
      { kind: 'orange', tile: 37 }, { kind: 'totem', tile: 45 }, { kind: 'purple', tile: 53 }, { kind: 'slug', tile: 59 },
    ],
    stars: [{ k: 'bomb', n: 1 }, { k: 'hp' }],
    first: { coins: 450 }, again: 40,
    tip: '물폭탄: 빨간 칸에 미리 놓이고, 내 차례가 끝날 때 터져요(피해 5). 그 칸에 서 있으면 펑!',
    before: [
      { who: 'seal', text: '또 너희냐! 숲에서도 물폭탄 맛을 보여 주마!' },
      { who: 'bazzi', text: '황제물개! 숲에 숨어 있었구나!' },
      { who: 'seal', text: '흥, 깨어나신 바위 님이 너희를 납작하게 만들 거다!' },
    ],
    after: [
      { who: 'seal', text: '끄응… 또 졌다. 바위 님, 부탁드립니다!' },
      { who: 'dao', text: '땅이 쿵쿵 울려… 엄청 큰 게 온다!' },
    ],
  },
  {
    id: '2-5', chapter: 2, n: 5, name: '보스: 대왕골렘', goal: '골 앞의 대왕골렘을 두 번 쓰러뜨리기', rounds: 30,
    mons: [
      { kind: 'acorn', tile: 6 }, { kind: 'pebble', tile: 13 }, { kind: 'slug', tile: 19 }, { kind: 'pebble', tile: 27 },
      { kind: 'acorn', tile: 71 }, { kind: 'totem', tile: 38 }, { kind: 'pebble', tile: 45 }, { kind: 'slug', tile: 52 },
      { kind: 'totem', tile: 60 },
      { kind: 'golem', tile: FOREST_GOAL },
    ],
    stars: [{ k: 'lose', n: 3 }, { k: 'hp' }],
    first: { coins: 700, sparks: 5 }, again: 50,
    tip: '대왕골렘은 체력이 0 이 되면 돌 몸으로 변신해 다시 일어나요(더 세져요). 두 번 쓰러뜨려야 골인! 이기면 피해를 주고, 버티면 3칸 튕겨 나가요.',
    before: [
      { who: 'golem', text: '쿠구구구… 숲을… 어지럽히는 자… 납작하게…' },
      { who: 'dizni', text: '대왕골렘이야! 몸에서 이상한 빛이 새어 나와.' },
      { who: 'dao', text: '저 빛 때문에 계곡물이 막혔나 봐. 꼭 이기자!' },
    ],
    after: [
      { who: 'golem', text: '쿠구… 머리가… 맑아진다… 나는… 숲을 지키던…' },
      { who: 'bazzi', text: '골렘 몸에서 빛나는 보석 조각이 떨어졌어!' },
      { who: 'dizni', text: '몬스터들이 이 보석 때문에 사나워진 거구나.' },
      { who: 'dao', text: '계곡물이 다시 맑아졌다! 그런데 이 보석 조각은 누가 숲에 가져왔을까?' },
    ],
  },
];

export const STAGE_IDS = STAGES.map((st) => st.id);
export const stageOf = (id: unknown): StageDef | undefined => STAGES.find((st) => st.id === id);
export const chapterOf = (st: StageDef): ChapterDef => CHAPTERS.find((c) => c.n === st.chapter) ?? CHAPTERS[0];
/** 이 단계를 하는 판 */
export const stageBoard = (st: StageDef): BoardId => chapterOf(st).board;

/** 별 상자: 모은 별이 n 개가 되면 열 수 있다 */
export const STAR_BOXES: { n: number; coins: number; sparks?: number }[] = [
  { n: 5, coins: 150 },
  { n: 10, coins: 250 },
  { n: 15, coins: 300, sparks: 10 },
  { n: 20, coins: 350 },
  { n: 25, coins: 400 },
  { n: 30, coins: 500, sparks: 15 },
];

/** 규칙 엔진에 넘길 단계 값 */
export function storySetup(st: StageDef): StorySetup {
  return {
    stage: st.id, rounds: st.rounds, ...(st.bomb ? { bomb: st.bomb } : {}),
    mons: st.mons.map(({ kind, tile }) => {
      const d = MONSTERS[kind];
      const f2 = d.form2;
      return {
        kind, tile, dice: d.dice, add: d.add, power: d.power, ...(d.drop ? { drop: d.drop } : {}), ...(d.boss ? { boss: true, hp: d.hp, maxHp: d.hp } : {}),
        ...(f2 ? { next: { hp: f2.hp, dice: f2.dice, add: f2.add, power: f2.power } } : {}),
      };
    }),
  };
}

/** 별 조건 글 */
export function starText(r: StarRule): string {
  switch (r.k) {
    case 'turns': return `${r.n}턴 안에 깨기`;
    case 'hp': return '체력 절반 넘게 남기기';
    case 'kills': return `졸개 ${r.n}마리 무찌르기`;
    case 'bomb': return r.n === 0 ? '물폭탄 안 맞기' : `물폭탄 ${r.n}번 이하로 맞기`;
    case 'lose': return r.n === 0 ? '몬스터에게 한 번도 지지 않기' : `몬스터에게 ${r.n}번 이하로 지기`;
  }
}

/** 별 3개: [깨기, 조건 2, 조건 3]. 깨지 못하면 모두 false */
export function starsOf(st: StageDef, r: StoryResult): [boolean, boolean, boolean] {
  if (!r.clear) return [false, false, false];
  const ok = (rule: StarRule): boolean => {
    switch (rule.k) {
      case 'turns': return r.turns <= rule.n;
      case 'hp': return r.hp * 2 > r.maxHp;
      case 'kills': return r.kills >= rule.n;
      case 'bomb': return r.bombHits <= rule.n;
      case 'lose': return (r.losses ?? 0) <= rule.n;
    }
  };
  return [true, ok(st.stars[0]), ok(st.stars[1])];
}

/** 별 수(0~3) 목록에서 모은 별의 합 */
export const starTotal = (stars: Record<string, number>): number => STAGE_IDS.reduce((sum, id) => sum + Math.max(0, Math.min(3, stars[id] ?? 0)), 0);

/** 이 단계를 할 수 있는지: 첫 단계이거나 바로 앞 단계를 깼으면 */
export function stageOpen(stars: Record<string, number>, id: string): boolean {
  const i = STAGE_IDS.indexOf(id);
  if (i < 0) return false;
  return i === 0 || (stars[STAGE_IDS[i - 1]] ?? 0) > 0;
}

// ── 진행 저장(Profile.story) ──
/** 단계마다 가장 많이 받은 별(0~3, 한 번이라도 깨면 1 이상)과 연 별 상자(STAR_BOXES 의 n) */
export interface StoryProgress { stars: Record<string, number>; boxes: number[] }
export const emptyStory = (): StoryProgress => ({ stars: {}, boxes: [] });

export function repairStory(x: unknown): StoryProgress {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<StoryProgress>;
  const stars: Record<string, number> = {};
  for (const id of STAGE_IDS) {
    const n = o.stars?.[id];
    if (typeof n === 'number' && n >= 1) stars[id] = Math.min(3, Math.floor(n));
  }
  const boxes = (Array.isArray(o.boxes) ? o.boxes : []).filter((n, i, a) => STAR_BOXES.some((b) => b.n === n) && a.indexOf(n) === i);
  return { stars, boxes };
}

/** 한 판의 결과 정리: 받은 별, 처음 깸인지, 받은 코인·반짝 조각, 이 단계의 가장 많은 별 */
export interface StoryOutcome { stage: string; stars: [boolean, boolean, boolean]; first: boolean; coins: number; sparks: number; best: number }

/**
 * 이야기 판이 끝났을 때 프로필에 반영한다. 처음 깨면 처음 보상(다음 단계가 열린다), 다시 깨면 작은 보상, 못 깨면 없음.
 * 별은 단계마다 가장 많이 받은 수만 남는다(별 하나하나가 아니라 수로 센다)
 */
export function applyStory(p: Profile, st: StageDef, r: StoryResult): { profile: Profile; outcome: StoryOutcome } {
  const stars = starsOf(st, r);
  const got = stars.filter(Boolean).length;
  const before = p.story.stars[st.id] ?? 0;
  const first = r.clear && before === 0;
  const coins = !r.clear ? 0 : first ? st.first.coins : st.again;
  const sparks = first ? st.first.sparks ?? 0 : 0;
  const best = Math.max(before, got);
  const profile: Profile = {
    ...p, coins: p.coins + coins, sparks: p.sparks + sparks,
    story: { ...p.story, stars: best > 0 ? { ...p.story.stars, [st.id]: best } : p.story.stars },
  };
  return { profile, outcome: { stage: st.id, stars, first, coins, sparks, best } };
}

/** 별 상자 열기: 모은 별이 n 개를 넘었고 아직 열지 않았으면 */
export function openStarBox(p: Profile, n: unknown): ProfileResult {
  const box = STAR_BOXES.find((b) => b.n === n);
  if (!box) return { ok: false, error: '없는 별 상자입니다' };
  if (p.story.boxes.includes(box.n)) return { ok: false, error: '이미 연 상자예요' };
  if (starTotal(p.story.stars) < box.n) return { ok: false, error: `별을 ${box.n}개 모으면 열 수 있어요` };
  const gift = [`${box.coins}코인`, ...(box.sparks ? [`반짝 조각 ${box.sparks}개`] : [])].join(', ');
  return {
    ok: true,
    profile: { ...p, coins: p.coins + box.coins, sparks: p.sparks + (box.sparks ?? 0), story: { ...p.story, boxes: [...p.story.boxes, box.n] } },
    note: `별 상자를 열어 ${gift}를 받았어요`,
  };
}
