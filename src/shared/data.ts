/**
 * 게임 데이터: 캐릭터, 아이템 카드, 발판(칸), 보드.
 * 서버와 클라이언트가 같이 쓴다(브라우저·Node 모두에서 돌아가는 순수 데이터).
 *
 * IP: NEXON REPLAY Lab Track, 붐힐마을(크레이지아케이드 캐릭터·아이템).
 * 이름은 붐힐마을 통합세계관(assets/ip/raw/boomhill/lore) 기준. 세계관에 없는 이름은 쓰지 않는다.
 * 장르 참고작의 이름·용어·칸 이름·캐릭터·맵 배치는 쓰지 않는다(규칙 구조만 참고).
 */

// ── 속성(날씨) ──
export const ELEMENTS = ['water', 'fire', 'wind', 'earth'] as const;
export type Element = (typeof ELEMENTS)[number];
export const ELEMENT_NAMES: Record<Element, string> = { water: '물', fire: '불', wind: '바람', earth: '흙' };
/** 날씨 칸 이름 */
export const WEATHER_NAMES: Record<Element, string> = { water: '비', fire: '뙤약볕', wind: '돌풍', earth: '흙바람' };
/** 서로 약한 속성: 날씨가 상대 속성이면 전투 최종 값 -2 */
export const ELEMENT_RIVAL: Record<Element, Element> = { water: 'fire', fire: 'water', wind: 'earth', earth: 'wind' };

// ── 캐릭터 ──
export const CHAR_IDS = ['dao', 'bazzi', 'dizni', 'marid', 'uni', 'kephi', 'sue', 'mos', 'ethi', 'lodumani'] as const;
export type CharId = (typeof CHAR_IDS)[number];
export type Rarity = 'common' | 'rare' | 'legend';

/** 팀 자리: 0 공격(공격 주사위·공격력), 1 수비(방어 주사위), 2 작전(작전 보너스) */
export const POSITIONS = ['공격', '수비', '작전'] as const;

export interface SkillDef {
  name: string;
  desc: string;
  /** 작은 칸에 쓰는 짧은 효과(카드·기술 칸, 전투 무대 등, 6~7글자) */
  short: string;
  /** 쓰는 데 드는 기술 게이지(%) */
  cost: number;
  /** turn: 내 차례에 굴리기 전 · battle: 전투 때 무작위로 나옴 */
  when: 'turn' | 'battle';
}

export interface CharDef {
  id: CharId;
  name: string;
  rarity: Rarity;
  /** 1레벨 체력(팀 체력 = 세 명의 합) */
  hp: number;
  /** 공격력: 우리 팀이 전투에서 이기면 상대 체력을 이만큼 깎는다(공격 자리 캐릭터 값) */
  power: number;
  /** 공격 주사위 수(공격 자리에서 내가 덤빌 때) */
  atk: number;
  /** 방어 주사위 수(수비 자리에서 상대가 덤빌 때) */
  def: number;
  /** 작전 보너스(작전 자리에서 공격·방어 최종 값에 더한다) */
  wit: number;
  el: Element;
  skill: SkillDef;
  /** 소개 한 줄 (세계관 기준) */
  bio: string;
}

export const CHARACTERS: Record<CharId, CharDef> = {
  dao: {
    id: 'dao', name: '다오', rarity: 'common', hp: 9, power: 8, atk: 2, def: 3, wit: 2, el: 'water',
    skill: { name: '물풍선 한가득', desc: '이번 전투에서 주사위 2개 더', short: '주사위 +2', cost: 50, when: 'battle' },
    bio: '물풍선을 한꺼번에 많이 놓는 데 강하다',
  },
  bazzi: {
    id: 'bazzi', name: '배찌', rarity: 'common', hp: 8, power: 8, atk: 3, def: 1, wit: 2, el: 'wind',
    skill: { name: '날쌘 발', desc: '이번 이동 주사위 1개 더', short: '주사위 +1', cost: 50, when: 'turn' },
    bio: '발이 무척 빠르다',
  },
  dizni: {
    id: 'dizni', name: '디지니', rarity: 'common', hp: 11, power: 11, atk: 3, def: 3, wit: 1, el: 'earth',
    skill: { name: '괴력', desc: '이번 전투 최종 값 +7', short: '최종 값 +7', cost: 50, when: 'battle' },
    bio: '가끔 엄청난 괴력을 보인다',
  },
  marid: {
    id: 'marid', name: '마리드', rarity: 'common', hp: 10, power: 6, atk: 1, def: 3, wit: 4, el: 'water',
    skill: { name: '응원', desc: '이번 전투 주사위를 두 번 굴려 높은 쪽을 쓴다', short: '두 번 굴림', cost: 40, when: 'battle' },
    bio: '친구의 힘을 믿고 일을 맡긴다',
  },
  uni: {
    id: 'uni', name: '우니', rarity: 'rare', hp: 10, power: 7, atk: 2, def: 2, wit: 4, el: 'fire',
    skill: { name: '반짝 회복', desc: '팀 체력 10 회복', short: '체력 +10', cost: 50, when: 'turn' },
    bio: '귀여운 외모로 인기를 독차지한다',
  },
  kephi: {
    id: 'kephi', name: '케피', rarity: 'rare', hp: 13, power: 6, atk: 1, def: 3, wit: 1, el: 'earth',
    skill: { name: '철벽', desc: '이번 전투에서 져도 피해와 밀려남이 없다', short: '피해·밀림 0', cost: 50, when: 'battle' },
    bio: '겁이 많지만 우직하다',
  },
  sue: {
    id: 'sue', name: '수', rarity: 'rare', hp: 9, power: 7, atk: 2, def: 3, wit: 3, el: 'water',
    skill: { name: '토닥토닥', desc: '팀 체력 6 회복, 카드 1장', short: '체력 +6·카드', cost: 40, when: 'turn' },
    bio: '누구에게나 존댓말을 쓰는 울보',
  },
  mos: {
    id: 'mos', name: '모스', rarity: 'rare', hp: 9, power: 10, atk: 3, def: 2, wit: 2, el: 'wind',
    skill: { name: '로켓 신발', desc: '이번 이동 +4칸', short: '이동 +4칸', cost: 50, when: 'turn' },
    bio: '기발한 생각으로 늘 무언가를 만든다',
  },
  ethi: {
    id: 'ethi', name: '에띠', rarity: 'legend', hp: 10, power: 11, atk: 4, def: 2, wit: 2, el: 'fire',
    skill: { name: '물줄기 저격', desc: '이번 전투에서 상대 주사위 중 높은 2개를 1로', short: '상대 2개 → 1', cost: 60, when: 'battle' },
    bio: '붐힐마을 최고의 물폭탄 기술자',
  },
  lodumani: {
    id: 'lodumani', name: '로두마니', rarity: 'legend', hp: 12, power: 12, atk: 4, def: 3, wit: 1, el: 'earth',
    skill: { name: '약탈', desc: '이번 전투에서 이기면 피해 +4, 상대 카드 2장을 뺏는다', short: '피해 +4·카드', cost: 60, when: 'battle' },
    bio: '로두마니 해적단의 우두머리',
  },
};

