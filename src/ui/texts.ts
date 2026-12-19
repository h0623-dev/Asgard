/** 화면 문구(게임 방법, 칸 설명, 이모트)와 칸 모양 */
import { BANANA_STEPS, DUEL_ROUNDS, FLAG_HEAL, GAUGE_PER_STEP, GAUGE_TILE, JAIL_TURNS, KO_TO_WIN, MAX_PUSH, MAX_ROUNDS, PEACE_TURNS, SECOND_HEAD, WEATHER_BONUS, firstFaces } from '../shared/rules.ts';
import { ELEMENT_NAMES, ELEMENT_RIVAL, HAND_MAX, HAND_START, POSITIONS, WEATHER_NAMES, type Element, type TileType } from '../shared/data.ts';
import type { EmoteId } from '../shared/protocol.ts';

export const TILE_HELP: Record<TileType, string> = {
  start: '모두 여기서 출발합니다. 1:1 대결에서는 한 바퀴 돌아 내 출발 칸에 닿을 때마다 카드 1장',
  goal: '가장 먼저 닿으면 승리! 남은 칸 수와 딱 맞지 않아도 됩니다',
  plain: '아무 일도 없는 길입니다',
  item: '아이템 카드를 1장 얻습니다',
  bless: `카드를 ${HAND_MAX}장까지 꽉 채워 줍니다`,
  curse: '가진 카드를 모두 잃습니다',
  boost: '물살을 타고 몇 칸 더 갑니다(한 턴에 1번)',
  jail: `물풍선 감옥. ${JAIL_TURNS}턴 동안 갇힙니다. 내 차례에 주사위 2개가 같은 수면 탈출(바늘이 있으면 바로 탈출)`,
  warp: '같은 글자의 비밀 통로로 순간이동합니다(앞으로도, 뒤로도)',
  fate: '운명의 주사위 2개! 같은 수면 카드 2장, 차이 1~2는 3칸 뒤로, 3~4는 6칸 뒤로, 5면 출발점으로',
  gauge: `별가루. 기술 게이지 +${GAUGE_TILE}%`,
  lucky: '행운. 다음 이동 주사위가 4~6만 나옵니다',
  unlucky: '먹구름. 다음 이동 주사위가 1~3만 나옵니다',
  weather: `날씨가 바뀝니다. 싸우는 캐릭터가 날씨와 같은 속성이면 +${WEATHER_BONUS}, 약한 속성이면 -${WEATHER_BONUS}`,
  arena: '결투장. 여기 선 팀은 길을 막아, 지나가는 팀과 반드시 전투합니다',
  joker: '깜짝 칸. 밟을 때마다 다른 칸으로 변신합니다',
  flag: `속성 깃발(1:1 대결). 멈추면 내 깃발이 됩니다(상대 깃발이면 빼앗기). 4개를 모두 차지하면 승리! 내 깃발에 멈추면 체력 +${FLAG_HEAL}`,
};

export const HOW_TO_PLAY: string[] = [
  '2~4팀이 차례로 주사위를 굴려 길을 따라가고, 골에 가장 먼저 닿으면 승리합니다. 판은 붐힐마을·포레스트·해적선·팩토리·베거이 사막·아이스리온 랜드 여섯 곳입니다.',
  `팀전(2:2, 3:3)은 빨강 편과 파랑 편이 번갈아 굴립니다. 판을 시작할 때 면마다 빨강·파랑을 칠한 선공 주사위(${firstFaces(0).join('·')} 빨강, ${firstFaces(1).join('·')} 파랑)를 던져 나온 색의 편이 먼저 굴리고, 나중에 굴리는 편은 ${SECOND_HEAD}칸 앞에서 출발합니다. 우리 편 하나라도 골에 닿으면 우리 편 승리이고, 우리 편끼리는 싸우지 않으며 우리 편 물풍선 함정에도 걸리지 않습니다.`,
  '밀어주기(팀전): 움직이다 우리 편이 선 칸을 지나치면 그 편이 내 남은 칸의 반(내림)만큼 먼저 가고, 나는 남은 칸을 그대로 다 갑니다. 남은 4칸이면 우리 편 2칸·나 4칸, 3칸이면 우리 편 1칸·나 3칸, 1칸이면 밀지 않습니다. 밀린 우리 편은 주사위를 던진 것처럼 움직여서 함정에 걸리고, 멈춘 칸의 효과를 받고, 골에 닿으면 골인! 다만 갈림길은 무작위로 고르고, 지나치는 상대와는 고를 것 없이 꼭 싸웁니다. 밀린 우리 편은 다른 우리 편을 밀지 않습니다(밀어 주는 것은 주사위를 던진 사람만). 한 턴에 같은 편은 한 번만 밀리고, 갇혀 있는 우리 편은 밀 수 없습니다.',
  `1:1 대결은 골 없는 둥근 경기장(버블돔 스타디움)에서 둘이 맞은편부터 돕니다. 속성 깃발 칸에 멈추면 그 깃발을 차지하고 4개를 모두 차지하거나 상대를 탈락시키면 승리, ${DUEL_ROUNDS}라운드가 지나면 깃발이 많은 쪽이 이깁니다.`,
  `팀은 3명입니다. ${POSITIONS[0]} 자리는 덤빌 때 굴리는 공격 주사위 수와 공격력, ${POSITIONS[1]} 자리는 막을 때 굴리는 방어 주사위 수, ${POSITIONS[2]} 자리는 전투 합계에 더하는 작전 보너스를 맡습니다.`,
  '인연이 있는 캐릭터끼리 한 팀이면 판 내내 체력·공격력·전투 값 같은 작은 보너스가 붙습니다(캐릭터 탭 → 도감 → 인연).',
  '다른 팀이 있는 칸에 멈추면 전투! 움직인 팀이 덤빈 팀, 서 있던 팀이 막는 팀입니다.',
  '지나가는 길에 다른 팀이 있으면 덤빌지 고릅니다. 결투장에 선 팀은 피해 갈 수 없습니다.',
  '전투 카드·기술은 고르지 않습니다. 싸울 때마다 두 팀 모두 가진 전투 카드·전투 기술과 \'안 씀\' 가운데 하나가 같은 확률로 무작위로 나옵니다(운에 맡기세요!).',
  `주사위 합 + 작전 + 날씨(+ 인연)가 큰 쪽이 이깁니다. 진 팀은 이긴 팀 공격력에 차이의 절반을 더한 만큼 체력이 깎이고, 차이만큼(최대 ${MAX_PUSH}칸) 뒤로 밀립니다.`,
  `체력이 0이 되면 탈락합니다. 개인전은 상대 ${KO_TO_WIN}팀을 탈락시키면, 팀전은 상대 편을 모두 탈락시키면 그 자리에서 승리합니다.`,
  `카드는 ${HAND_START}장으로 시작해 ${HAND_MAX}장까지 들 수 있습니다. 내 차례 카드는 굴리기 전 1장 씁니다(바나나는 ${BANANA_STEPS}칸, 부엉이는 ${PEACE_TURNS}턴).`,
  `한 칸 갈 때마다 기술 게이지가 ${GAUGE_PER_STEP}% 찹니다. 게이지를 써서 내 차례 기술을 쓰고, 전투 기술은 게이지가 되면 전투 때 무작위로 나옵니다.`,
  `${MAX_ROUNDS}라운드가 지나면 골에 가장 가까운 팀부터 순위가 정해집니다(팀전은 골에 가장 가까운 팀의 편이 승리).`,
];

