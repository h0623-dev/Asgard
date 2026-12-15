/**
 * 게임 데이터: 캐릭터, 아이템 카드, 몬스터, 보드.
 * 서버와 클라이언트가 같이 쓴다(브라우저·Node 모두에서 돌아가는 순수 데이터).
 *
 * IP: NEXON REPLAY Lab Track, 붐힐마을(크레이지아케이드 캐릭터·아이템·몬스터).
 * 이름은 붐힐마을 통합세계관(assets/ip/raw/boomhill/lore) 기준. 세계관에 없는 이름은 쓰지 않는다.
 * 다른 회사 게임(장르 참고작)의 이름·용어·칸 이름·캐릭터는 쓰지 않는다.
 */

// ── 주사위 면 ──
/** '3' = 공격 3, 's2' = 방어 2, '*' = 캐릭터 스킬 */
export type Face = string;
export interface ParsedFace { kind: 'atk' | 'def' | 'star'; value: number }
export function parseFace(f: Face): ParsedFace {
  if (f === '*') return { kind: 'star', value: 0 };
  if (f.startsWith('s')) return { kind: 'def', value: Number(f.slice(1)) };
  return { kind: 'atk', value: Number(f) };
}

// ── 캐릭터 ──
export const CHAR_IDS = ['dao', 'bazzi', 'dizni', 'marid', 'uni', 'kephi', 'sue', 'mos', 'ethi', 'lodumani'] as const;
export type CharId = (typeof CHAR_IDS)[number];
export type Rarity = 'common' | 'rare' | 'legend';

export interface CharDef {
  id: CharId;
  name: string;
  rarity: Rarity;
  /** 1레벨 체력 */
  hp: number;
  /** 1레벨 주사위 6면 */
  faces: Face[];
  /** ★ 면이 나왔을 때 */
  skill: { name: string; desc: string };
  /** 팀의 첫 번째 칸(리더)일 때 */
  leader: { name: string; desc: string };
  /** 소개 한 줄 (세계관 기준) */
  bio: string;
}

export const CHARACTERS: Record<CharId, CharDef> = {
  dao: {
    id: 'dao', name: '다오', rarity: 'common', hp: 10, faces: ['1', '2', '3', '4', 's2', '*'],
    skill: { name: '물풍선 한가득', desc: '공격 +4' },
    leader: { name: '침착함', desc: '이동 주사위 1이 나오면 2칸 간다' },
    bio: '물풍선을 한꺼번에 많이 놓는 데 강하다',
  },
  bazzi: {
    id: 'bazzi', name: '배찌', rarity: 'common', hp: 9, faces: ['1', '2', '2', '3', '4', '*'],
    skill: { name: '기습', desc: '이번 배틀에서 상대 방어 무시' },
    leader: { name: '날쌘 발', desc: '이동 주사위 6이 나오면 1칸 더' },
    bio: '발이 무척 빠르다',
  },
  dizni: {
    id: 'dizni', name: '디지니', rarity: 'common', hp: 11, faces: ['1', '1', '2', '4', '5', '*'],
    skill: { name: '괴력', desc: '공격 +5' },
    leader: { name: '몬스터 사냥꾼', desc: '몬스터와 싸울 때 공격 +1' },
    bio: '가끔 엄청난 괴력을 보인다',
  },
  marid: {
    id: 'marid', name: '마리드', rarity: 'common', hp: 11, faces: ['s1', 's2', '2', '3', '3', '*'],
    skill: { name: '응원', desc: '우리 팀 공격 주사위 하나마다 +1' },
    leader: { name: '수집가', desc: '카드를 4장까지 들고, 카드를 얻을 때마다 1장 더' },
    bio: '친구의 힘을 믿고 일을 맡긴다',
  },
  uni: {
    id: 'uni', name: '우니', rarity: 'rare', hp: 9, faces: ['2', '2', '3', '3', 's2', '*'],
    skill: { name: '반짝 회복', desc: '체력 3 회복' },
    leader: { name: '인기 스타', desc: '신발 카드 2장을 들고 출발' },
    bio: '귀여운 외모로 인기를 독차지한다',
  },
  kephi: {
    id: 'kephi', name: '케피', rarity: 'rare', hp: 13, faces: ['s1', 's2', 's3', '1', '2', '*'],
    skill: { name: '철벽', desc: '방어 +5' },
    leader: { name: '우직함', desc: '바나나에 미끄러지지 않는다' },
    bio: '겁이 많지만 우직하다',
  },
  sue: {
    id: 'sue', name: '수', rarity: 'rare', hp: 10, faces: ['1', '2', 's1', 's2', '3', '*'],
    skill: { name: '토닥토닥', desc: '체력 4 회복' },
    leader: { name: '보살핌', desc: '쉼터를 지날 때마다 체력 30% 회복, 카드 1장' },
    bio: '누구에게나 존댓말을 쓰는 울보',
  },
  mos: {
    id: 'mos', name: '모스', rarity: 'rare', hp: 10, faces: ['1', '2', '3', '3', 's2', '*'],
    skill: { name: '로켓 신발', desc: '공격 +2, 다음 이동 +2' },
    leader: { name: '발명가', desc: '물살 칸에서 1칸 더 간다' },
    bio: '기발한 생각으로 늘 무언가를 만든다',
  },
  ethi: {
    id: 'ethi', name: '에띠', rarity: 'legend', hp: 10, faces: ['2', '2', '3', '3', '4', '*'],
    skill: { name: '물줄기 저격', desc: '공격 +2, 상대 카드 1장을 터뜨린다' },
    leader: { name: '물폭탄 기술자', desc: '상대의 물풍선 함정에 갇히지 않는다' },
    bio: '붐힐마을 최고의 물폭탄 기술자',
  },
  lodumani: {
    id: 'lodumani', name: '로두마니', rarity: 'legend', hp: 13, faces: ['2', '3', '3', '4', 's2', '*'],
    skill: { name: '약탈', desc: '공격 +3, 이기면 카드 1장 더 뺏는다' },
    leader: { name: '해적 두목', desc: '배틀에서 이기면 상대를 2칸 밀어낸다' },
    bio: '로두마니 해적단의 우두머리',
  },
};