export const MAX_LEVEL = 10;

export interface CharStats { hp: number; power: number; atk: number; def: number; wit: number }

/**
 * 레벨 반영 능력치: 레벨마다 체력 +1, 5·10레벨 공격력 +1, 9레벨 작전 +1. 주사위 수는 그대로.
 * (2026-12-17 밸런스: 전투 피해가 커진 만큼 높은 레벨이 너무 유리해지지 않게 줄임. Lv.10 팀이 Lv.1 세 팀과 겨루면 1등 약 36%)
 */
/** 공격력·작전이 1씩 오르는 레벨 */
const POWER_LEVELS = [5, 10];
const WIT_LEVELS = [9];
export function charStats(id: CharId, level: number): CharStats {
  const d = CHARACTERS[id];
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  const power = d.power + POWER_LEVELS.filter((l) => lv >= l).length;
  const wit = d.wit + WIT_LEVELS.filter((l) => lv >= l).length;
  return { hp: d.hp + (lv - 1), power, atk: d.atk, def: d.def, wit };
}

/** 레벨업으로 오르는 것(화면 표시용) */
export function levelGain(next: number): string {
  const bits = ['체력 +1'];
  if (POWER_LEVELS.includes(next)) bits.push('공격력 +1');
  if (WIT_LEVELS.includes(next)) bits.push('작전 +1');
  return bits.join(', ');
}

// ── 아이템 카드 (크레이지아케이드 아이템) ──
export const ITEM_IDS = ['shoe', 'turtle', 'balloon', 'banana', 'ginseng', 'owl', 'potion', 'shield', 'devil', 'star', 'needle'] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export interface ItemDef {
  id: ItemId;
  name: string;
  desc: string;
  /** 작은 칸에 쓰는 짧은 효과(카드·기술 칸, 전투 무대 등, 6~7글자) */
  short: string;
  /** turn: 내 차례에 굴리기 전 · battle: 전투 때 무작위로 나옴 · auto: 필요할 때 저절로 */
  use: 'turn' | 'battle' | 'auto';
  /** 카드 덱에 넣을 수 있는 장수(강한 카드는 2장) */
  max: number;
}
export const ITEMS: Record<ItemId, ItemDef> = {
  shoe: { id: 'shoe', name: '신발', desc: '이번 이동 주사위 1개 더', short: '주사위 +1', use: 'turn', max: 3 },
  turtle: { id: 'turtle', name: '거북', desc: '가장 앞선 상대의 다음 이동 주사위가 1~3만 나온다', short: '선두 1~3만', use: 'turn', max: 3 },
  balloon: { id: 'balloon', name: '물풍선', desc: '지금 칸에 함정을 놓는다. 밟거나 지나가는 상대는 멈추고 1턴 갇힌다', short: '함정 놓기', use: 'turn', max: 3 },
  banana: { id: 'banana', name: '바나나', desc: '가장 앞선 상대를 3칸 뒤로 미끄러뜨린다', short: '선두 3칸 뒤로', use: 'turn', max: 3 },
  ginseng: { id: 'ginseng', name: '산삼', desc: '팀 체력 10 회복', short: '체력 +10', use: 'turn', max: 3 },
  owl: { id: 'owl', name: '부엉이', desc: '3턴 동안 상대와 전투하지 않는다', short: '3턴 싸움 없음', use: 'turn', max: 2 },
  potion: { id: 'potion', name: '물줄기', desc: '전투 때 무작위로 나오면 이번 전투 주사위 1개 더', short: '주사위 +1', use: 'battle', max: 3 },
  shield: { id: 'shield', name: '방패', desc: '전투 때 무작위로 나오면 지더라도 피해를 받지 않는다(밀려나기는 그대로)', short: '져도 피해 0', use: 'battle', max: 3 },
  devil: { id: 'devil', name: '악마', desc: '전투 때 무작위로 나오면 양쪽 최종 값을 맞바꾼다(이기고 있었다면 오히려 진다)', short: '값 맞바꾸기', use: 'battle', max: 2 },
  star: { id: 'star', name: '슈퍼스타', desc: '전투 때 무작위로 나오면 내 주사위 중 낮은 2개를 6으로', short: '낮은 2개 → 6', use: 'battle', max: 2 },
  needle: { id: 'needle', name: '바늘', desc: '물풍선 함정·감옥에 갇히면 저절로 터뜨리고 빠져나온다', short: '갇히면 탈출', use: 'auto', max: 3 },
};
export const HAND_START = 3;
export const HAND_MAX = 5;