export const EMOTE_TEXT: Record<EmoteId, string> = { hi: '안녕!', gg: '잘했어!', wow: '와!', sorry: '미안해~' };

export const PLACE_LABEL = ['1등', '2등', '3등', '4등', '5등', '6등'];

/**
 * 발판 물건이 서는 특수 칸(보드와 칸 설명에 같이 쓴다). 그림은 kit/icons/pad_<칸 종류>.png:
 * 선물상자(item)·파란 보물함(bless)·빨간 악마(curse)·신발(boost)·나무 상자(fate)·무지개 별(gauge)·금화 주머니(lucky)·바나나(unlucky)
 */
export const PAD_TYPES = ['item', 'bless', 'curse', 'boost', 'fate', 'gauge', 'lucky', 'unlucky'] as const satisfies readonly TileType[];
export type PadType = (typeof PAD_TYPES)[number];
export const isPadType = (t: TileType): t is PadType => (PAD_TYPES as readonly TileType[]).includes(t);
export const padName = (t: PadType) => `pad_${t}`;

/** 칸 색과 기호(보드와 칸 설명에 같이 쓴다) */
export const TILE_LOOK: Record<TileType, { color: number; glyph: string }> = {
  start: { color: 0x56627e, glyph: '출발' },
  goal: { color: 0x222222, glyph: '골' },
  plain: { color: 0xe8d7a7, glyph: '' },
  item: { color: 0xff9f1c, glyph: '+1' },
  bless: { color: 0xff6fc8, glyph: '축' },
  curse: { color: 0x5b2a86, glyph: '심' },
  boost: { color: 0x1fb5d6, glyph: '>>' },
  jail: { color: 0x3d4a6b, glyph: '감' },
  warp: { color: 0x8a4dff, glyph: 'A' },
  fate: { color: 0xf5f5f5, glyph: '운' },
  gauge: { color: 0x2b3a7a, glyph: '★' },
  lucky: { color: 0xffc23d, glyph: '행' },
  unlucky: { color: 0x7d8597, glyph: '먹' },
  weather: { color: 0x18b9a0, glyph: '날' },
  arena: { color: 0xd8443c, glyph: 'VS' },
  joker: { color: 0x2aa36b, glyph: '?' },
  flag: { color: 0xd8443c, glyph: '깃' },
};

export const ELEMENT_COLOR: Record<Element, number> = { water: 0x2f8cff, fire: 0xff5a3c, wind: 0x37c98a, earth: 0xb07a3a };
export const WARP_COLOR: Record<string, number> = { A: 0x8a4dff, B: 0x18a5c9 };
export const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export function weatherText(w: Element | null): string {
  if (!w) return '맑음';
  return `${WEATHER_NAMES[w]} · ${ELEMENT_NAMES[w]} +${WEATHER_BONUS} / ${ELEMENT_NAMES[ELEMENT_RIVAL[w]]} -${WEATHER_BONUS}`;
}

/** 위쪽 막대용 짧은 날씨 */
export function weatherShort(w: Element | null): string {
  if (!w) return '맑음';
  return `${WEATHER_NAMES[w]} ${ELEMENT_NAMES[w]}+${WEATHER_BONUS} ${ELEMENT_NAMES[ELEMENT_RIVAL[w]]}-${WEATHER_BONUS}`;
}