export const MAX_LEVEL = 10;

/** 레벨 반영 능력치: 레벨마다 체력 +1, 5·9레벨에 가장 낮은 공격 면 +1 */
export function charStats(id: CharId, level: number): { hp: number; faces: Face[] } {
  const def = CHARACTERS[id];
  const lv = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  const faces = [...def.faces];
  const ups = (lv >= 5 ? 1 : 0) + (lv >= 9 ? 1 : 0);
  for (let u = 0; u < ups; u++) {
    let best = -1;
    for (let i = 0; i < faces.length; i++) {
      const f = parseFace(faces[i]);
      if (f.kind !== 'atk') continue;
      if (best < 0 || f.value < parseFace(faces[best]).value) best = i;
    }
    if (best >= 0) faces[best] = String(parseFace(faces[best]).value + 1);
  }
  return { hp: def.hp + (lv - 1), faces };
}

// ── 아이템 카드 (크레이지아케이드 아이템) ──
export const ITEM_IDS = ['shoe', 'balloon', 'dart', 'banana', 'needle', 'shield', 'ginseng'] as const;
export type ItemId = (typeof ITEM_IDS)[number];
export interface ItemDef {
  id: ItemId;
  name: string;
  desc: string;
  /** true면 직접 쓰지 않고 필요할 때 저절로 쓰인다 */
  auto: boolean;
  /** 아이템 칸에서 나올 가중치 */
  weight: number;
}
export const ITEMS: Record<ItemId, ItemDef> = {
  shoe: { id: 'shoe', name: '신발', desc: '이번 이동 +3칸', auto: false, weight: 3 },
  balloon: { id: 'balloon', name: '물풍선', desc: '지금 칸에 함정을 놓는다. 지나가는 상대는 1턴 갇힌다', auto: false, weight: 3 },
  dart: { id: 'dart', name: '다트', desc: '앞쪽 8칸 안의 가장 가까운 상대에게 피해 4', auto: false, weight: 2 },
  banana: { id: 'banana', name: '바나나', desc: '가장 앞선 상대를 2칸 뒤로 미끄러뜨린다', auto: false, weight: 2 },
  needle: { id: 'needle', name: '바늘', desc: '물풍선에 갇히면 저절로 터뜨리고 빠져나온다', auto: true, weight: 2 },
  shield: { id: 'shield', name: '방패', desc: '배틀에서 받는 피해를 한 번 막는다(저절로)', auto: true, weight: 2 },
  ginseng: { id: 'ginseng', name: '산삼', desc: '체력 8 회복', auto: false, weight: 2 },
};
export const HAND_MAX = 3;
/** 마리드가 리더면 4장 */
export const handMax = (leader: CharId) => (leader === 'marid' ? 4 : HAND_MAX);