// ── 카드 덱 ──
/** 판에서는 내 덱(DECK_SIZE 장)을 섞어 위에서부터 뽑고, 다 뽑으면 다시 섞는다 */
export const DECK_SIZE = 15;
/** 카드 종류별 장수 */
export type DeckCards = Partial<Record<ItemId, number>>;
/** 처음 덱(고르게) */
export const DEFAULT_DECK: DeckCards = { shoe: 2, turtle: 1, balloon: 1, banana: 2, ginseng: 1, owl: 1, potion: 2, shield: 2, devil: 1, star: 1, needle: 1 };
/** AI 덱: 고르게 / 전투에 강하게 / 달리며 방해하게 */
export const BOT_DECKS: readonly DeckCards[] = [
  DEFAULT_DECK,
  { shoe: 1, banana: 1, ginseng: 2, potion: 3, shield: 3, devil: 2, star: 2, needle: 1 },
  { shoe: 3, turtle: 2, balloon: 2, banana: 3, ginseng: 1, owl: 1, potion: 1, shield: 1, needle: 1 },
];

/** 덱의 장수 */
export function deckCount(cards: DeckCards): number {
  return ITEM_IDS.reduce((n, id) => n + (cards[id] ?? 0), 0);
}

/** 덱이 규칙에 맞지 않으면 그 까닭, 맞으면 null */
export function deckError(cards: unknown): string | null {
  if (!cards || typeof cards !== 'object' || Array.isArray(cards)) return '덱을 읽지 못했습니다';
  for (const [id, n] of Object.entries(cards as Record<string, unknown>)) {
    if (!(ITEM_IDS as readonly string[]).includes(id)) return '없는 카드가 있습니다';
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return '장수가 잘못되었습니다';
    if (n > ITEMS[id as ItemId].max) return `${ITEMS[id as ItemId].name}은(는) ${ITEMS[id as ItemId].max}장까지 넣을 수 있습니다`;
  }
  const n = deckCount(cards as DeckCards);
  if (n !== DECK_SIZE) return `덱은 ${DECK_SIZE}장이어야 합니다(지금 ${n}장)`;
  return null;
}

/** 덱을 카드 목록으로(카드 순서대로) */
export function deckList(cards: DeckCards): ItemId[] {
  return ITEM_IDS.flatMap((id) => Array<ItemId>(cards[id] ?? 0).fill(id));
}

// ── 발판 ──
export type TileType =
  | 'start' | 'goal' | 'plain' | 'item' | 'bless' | 'curse' | 'boost' | 'jail' | 'warp'
  | 'fate' | 'gauge' | 'lucky' | 'unlucky' | 'weather' | 'arena' | 'joker' | 'flag';

export interface Tile {
  id: number;
  x: number;
  y: number;
  type: TileType;
  /** 갈 수 있는 다음 칸. 갈림길이면 여러 개 */
  next: number[];
  /** boost: 더 가는 칸 수 */
  n?: number;
  /** warp: 이어진 칸, 같은 짝 표시(A, B…) */
  pair?: number;
  label?: string;
  /** weather: 바꾸는 날씨 · flag: 깃발의 속성 */
  el?: Element;
}
export interface Board {
  id: string;
  name: string;
  /** 판 고르기에 보여 주는 한 줄 소개 */
  desc: string;
  cols: number;
  rows: number;
  tiles: Tile[];
  start: number;
  /** 골 칸(둥근 판은 골이 없어 -1) */
  goal: number;
  /** 칸별 골까지 최소 칸 수(둥근 판은 모두 0) */
  dist: number[];
  /**
   * 둥근 판(1:1 대결): 골 없이 한 바퀴로 이어진 길(칸 번호가 길 순서, 마지막 칸 다음이 0번).
   * 자리마다 출발 칸(starts)과 도는 방향(dirs: 1 = 번호가 커지는 쪽, -1 = 반대쪽)이 다르다
   */
  ring?: boolean;
  starts?: number[];
  dirs?: number[];
  /** 팀전에서 나중에 굴리는 파랑 편이 더 앞에서 출발하는 칸 수(판마다 봇끼리 재어 맞춘 값, 없으면 1). rules.ts headStart */
  blueHead?: number;
  /** 칸별 출발점에서 그 칸까지의 길(출발점 포함). 순간이동한 뒤 '지나온 길'로 쓴다 */
  route: number[][];
}

