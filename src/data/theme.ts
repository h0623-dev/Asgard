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
import type { HeroId } from './heroes';
import type { ChapterId, EnemyId } from './enemies';
import type { UpgradeId } from './upgrades';

export interface NameDesc { name: string; desc: string }
export interface HeroTheme extends NameDesc { sprite: 'dao' | 'bazzi' | 'dizni' | 'marid' }

export const THEME = {
  /** 지키는 대상(성채 역할) */
  fortressName: '마을 방벽',
  heroes: {
    // 근접 단일: 디지니는 "가끔 엄청난 괴력을 보인다"
    warrior: { name: '디지니', desc: '가까이 온 적에게 괴력의 물풍선 한 방', sprite: 'dizni' },
    // 원거리 연사: 배찌는 "발이 무척 빠르다", 물풍선과 바늘 쓰는 법을 잘 안다
    archer: { name: '배찌', desc: '멀리 있는 적에게 재빠르게 연속 투척', sprite: 'bazzi' },
    // 범위: 다오는 "물풍선을 한꺼번에 많이 놓는 데 강하다"
    mage: { name: '다오', desc: '물풍선을 한꺼번에 던져 여러 적을 가둔다', sprite: 'dao' },
    // 지원: 마리드는 "현장에서 친구의 힘을 믿고 일을 맡길 줄 안다"
    priest: { name: '마리드', desc: '친구들을 응원하고 방벽을 보수한다', sprite: 'marid' },
  } satisfies Record<HeroId, HeroTheme>,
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
  upgrades: {
    fortress: { name: '방벽 보강', desc: '마을 방벽 최대 내구도 +15%' },
    gold: { name: '전리품 줍기', desc: '골드 획득량 +8%' },
    crit: { name: '정조준', desc: '치명타 확률 +1% (최대 40%)' },
    haste: { name: '물풍선 장전', desc: '공격 속도 +3% (최대 30회)' },
  } satisfies Record<UpgradeId, NameDesc>,
};

/** 화면 표시용: ⚠ 표시(임시 이름 표식)를 뗀다 */
export const displayName = (n: NameDesc) => n.name.replace(/^⚠/, '');
