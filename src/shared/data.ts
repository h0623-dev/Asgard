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
  /** 쓰는 데 드는 기술 게이지(%) */
  cost: number;
  /** turn: 내 차례에 굴리기 전 · battle: 전투 준비 때 */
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
    skill: { name: '물풍선 한가득', desc: '이번 전투에서 주사위 2개 더', cost: 50, when: 'battle' },
    bio: '물풍선을 한꺼번에 많이 놓는 데 강하다',
  },
  bazzi: {
    id: 'bazzi', name: '배찌', rarity: 'common', hp: 8, power: 8, atk: 3, def: 1, wit: 2, el: 'wind',
    skill: { name: '날쌘 발', desc: '이번 이동 주사위 1개 더', cost: 40, when: 'turn' },
    bio: '발이 무척 빠르다',
  },
  dizni: {
    id: 'dizni', name: '디지니', rarity: 'common', hp: 10, power: 11, atk: 3, def: 2, wit: 1, el: 'earth',
    skill: { name: '괴력', desc: '이번 전투 최종 값 +5', cost: 60, when: 'battle' },
    bio: '가끔 엄청난 괴력을 보인다',
  },
  marid: {
    id: 'marid', name: '마리드', rarity: 'common', hp: 10, power: 6, atk: 1, def: 3, wit: 3, el: 'water',
    skill: { name: '응원', desc: '이번 전투 주사위를 두 번 굴려 높은 쪽을 쓴다', cost: 40, when: 'battle' },
    bio: '친구의 힘을 믿고 일을 맡긴다',
  },
  uni: {
    id: 'uni', name: '우니', rarity: 'rare', hp: 9, power: 7, atk: 2, def: 2, wit: 4, el: 'fire',
    skill: { name: '반짝 회복', desc: '팀 체력 10 회복', cost: 50, when: 'turn' },
    bio: '귀여운 외모로 인기를 독차지한다',
  },
  kephi: {
    id: 'kephi', name: '케피', rarity: 'rare', hp: 12, power: 6, atk: 1, def: 4, wit: 1, el: 'earth',
    skill: { name: '철벽', desc: '이번 전투에서 져도 피해와 밀려남이 없다', cost: 50, when: 'battle' },
    bio: '겁이 많지만 우직하다',
  },
  sue: {
    id: 'sue', name: '수', rarity: 'rare', hp: 9, power: 7, atk: 2, def: 3, wit: 3, el: 'water',
    skill: { name: '토닥토닥', desc: '팀 체력 6 회복, 카드 1장', cost: 40, when: 'turn' },
    bio: '누구에게나 존댓말을 쓰는 울보',
  },
  mos: {
    id: 'mos', name: '모스', rarity: 'rare', hp: 9, power: 10, atk: 3, def: 2, wit: 2, el: 'wind',
    skill: { name: '로켓 신발', desc: '이번 이동 +4칸', cost: 60, when: 'turn' },
    bio: '기발한 생각으로 늘 무언가를 만든다',
  },
  ethi: {
    id: 'ethi', name: '에띠', rarity: 'legend', hp: 10, power: 11, atk: 4, def: 2, wit: 2, el: 'fire',
    skill: { name: '물줄기 저격', desc: '이번 전투에서 상대 주사위 중 높은 2개를 1로', cost: 70, when: 'battle' },
    bio: '붐힐마을 최고의 물폭탄 기술자',
  },
  lodumani: {
    id: 'lodumani', name: '로두마니', rarity: 'legend', hp: 12, power: 12, atk: 4, def: 3, wit: 1, el: 'earth',
    skill: { name: '약탈', desc: '이번 전투에서 이기면 피해 +4, 상대 카드 2장을 뺏는다', cost: 60, when: 'battle' },
    bio: '로두마니 해적단의 우두머리',
  },
};

export const MAX_LEVEL = 10;

export interface CharStats { hp: number; power: number; atk: number; def: number; wit: number }

/** 레벨 반영 능력치: 레벨마다 체력 +1, 4·7·10레벨 공격력 +1, 5·9레벨 작전 +1. 주사위 수는 그대로 */
export function charStats(id: CharId, level: number): CharStats {
  const d = CHARACTERS[id];
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  const power = d.power + [4, 7, 10].filter((l) => lv >= l).length;
  const wit = d.wit + [5, 9].filter((l) => lv >= l).length;
  return { hp: d.hp + (lv - 1), power, atk: d.atk, def: d.def, wit };
}