export const TILE_NAMES: Record<TileType, string> = {
  start: '출발', goal: '골', plain: '길', item: '선물 상자', bless: '요정의 축복', curse: '심술 칸',
  boost: '물살', jail: '물풍선 감옥', warp: '비밀 통로', fate: '운명의 주사위', gauge: '별가루',
  lucky: '행운', unlucky: '먹구름', weather: '날씨', arena: '결투장', joker: '깜짝 칸', flag: '속성 깃발',
};

/** 깜짝 칸이 흉내 내는 발판 */
export const JOKER_POOL: TileType[] = ['item', 'bless', 'curse', 'gauge', 'lucky', 'unlucky', 'jail', 'fate'];

/** 본길이 지나가는 방향(R 오른쪽, L 왼쪽, U 위, D 아래) */
const STEP: Record<string, [number, number]> = { R: [1, 0], L: [-1, 0], U: [0, -1], D: [0, 1] };

type Spec = TileType | [TileType, Partial<Tile>];
/** 본길이 아닌 다른 길: fork 칸에서 갈라져 moves 로 가다가(칸마다 cells 발판) merge 칸 바로 옆에서 본길로 돌아온다 */
interface BranchDef { fork: number; merge: number; moves: string; cells: Spec[] }
interface BoardDef {
  id: string;
  name: string;
  desc: string;
  cols: number;
  rows: number;
  start: [number, number];
  /** 본길이 지나가는 방향들(출발 칸 다음부터). 마지막 칸이 골 */
  moves: string;
  /** 본길 번호별 발판(나머지는 평범한 길) */
  special: Record<number, Spec>;
  branches: BranchDef[];
  /** Board.blueHead */
  blueHead?: number;
}

/** 갈림길 고리: 본길은 '앞으로 3칸 → 위로 2칸', 다른 길은 '위로 2칸 → 앞으로 2칸'(길이가 같다) */
const RING_R = 'RRRUU';
const RING_L = 'LLLUU';

function buildBoard(d: BoardDef): Board {
  const coords: [number, number][] = [d.start];
  for (const m of d.moves) {
    const [x, y] = coords[coords.length - 1];
    coords.push([x + STEP[m][0], y + STEP[m][1]]);
  }
  const make = (id: number, x: number, y: number, spec: Spec | undefined): Tile => {
    const [type, extra] = typeof spec === 'string' ? [spec, {}] : spec ? spec : ['plain' as TileType, {}];
    return { id, x, y, type, next: [], ...extra };
  };
  const tiles: Tile[] = coords.map(([x, y], id) => make(id, x, y, d.special[id]));
  tiles.forEach((t, id) => { if (id + 1 < coords.length) t.next = [id + 1]; });
  tiles[0].type = 'start';
  tiles[coords.length - 1].type = 'goal';

  for (const br of d.branches) {
    let prev = tiles[br.fork];
    let [x, y] = [prev.x, prev.y];
    br.cells.forEach((spec, i) => {
      x += STEP[br.moves[i]][0];
      y += STEP[br.moves[i]][1];
      const t = make(tiles.length, x, y, spec);
      tiles.push(t);
      prev.next.push(t.id);
      prev = t;
    });
    prev.next = [br.merge];
  }

  // 비밀 통로 짝 잇기
  const warps = tiles.filter((t) => t.type === 'warp');
  for (const w of warps) w.pair = warps.find((o) => o !== w && o.label === w.label)!.id;

  const start = 0;
  const goal = coords.length - 1;
  // 골까지 최소 거리(역방향 BFS)
  const prev: number[][] = tiles.map(() => []);
  for (const t of tiles) for (const n of t.next) prev[n].push(t.id);
  const dist = tiles.map(() => Infinity);
  dist[goal] = 0;
  const queue = [goal];
  while (queue.length) {
    const c = queue.shift()!;
    for (const p of prev[c]) {
      if (dist[p] === Infinity) { dist[p] = dist[c] + 1; queue.push(p); }
    }
  }
  // 출발점에서 각 칸까지의 길(BFS, 본길 우선)
  const route: number[][] = tiles.map(() => []);
  route[start] = [start];
  const q2 = [start];
  while (q2.length) {
    const c = q2.shift()!;
    for (const n of tiles[c].next) {
      if (!route[n].length) { route[n] = [...route[c], n]; q2.push(n); }
    }
  }
  return { id: d.id, name: d.name, desc: d.desc, cols: d.cols, rows: d.rows, tiles, start, goal, dist, route, ...(d.blueHead ? { blueHead: d.blueHead } : {}) };
}

/**
 * 붐힐마을: 항구에서 출발해 마을 위쪽 공원까지 굽이굽이 올라가는 길(본길 69칸).
 * 판은 11×30 칸이고, 길은 칸 사이에 풀밭을 두고 이리저리 휘어진다.
 * 두 군데 갈림길(24번·44번 칸)은 작은 고리를 이루며 길이가 같고, 지나는 발판이 다르다.
 * 비밀 통로 두 쌍은 양쪽으로 이어진다(앞쪽 칸에 멈추면 뒤로 돌아간다).
 */
