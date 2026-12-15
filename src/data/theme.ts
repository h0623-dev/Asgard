/**
 * IP 테마 레이어: 화면에 보이는 이름, 설명, 캐릭터 그림 키는 전부 여기서 정의한다.
 *
 * IP: NEXON REPLAY Lab Track, 붐힐마을 (크레이지아케이드·버블파이터·에어라이더)
 * 참고: assets/ip/raw/boomhill/lore (scripts/boomhill/fetch.sh 로 받음)
 *
 * 원칙
 * - 세계관 문서에 있는 이름(다오, 배찌, 디지니, 마리드, 대왕문어, 대왕골렘, 황제물개, 샌드킹,
 *   사막원숭이, 선인장산쵸, 붐힐마을, 베거이 사막 등)은 그대로 쓴다.
 * - 세계관에 이름이 없는 몬스터는 "설명형 임시 이름"을 쓴다(⚠ 표시). 공식 설정처럼 소개하지 않는다.
 * - 카트라이더 출신 설정(타키, 에리니, 리바스키, 디스오더, 노르테유 등)은 쓰지 않는다(약관상 다른 넥슨 IP).
 * - 넥슨 공식작, 후속작으로 오인될 표현을 피한다.
 */
import type { CharacterId, Rarity } from './characters';
import type { ChapterId, EnemyId } from './enemies';
import type { ItemId } from './items';
import type { GearSlot } from './gear';

export interface NameDesc { name: string; desc: string }
export interface CharacterTheme extends NameDesc {
  /** 특성 한 줄 */
  trait: string;
}

export const THEME = {
  /** 게임 안에서 부르는 파티 이름 */
  partyName: '붐힐 수비대',
  characters: {
    dao: { name: '다오', desc: '물풍선을 한꺼번에 많이 놓는 데 강하다', trait: '물풍선 +1' },
    bazzi: { name: '배찌', desc: '발이 무척 빠르다', trait: '이동 속도 +30%' },
    uni: { name: '우니', desc: '귀여운 외모로 인기를 독차지한다', trait: '파티 골드 +15%' },
    kephi: { name: '케피', desc: '겁이 많지만 우직하다', trait: '체력 +80%, 몬스터가 먼저 노린다' },
    dizni: { name: '디지니', desc: '가끔 엄청난 괴력을 보인다', trait: '피해 +25%' },
    marid: { name: '마리드', desc: '친구의 힘을 믿고 일을 맡긴다', trait: '파티 피해 +20%' },
    sue: { name: '수', desc: '누구에게나 존댓말을 쓰는 울보', trait: '파티 초당 체력 3% 회복' },
    ethi: { name: '에띠', desc: '붐힐마을 최고의 물폭탄 기술자', trait: '물줄기 +1, 심지 25% 빠름' },
    mos: { name: '모스', desc: '기발한 생각으로 늘 무언가를 만든다', trait: '연쇄 폭발 피해 +60%' },
    lodumani: { name: '로두마니', desc: '로두마니 해적단의 우두머리', trait: '물풍선 +1, 물줄기 +1' },
  } satisfies Record<CharacterId, CharacterTheme>,
  rarity: { common: '일반', rare: '희귀', legend: '전설' } satisfies Record<Rarity, string>,
  items: {
    damage: { name: '물풍선 위력', desc: '모든 물풍선 피해 +20%, 25레벨마다 2배' },
    balloon: { name: '물풍선', desc: '한 번에 놓을 수 있는 물풍선 +1' },
    power: { name: '물약', desc: '물줄기 길이 +1칸' },
    fuse: { name: '짧은 심지', desc: '물풍선이 터지는 시간 6% 단축' },
    speed: { name: '신발', desc: '이동 속도 +6%' },
    gold: { name: '동전 주머니', desc: '골드 획득량 +10%' },
  } satisfies Record<ItemId, NameDesc>,
  gearSlots: { hat: '모자', outfit: '옷', trinket: '장신구' } satisfies Record<GearSlot, string>,
  gearStat: { hat: '피해', outfit: '체력', trinket: '골드' } satisfies Record<GearSlot, string>,
  gearGrades: ['일반', '고급', '희귀', '영웅', '전설'],
  stageItems: { balloon: '물풍선 +1', power: '물줄기 +1', speed: '속도 업' },
  chapters: {
    harbor: { name: '붐힐 항구', desc: '대왕문어가 이끄는 문어해적단이 해변으로 몰려온다' },
    forest: { name: '포레스트', desc: '숲에서 땅을 울리며 대왕골렘이 굴러온다' },
    plains: { name: '남쪽 평원', desc: '황제물개 군단이 물폭탄 훈련을 마치고 쳐들어온다' },
    desert: { name: '베거이 사막', desc: '사막의 수호자 샌드킹이 사막 친구들을 불렀다' },
  } satisfies Record<ChapterId, NameDesc>,
  enemies: {
    pirate: { name: '⚠해적 졸개', desc: '' },
    pirateFast: { name: '⚠날쌘 해적 졸개', desc: '' },
    pirateTank: { name: '⚠덩치 해적 졸개', desc: '' },
    octopus: { name: '대왕문어', desc: '문어해적단을 이끄는 몬스터' },
    pebble: { name: '⚠굴러온 돌', desc: '' },
    lizard: { name: '⚠숲 도마뱀', desc: '' },
    stonehead: { name: '⚠돌머리', desc: '' },
    golem: { name: '대왕골렘', desc: '고대마법으로 움직이는 바위' },
    fish: { name: '⚠초록 물고기', desc: '' },
    bird: { name: '⚠파랑새', desc: '' },
    goldfish: { name: '⚠황금 물고기', desc: '' },
    seal: { name: '황제물개', desc: '황제물개 군단을 이끄는 몬스터' },
    kuo: { name: '⚠모래 덩이', desc: '' },
    monkey: { name: '사막원숭이', desc: '샌드킹과 함께 사막을 지킨다' },
    sancho: { name: '선인장산쵸', desc: '스스로를 가시왕 산쵸라고 부른다' },
    sandking: { name: '샌드킹', desc: '사막의 수호자' },
  } satisfies Record<EnemyId, NameDesc>,
};

/** 화면 표시용: ⚠ 표시(임시 이름 표식)를 뗀다 */
export const displayName = (n: NameDesc) => n.name.replace(/^⚠/, '');