/** 레벨업으로 오르는 것(화면 표시용) */
export function levelGain(next: number): string {
  const bits = ['체력 +1'];
  if ([4, 7, 10].includes(next)) bits.push('공격력 +1');
  if ([5, 9].includes(next)) bits.push('작전 +1');
  return bits.join(', ');
}

// ── 아이템 카드 (크레이지아케이드 아이템) ──
export const ITEM_IDS = ['shoe', 'turtle', 'balloon', 'banana', 'ginseng', 'owl', 'potion', 'shield', 'devil', 'star', 'needle'] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export interface ItemDef {
  id: ItemId;
  name: string;
  desc: string;
  /** turn: 내 차례에 굴리기 전 · battle: 전투 준비 때 · auto: 필요할 때 저절로 */
  use: 'turn' | 'battle' | 'auto';
  /** 카드를 얻을 때 나올 가중치 */
  weight: number;
}
export const ITEMS: Record<ItemId, ItemDef> = {
  shoe: { id: 'shoe', name: '신발', desc: '이번 이동 주사위 1개 더', use: 'turn', weight: 3 },
  turtle: { id: 'turtle', name: '거북', desc: '가장 앞선 상대의 다음 이동 주사위가 1~3만 나온다', use: 'turn', weight: 2 },
  balloon: { id: 'balloon', name: '물풍선', desc: '지금 칸에 함정을 놓는다. 밟거나 지나가는 상대는 멈추고 1턴 갇힌다', use: 'turn', weight: 2 },
  banana: { id: 'banana', name: '바나나', desc: '가장 앞선 상대를 3칸 뒤로 미끄러뜨린다', use: 'turn', weight: 2 },
  ginseng: { id: 'ginseng', name: '산삼', desc: '팀 체력 10 회복', use: 'turn', weight: 2 },
  owl: { id: 'owl', name: '부엉이', desc: '3턴 동안 상대와 전투하지 않는다', use: 'turn', weight: 1 },
  potion: { id: 'potion', name: '물줄기', desc: '전투 때 쓴다. 이번 전투 주사위 1개 더', use: 'battle', weight: 3 },
  shield: { id: 'shield', name: '방패', desc: '전투 때 쓴다. 지더라도 피해를 받지 않는다(밀려나기는 그대로)', use: 'battle', weight: 2 },
  devil: { id: 'devil', name: '악마', desc: '전투 때 쓴다. 양쪽 최종 값을 맞바꾼다', use: 'battle', weight: 1 },
  star: { id: 'star', name: '슈퍼스타', desc: '전투 때 쓴다. 내 주사위 중 낮은 2개를 6으로', use: 'battle', weight: 1 },
  needle: { id: 'needle', name: '바늘', desc: '물풍선 함정·감옥에 갇히면 저절로 터뜨리고 빠져나온다', use: 'auto', weight: 2 },
};
export const HAND_START = 3;
export const HAND_MAX = 5;

// ── 발판 ──
export type TileType =
  | 'start' | 'goal' | 'plain' | 'item' | 'bless' | 'curse' | 'boost' | 'jail' | 'warp'
  | 'fate' | 'gauge' | 'lucky' | 'unlucky' | 'weather' | 'arena' | 'joker';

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
  /** weather: 바꾸는 날씨 */
  el?: Element;
}
export interface Board {
  id: string;
  name: string;
  cols: number;
  rows: number;
  tiles: Tile[];
  start: number;
  goal: number;
  /** 칸별 골까지 최소 칸 수 */
  dist: number[];
  /** 칸별 출발점에서 그 칸까지의 길(출발점 포함). 순간이동한 뒤 '지나온 길'로 쓴다 */
  route: number[][];
}

export const TILE_NAMES: Record<TileType, string> = {
  start: '출발', goal: '골', plain: '길', item: '선물 상자', bless: '요정의 축복', curse: '심술 칸',
  boost: '물살', jail: '물풍선 감옥', warp: '비밀 통로', fate: '운명의 주사위', gauge: '별가루',
  lucky: '행운', unlucky: '먹구름', weather: '날씨', arena: '결투장', joker: '깜짝 칸',
};

/** 깜짝 칸이 흉내 내는 발판 */
export const JOKER_POOL: TileType[] = ['item', 'bless', 'curse', 'gauge', 'lucky', 'unlucky', 'jail', 'fate'];