const VILLAGE: BoardDef = {
  id: 'village', name: '붐힐마을', desc: '항구에서 운하와 분수 광장을 지나 크레이지파크 앞 정원까지',
  blueHead: 2, // 팀전 파랑 편 출발(rules.ts headStart, 2026-12-18 밀어주기 바꾼 뒤 봇 2만 판으로 맞춤)
  cols: 11, rows: 30, start: [1, 27],
  moves: 'RRRRURURUULLLLLUUURRUURR' + RING_R + 'UULLLLLLUURURUU' + RING_R + 'UULLLLLLUUURRRRRRRU',
  special: {
    2: 'item', 4: 'lucky', 6: ['boost', { n: 3 }], 7: 'item',
    9: ['weather', { el: 'water' }],
    11: 'item', 12: 'gauge', 14: 'jail', 15: ['warp', { label: 'A' }], 17: 'item', 18: 'unlucky',
    19: 'arena',
    21: 'item', 22: 'bless', 23: 'unlucky', 25: 'item', 26: 'joker', 27: ['boost', { n: 3 }],
    30: ['weather', { el: 'fire' }], 31: 'item', 33: 'curse', 35: 'item', 36: 'gauge', 37: ['warp', { label: 'B' }],
    39: 'lucky',
    40: 'item', 42: 'arena', 43: 'unlucky', 45: 'item', 47: ['boost', { n: 4 }],
    49: ['weather', { el: 'wind' }],
    50: 'item', 51: 'jail', 53: 'gauge', 54: 'item', 55: 'curse', 57: ['boost', { n: 3 }],
    59: ['weather', { el: 'earth' }],
    60: 'item', 62: 'fate', 63: 'joker', 65: 'arena', 66: 'unlucky', 67: 'item',
  },
  branches: [
    { fork: 24, merge: 29, moves: 'UURR', cells: ['fate', 'bless', ['warp', { label: 'A' }], 'gauge'] },
    { fork: 44, merge: 49, moves: 'UURR', cells: ['bless', 'fate', 'joker', ['warp', { label: 'B' }]] },
  ],
};

/**
 * 포레스트: 오른쪽 아래 숲 어귀에서 출발해 계곡을 건너고, 숲 한가운데서 두 갈래 오솔길(오른쪽 본길, 왼쪽 샛길,
 * 길이 같음)로 갈라졌다가 다시 만나 옛 사원이 있는 위쪽 숲으로 오른다(본길 67칸).
 */
const FOREST: BoardDef = {
  id: 'forest', name: '포레스트', desc: '계곡을 건너 두 갈래 오솔길 중 하나를 골라 깊은 숲으로',
  blueHead: 2, // 팀전 파랑 편 출발(rules.ts headStart, 2026-12-18 밀어주기 바꾼 뒤 봇 2만 판으로 맞춤)
  cols: 11, rows: 30, start: [9, 28],
  moves: 'LLLLLLLL' + 'UUU' + 'RRRR' + 'UUUUU' + 'RRRR' + 'UUUUUU' + 'LLLL' + 'UU' + 'RRR' + 'UU' + 'LLLLLL' + 'UU' + RING_R + 'RRR' + 'UUU' + 'LLLLL' + 'U',
  special: {
    2: 'item', 4: 'lucky', 6: 'item', 8: 'gauge', 10: ['weather', { el: 'earth' }], 12: 'item', 14: 'unlucky',
    16: ['boost', { n: 3 }], 18: 'item',
    // 오른쪽 오솔길(본길)
    21: 'item', 23: 'bless', 25: 'item', 26: ['warp', { label: 'A' }], 28: 'curse', 29: 'item', 31: 'jail', 33: 'gauge',
    35: ['weather', { el: 'wind' }], 37: 'item', 38: 'unlucky', 40: ['warp', { label: 'B' }], 42: 'item', 43: 'arena',
    45: 'gauge', 47: ['boost', { n: 3 }], 48: 'item',
    50: 'item', 51: 'joker', 53: 'lucky',
    55: 'item', 56: ['weather', { el: 'water' }], 57: 'jail', 59: 'item', 60: 'fate', 62: 'unlucky', 63: 'item', 64: 'arena',
  },
  branches: [
    // 왼쪽 오솔길: 본길과 길이가 같고 발판이 다르다
    {
      fork: 20, merge: 34, moves: 'LLLLUUUUUURRR',
      cells: ['item', 'joker', 'gauge', 'fate', 'item', 'lucky', 'item', 'unlucky', 'bless', ['warp', { label: 'A' }], 'item', 'arena', 'item'],
    },
    { fork: 49, merge: 54, moves: 'UURR', cells: ['bless', 'fate', ['warp', { label: 'B' }], 'gauge'] },
  ],
};

/**
 * 해적선: 왼쪽 배 갑판을 지그재그로 올라가 뱃머리의 널빤지 다리로 바다를 건너고, 오른쪽 배를 타고 내려온다(본길 71칸).
 * 다리 아래쪽에는 짧은 널다리 지름길(3칸)이 있지만 나쁜 발판뿐이다.
 */