// ── 몬스터 (붐힐마을 세계관의 몬스터) ──
export interface MonsterDef {
  id: string;
  name: string;
  /** scripts/boomhill/build_assets.py MONSTERS 키 */
  sprite: string;
  hp: number;
  faces: Face[];
  dice: number;
}
export const MONSTERS: Record<string, MonsterDef> = {
  octopusPirate: { id: 'octopusPirate', name: '문어해적단', sprite: 'SM00', hp: 5, faces: ['0', '1', '1', '2', '2', '3'], dice: 2 },
  forestFriend: { id: 'forestFriend', name: '숲 몬스터', sprite: 'SM05', hp: 6, faces: ['0', '1', '2', '2', '3', '3'], dice: 2 },
  golem: { id: 'golem', name: '대왕골렘', sprite: 'BM07', hp: 9, faces: ['1', '2', '2', '3', '4', '5'], dice: 2 },
  sealSoldier: { id: 'sealSoldier', name: '황제물개 군단', sprite: 'SM09', hp: 7, faces: ['1', '1', '2', '3', '3', '4'], dice: 2 },
  seal: { id: 'seal', name: '황제물개', sprite: 'BM02', hp: 10, faces: ['1', '2', '3', '3', '4', '5'], dice: 2 },
  monkey: { id: 'monkey', name: '사막원숭이', sprite: 'S2_MONKEY', hp: 8, faces: ['1', '2', '2', '3', '4', '4'], dice: 2 },
};

// ── 보드 ──
export type TileType =
  | 'start' | 'goal' | 'plain' | 'item' | 'monster' | 'gate'
  | 'boost' | 'slip' | 'heal' | 'checkpoint' | 'dice' | 'water';

export interface Tile {
  id: number;
  x: number;
  y: number;
  type: TileType;
  /** 갈 수 있는 다음 칸. 갈림길이면 [본길, 지름길] 순서 */
  next: number[];
  /** monster·gate 칸의 몬스터 */
  monster?: string;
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
}

export const TILE_NAMES: Record<TileType, string> = {
  start: '출발', goal: '골', plain: '길', item: '아이템', monster: '몬스터', gate: '지름길 문지기',
  boost: '물살', slip: '바나나 길', heal: '분수', checkpoint: '쉼터', dice: '한 번 더', water: '물웅덩이',
};

/**
 * 붐힐마을 한 바퀴: 9×13 칸 위를 지그재그로 올라가는 길.
 * 두 군데 갈림길(4,8)·(4,4)에서 문지기 몬스터를 이기면 9칸을 건너뛰는 지름길로 간다.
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

  const special: Record<string, TileType> = {
    '0,12': 'start', '2,12': 'item', '4,12': 'monster', '6,12': 'boost', '8,11': 'water',
    '8,10': 'checkpoint', '6,10': 'item', '4,10': 'monster', '3,10': 'slip', '1,10': 'dice', '0,9': 'heal',
    '0,8': 'checkpoint', '2,8': 'item', '6,8': 'monster', '7,8': 'boost', '8,7': 'item',
    '8,6': 'checkpoint', '7,6': 'slip', '5,6': 'monster', '2,6': 'item', '1,6': 'water', '0,5': 'heal',
    '0,4': 'checkpoint', '2,4': 'monster', '3,4': 'item', '5,4': 'dice', '6,4': 'monster', '7,4': 'item', '8,3': 'boost',
    '8,2': 'checkpoint', '7,2': 'slip', '6,2': 'monster', '3,2': 'item', '1,2': 'monster', '0,1': 'heal',
    '0,0': 'checkpoint', '2,0': 'item', '3,0': 'slip', '5,0': 'monster', '6,0': 'water', '7,0': 'dice', '8,0': 'goal',
  };
  const monsterFor = (y: number) => (y >= 10 ? 'octopusPirate' : y >= 6 ? 'forestFriend' : y >= 2 ? 'sealSoldier' : 'monkey');

  const tiles: Tile[] = coords.map(([x, y], id) => {
    const type = special[`${x},${y}`] ?? 'plain';
    const t: Tile = { id, x, y, type, next: id + 1 < coords.length ? [id + 1] : [] };
    if (type === 'monster') t.monster = monsterFor(y);
    return t;
  });
  const at = (x: number, y: number) => tiles.find((t) => t.x === x && t.y === y)!;

  // 지름길: (4,8)→(4,7)→(4,6), (4,4)→(4,3)→(4,2)
  for (const [fy, gate] of [[8, 'golem'], [4, 'seal']] as const) {
    const fork = at(4, fy);
    const merge = at(4, fy - 2);
    const g: Tile = { id: tiles.length, x: 4, y: fy - 1, type: 'gate', next: [merge.id], monster: gate };
    tiles.push(g);
    fork.next = [fork.next[0], g.id];
  }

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
  return { id: 'village', name: '붐힐마을 한 바퀴', cols, rows, tiles, start, goal, dist };
}

export const BOARDS: Record<string, Board> = { village: buildVillageBoard() };