/**
 * 붐힐마을 한 바퀴: 9×13 칸 위를 지그재그로 올라가는 길(본길 68칸).
 * 두 군데 갈림길(4,8)·(4,4)은 길이가 같고, 지나는 발판이 다르다.
 * 비밀 통로 두 쌍은 양쪽으로 이어진다(앞쪽 칸에 멈추면 뒤로 돌아간다).
 */
function buildVillageBoard(): Board {
  const cols = 9;
  const rows = 13;
  const coords: [number, number][] = [];
  const rowsY = [12, 10, 8, 6, 4, 2, 0];
  rowsY.forEach((y, i) => {
    const xs = Array.from({ length: cols }, (_, k) => (i % 2 === 0 ? k : cols - 1 - k));
    for (const x of xs) coords.push([x, y]);
    if (i < rowsY.length - 1) coords.push([i % 2 === 0 ? cols - 1 : 0, y - 1]);
  });

  type Spec = TileType | [TileType, Partial<Tile>];
  const special: Record<string, Spec> = {
    '0,12': 'start', '2,12': 'item', '4,12': 'lucky', '6,12': ['boost', { n: 3 }], '7,12': 'item',
    '8,11': ['weather', { el: 'water' }],
    '7,10': 'item', '6,10': 'gauge', '4,10': 'jail', '3,10': ['warp', { label: 'A' }], '1,10': 'item', '0,10': 'unlucky',
    '0,9': 'arena',
    '1,8': 'item', '2,8': 'bless', '3,8': 'unlucky', '5,8': 'item', '6,8': 'joker', '7,8': ['boost', { n: 3 }],
    '8,6': ['weather', { el: 'fire' }], '7,6': 'item', '5,6': 'curse', '3,6': 'item', '2,6': 'gauge', '1,6': ['warp', { label: 'B' }],
    '0,5': 'lucky',
    '0,4': 'item', '2,4': 'arena', '3,4': 'unlucky', '5,4': 'item', '7,4': ['boost', { n: 4 }],
    '8,3': ['weather', { el: 'wind' }],
    '8,2': 'item', '7,2': 'jail', '5,2': 'gauge', '4,2': 'item', '3,2': 'curse', '1,2': ['boost', { n: 3 }],
    '0,1': ['weather', { el: 'earth' }],
    '0,0': 'item', '2,0': 'fate', '3,0': 'joker', '5,0': 'arena', '6,0': 'unlucky', '7,0': 'item', '8,0': 'goal',
  };
  // 갈림길의 다른 길(한 줄 위, 길이는 본길과 같다)
  const branches: { fork: [number, number]; merge: [number, number]; cells: [number, number, Spec][] }[] = [
    { fork: [4, 8], merge: [8, 7], cells: [[4, 7, 'fate'], [5, 7, 'bless'], [6, 7, ['warp', { label: 'A' }]], [7, 7, 'gauge']] },
    { fork: [4, 4], merge: [8, 3], cells: [[4, 3, 'bless'], [5, 3, 'fate'], [6, 3, 'joker'], [7, 3, ['warp', { label: 'B' }]]] },
  ];

  const make = (id: number, x: number, y: number, spec: Spec | undefined): Tile => {
    const [type, extra] = typeof spec === 'string' ? [spec, {}] : spec ? spec : ['plain' as TileType, {}];
    return { id, x, y, type, next: [], ...extra };
  };
  const tiles: Tile[] = coords.map(([x, y], id) => make(id, x, y, special[`${x},${y}`]));
  tiles.forEach((t, id) => { if (id + 1 < coords.length) t.next = [id + 1]; });
  const at = (x: number, y: number) => tiles.find((t) => t.x === x && t.y === y)!;

  for (const br of branches) {
    const fork = at(...br.fork);
    const merge = at(...br.merge);
    let prev = fork;
    for (const [x, y, spec] of br.cells) {
      const t = make(tiles.length, x, y, spec);
      tiles.push(t);
      prev.next.push(t.id);
      prev = t;
    }
    prev.next = [merge.id];
  }

  // 비밀 통로 짝 잇기
  const warps = tiles.filter((t) => t.type === 'warp');
  for (const w of warps) w.pair = warps.find((o) => o !== w && o.label === w.label)!.id;

  const start = at(0, 12).id;
  const goal = at(8, 0).id;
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
  return { id: 'village', name: '붐힐마을 한 바퀴', cols, rows, tiles, start, goal, dist, route };
}

export const BOARDS: Record<string, Board> = { village: buildVillageBoard() };