const PIRATE: BoardDef = {
  id: 'pirate', name: '해적선', desc: '왼쪽 배를 올라 널빤지 다리를 건너 오른쪽 배로. 지름길 널다리는 위험하다',
  blueHead: 2, // 팀전 파랑 편 출발(rules.ts headStart, 2026-12-18 밀어주기 바꾼 뒤 봇 2만 판으로 맞춤)
  cols: 13, rows: 30, start: [2, 27],
  moves: 'UUUU' + 'RR' + 'UUUU' + 'LL' + 'UUUU' + 'RR' + 'UUUU' + 'LL' + 'UUUU' + 'RR' + 'UUU' + 'RRRR' + 'DDD'
    + 'RR' + 'DDDD' + 'LL' + 'DDDD' + 'RR' + 'DDDD' + 'LL' + 'DDDD' + 'RR' + 'DDDD',
  special: {
    2: 'item', 4: 'gauge', 6: 'item', 7: ['boost', { n: 3 }], 8: 'lucky', 9: ['weather', { el: 'water' }], 11: 'item', 13: 'unlucky',
    14: ['warp', { label: 'A' }], 16: 'item', 17: 'gauge', 19: 'arena', 21: 'item', 22: 'curse', 24: ['boost', { n: 4 }],
    26: ['warp', { label: 'A' }], 27: ['weather', { el: 'wind' }], 28: 'jail',
    // 뱃머리 다리
    31: 'item', 32: 'fate', 34: 'bless', 35: 'item', 37: 'joker', 38: 'item', 39: 'unlucky',
    // 오른쪽 배
    41: 'item', 42: 'gauge', 44: 'item', 45: ['weather', { el: 'fire' }], 47: ['warp', { label: 'B' }], 48: 'item', 50: 'arena',
    51: 'lucky', 53: 'item', 54: ['boost', { n: 3 }], 56: 'item', 57: 'unlucky', 59: ['warp', { label: 'B' }], 60: 'item',
    61: 'jail', 63: 'gauge', 64: 'item', 65: 'fate', 66: 'joker', 67: 'arena', 68: 'item',
  },
  branches: [
    // 널다리 지름길: 6칸 빠르지만 심술·감옥·먹구름
    { fork: 30, merge: 40, moves: 'RRR', cells: ['curse', 'jail', 'unlucky'] },
  ],
};

/**
 * 팩토리: 아래쪽은 오르락내리락하는 컨베이어 줄, 위쪽은 가로로 오가는 컨베이어(본길 68칸). 물살(컨베이어)이 많다.
 */
const FACTORY: BoardDef = {
  id: 'factory', name: '팩토리', desc: '오르락내리락 컨베이어를 타고 물풍선 공장을 지나간다',
  blueHead: 4, // 팀전 파랑 편 출발(rules.ts headStart, 2026-12-18 밀어주기 바꾼 뒤 봇 2만 판으로 맞춤)
  cols: 12, rows: 30, start: [1, 27],
  moves: 'UUUU' + 'RR' + 'DDDD' + 'RR' + 'UUUU' + 'RR' + 'DDDD' + 'RR' + 'UUUUUUU'
    + 'LLLLLL' + 'UUUU' + 'RRR' + RING_R + 'UU' + 'LLLLLL' + 'UUUU' + 'RRR' + 'UUU',
  special: {
    2: 'item', 3: ['boost', { n: 3 }], 5: 'item', 7: 'gauge', 8: 'unlucky', 10: 'item', 11: ['weather', { el: 'fire' }],
    13: ['boost', { n: 3 }], 15: 'item', 16: 'lucky', 18: 'arena', 20: 'item', 21: ['warp', { label: 'A' }],
    23: ['boost', { n: 4 }], 25: 'item', 26: 'jail', 28: 'item', 29: 'gauge', 30: 'curse', 32: ['warp', { label: 'A' }],
    33: ['weather', { el: 'earth' }], 35: ['boost', { n: 3 }], 36: 'item', 38: 'unlucky', 39: 'arena', 41: 'item', 42: 'joker',
    45: 'item', 46: 'gauge', 47: ['boost', { n: 3 }],
    50: 'item', 52: ['weather', { el: 'wind' }], 53: ['warp', { label: 'B' }], 55: 'item', 56: 'jail', 58: 'lucky', 59: 'item',
    61: 'fate', 62: 'arena', 63: 'item', 64: 'unlucky', 65: ['warp', { label: 'B' }], 66: 'item',
  },
  branches: [
    { fork: 44, merge: 49, moves: 'UURR', cells: ['bless', 'fate', 'item', 'joker'] },
  ],
};

/**
 * 베거이 사막: 모래 언덕을 따라 비스듬히 오르내리는 계단 길(본길 65칸, 갈림길 없음).
 * 뙤약볕(날씨)과 오아시스(요정의 축복)가 많고, 비밀 통로 두 쌍이 언덕을 건너뛴다.
 */
const DESERT: BoardDef = {
  id: 'desert', name: '베거이 사막', desc: '모래 언덕을 비스듬히 넘어 오아시스 마을로. 갈림길 없이 비밀 통로가 둘',
  blueHead: 3, // 팀전 파랑 편 출발(rules.ts headStart, 2026-12-18 밀어주기 바꾼 뒤 봇 2만 판으로 맞춤)
  cols: 11, rows: 30, start: [0, 28],
  moves: 'RRU'.repeat(5) + 'UU' + 'LLU'.repeat(5) + 'UU' + 'RRU'.repeat(5) + 'UU' + 'LLU'.repeat(4) + 'L',
  special: {
    2: 'item', 4: 'lucky', 5: ['weather', { el: 'fire' }], 7: 'item', 9: ['boost', { n: 3 }], 11: 'item', 12: 'unlucky',
    14: 'gauge', 16: 'item', 17: ['warp', { label: 'A' }], 19: 'arena', 21: 'item', 22: 'curse', 24: ['weather', { el: 'earth' }],
    25: 'item', 27: 'bless', 29: ['warp', { label: 'A' }], 30: 'item', 32: 'jail', 34: ['boost', { n: 3 }], 35: 'item',
    37: 'unlucky', 38: 'fate', 40: 'item', 41: 'gauge', 43: ['weather', { el: 'fire' }], 44: ['warp', { label: 'B' }], 46: 'item',
    47: 'arena', 49: 'joker', 50: 'item', 52: 'lucky', 53: 'bless', 55: 'item', 56: ['warp', { label: 'B' }], 57: 'unlucky',
    58: ['weather', { el: 'wind' }], 59: 'item', 60: 'jail', 62: 'arena',
  },
  branches: [],
};

/**
 * 아이스리온 랜드: 얼음판 위를 길게 미끄러지는 큰 S 자 길(본길 61칸으로 가장 짧다).
 * 굽이마다 작은 고리(갈림길)가 있고 물살(미끄럼)과 먹구름(눈보라)이 많다.
 */
const ICE: BoardDef = {
  id: 'ice', name: '아이스리온 랜드', desc: '얼음판을 길게 미끄러지는 짧은 길. 굽이마다 갈림길',
  blueHead: 3, // 팀전 파랑 편 출발(rules.ts headStart, 2026-12-18 밀어주기 바꾼 뒤 봇 2만 판으로 맞춤)
  cols: 12, rows: 30, start: [1, 27],
  moves: 'RRRRRR' + RING_R + 'UUUUU' + 'LLLLLL' + RING_L + 'UUUUU' + 'RRRRRR' + RING_R + 'UUUUU' + 'LLLLLL' + 'UUU' + 'RRR',
  special: {
    2: 'item', 3: ['boost', { n: 3 }], 5: 'item', 7: 'gauge', 8: 'item', 9: 'unlucky',
    12: 'item', 13: ['weather', { el: 'water' }], 14: ['warp', { label: 'A' }], 15: ['boost', { n: 4 }], 17: 'item', 18: 'jail',
    20: 'lucky', 23: 'item', 24: 'arena', 25: 'curse',
    28: 'item', 29: ['weather', { el: 'wind' }], 30: ['boost', { n: 3 }], 31: ['warp', { label: 'B' }], 33: 'item', 34: 'unlucky',
    36: 'item', 39: 'gauge', 40: 'unlucky',
    44: 'item', 45: ['boost', { n: 3 }], 46: 'arena', 48: 'item', 49: ['weather', { el: 'water' }], 50: 'jail', 52: 'item',
    53: 'unlucky', 55: 'fate', 56: 'item', 57: 'arena', 58: 'joker', 59: 'item',
  },
  branches: [
    { fork: 6, merge: 11, moves: 'UURR', cells: ['bless', 'fate', 'joker', 'item'] },
    { fork: 22, merge: 27, moves: 'UULL', cells: ['fate', ['warp', { label: 'A' }], 'bless', 'gauge'] },
    { fork: 38, merge: 43, moves: 'UURR', cells: ['bless', 'joker', ['warp', { label: 'B' }], 'fate'] },
  ],
};


interface RingDef {
  id: string;
  name: string;
  desc: string;
  cols: number;
  rows: number;
  start: [number, number];
  /** 길이 지나가는 방향들. 마지막 방향이 처음 칸으로 돌아온다 */
  moves: string;
  /** 자리별 출발 칸 번호와 도는 방향 */
  starts: number[];
  dirs: number[];
  special: Record<number, Spec>;
}

/** 둥근 판: 마지막 칸 다음이 처음 칸. 출발 칸은 자리마다 따로 */
function buildRing(d: RingDef): Board {
  const coords: [number, number][] = [d.start];
  for (const m of d.moves) {
    const [x, y] = coords[coords.length - 1];
    coords.push([x + STEP[m][0], y + STEP[m][1]]);
  }
  const [lx, ly] = coords.pop()!;
  if (lx !== d.start[0] || ly !== d.start[1]) throw new Error(`${d.id}: 길이 처음 칸으로 돌아오지 않습니다`);
  const n = coords.length;
  const tiles: Tile[] = coords.map(([x, y], id) => {
    const spec = d.special[id];
    const [type, extra] = typeof spec === 'string' ? [spec, {}] : spec ? spec : ['plain' as TileType, {}];
    return { id, x, y, type, next: [(id + 1) % n], ...extra };
  });
  for (const s of d.starts) tiles[s].type = 'start';
  const route = tiles.map((_, id) => Array.from({ length: id + 1 }, (_, i) => i));
  return {
    id: d.id, name: d.name, desc: d.desc, cols: d.cols, rows: d.rows, tiles, start: d.starts[0], goal: -1,
    dist: tiles.map(() => 0), route, ring: true, starts: [...d.starts], dirs: [...d.dirs],
  };
}

/**
 * 버블돔 스타디움: 붐힐 항구의 바닷가 경기장(세계관 lore/20_places.md #harbor). 1:1 대결 전용 둥근 길 28칸.
 * 두 사람은 맞은편 모서리(0번·14번)에서 출발해 서로 반대 방향으로 돈다(한 바퀴에 두 번 마주친다).
 * 발판은 0번·14번을 잇는 대각선을 따라 거울처럼 놓여, 두 사람이 만나는 칸의 차례가 똑같다.
 * 속성 깃발(물·불·바람·흙)은 4·10·18·24번.
 */
const STADIUM: RingDef = {
  id: 'stadium', name: '버블돔 스타디움', desc: '바닷가 경기장을 서로 반대로 빙글빙글. 속성 깃발 4개를 두고 겨룬다(1:1 대결)',
  cols: 9, rows: 13, start: [1, 10], moves: 'RRRRRR' + 'UUUUUUUU' + 'LLLLLL' + 'DDDDDDDD',
  starts: [0, 14], dirs: [1, -1],
  special: {
    1: 'item', 2: 'lucky', 3: 'gauge', 4: ['flag', { el: 'water' }], 5: 'unlucky', 6: ['weather', { el: 'fire' }],
    7: 'arena',
    8: ['weather', { el: 'fire' }], 9: 'unlucky', 10: ['flag', { el: 'fire' }], 11: 'gauge', 12: 'lucky', 13: 'item',
    15: 'bless', 16: 'item', 17: 'joker', 18: ['flag', { el: 'wind' }], 19: ['boost', { n: 2 }], 20: 'item',
    21: 'arena',
    22: 'item', 23: ['boost', { n: 2 }], 24: ['flag', { el: 'earth' }], 25: 'joker', 26: 'item', 27: 'bless',
  },
};

/** 판(지도). 첫 판(붐힐마을)이 기본. 둥근 판(스타디움)은 1:1 대결에서만 쓴다 */
export const BOARD_IDS = ['village', 'forest', 'pirate', 'factory', 'desert', 'ice', 'stadium'] as const;
export type BoardId = (typeof BOARD_IDS)[number];
export const BOARDS: Record<string, Board> = Object.fromEntries([
  ...[VILLAGE, FOREST, PIRATE, FACTORY, DESERT, ICE].map((d) => [d.id, buildBoard(d)] as const),
  [STADIUM.id, buildRing(STADIUM)] as const,
]);
export const isBoardId = (x: unknown): x is BoardId => typeof x === 'string' && (BOARD_IDS as readonly string[]).includes(x);


// ── 판 방식(개인전·팀전·1:1 대결) ──
export const MODE_IDS = ['solo', 'duo', 'trio', 'duel'] as const;
export type ModeId = (typeof MODE_IDS)[number];
export interface ModeDef {
  id: ModeId;
  name: string;
  /** 자리 수 */
  seats: number;
  /** 한 편의 사람 수(개인전 1) */
  sideSize: number;
  /** 승패로 끝나는 판(팀전·1:1 대결): 결과가 등수가 아니라 이김·짐 */
  versus: boolean;
  /** 둥근 판(골 없음)에서 하는지 */
  ring: boolean;
  desc: string;
}
export const MODES: Record<ModeId, ModeDef> = {
  solo: { id: 'solo', name: '개인전', seats: 4, sideSize: 1, versus: false, ring: false, desc: '4명이 각자 겨룬다. 골에 먼저 닿거나 상대 2명을 탈락시키면 승리' },
  duo: { id: 'duo', name: '2:2 팀전', seats: 4, sideSize: 2, versus: true, ring: false, desc: '둘씩 편을 나눈다. 우리 편 한 명이 골에 닿거나 상대 편을 모두 탈락시키면 승리. 지나치는 우리 편은 내 남은 칸의 반만큼 먼저 보낸다' },
  trio: { id: 'trio', name: '3:3 팀전', seats: 6, sideSize: 3, versus: true, ring: false, desc: '셋씩 편을 나눈다. 우리 편 한 명이 골에 닿거나 상대 편을 모두 탈락시키면 승리. 지나치는 우리 편은 내 남은 칸의 반만큼 먼저 보낸다' },
  duel: {
    id: 'duel', name: '1:1 대결', seats: 2, sideSize: 1, versus: true, ring: true,
    desc: '둘이 둥근 경기장을 돈다. 속성 깃발 4개를 모두 차지하거나 상대 체력을 0으로 만들면 승리. 20라운드가 지나면 깃발이 많은 쪽이 승리',
  },
};
export const isModeId = (x: unknown): x is ModeId => typeof x === 'string' && (MODE_IDS as readonly string[]).includes(x);
/**
 * 자리의 편. 개인전은 자리마다 따로, 팀전은 자리 번호가 번갈아(짝수 빨강 편, 홀수 파랑 편)
 * → 차례도 두 편이 번갈아 온다. 같은 편끼리는 싸우지 않는다.
 */
export function sideOf(mode: ModeId, seat: number): number {
  return MODES[mode].sideSize > 1 ? seat % 2 : seat;
}

/** 이 판 방식에서 쓸 수 있는 판(1:1 대결은 둥근 판만, 나머지는 골이 있는 판만) */
export function boardsFor(mode: ModeId): BoardId[] {
  return BOARD_IDS.filter((id) => !!BOARDS[id].ring === MODES[mode].ring);
}
export const boardFits = (mode: ModeId, board: string): board is BoardId => isBoardId(board) && boardsFor(mode).includes(board);
/** 고른 판('random' 이나 맞지 않는 판이면 이 판 방식의 판 가운데 하나) */
export function boardFor(mode: ModeId, pick: string, randInt: (n: number) => number): BoardId {
  if (boardFits(mode, pick)) return pick;
  const fit = boardsFor(mode);
  return fit[randInt(fit.length)];
}
export const SIDE_NAMES = ['빨강 편', '파랑 편'] as const;
