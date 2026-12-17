/**
 * 인연(원작 모바일판의 인연 도감처럼): 정해 둔 캐릭터끼리 한 팀(출전 3명)에 있으면 판 내내 작은 보너스.
 * 쌍은 붐힐마을 세계관 관계도(assets/ip/raw/boomhill/lore 40_relations·30_characters, 저장소에는 없음)에 적힌
 * 우리 캐릭터 10명 사이의 관계에서 골랐다. 짝사랑·질투·납치·숙적처럼 팀 보너스로 어울리지 않는 관계는 뺐고,
 * 관계가 없는 수·로두마니도 인연이 있도록 같은 속성 셋(물·흙, 불·바람은 두 명뿐)을 더했다.
 * 세계관은 참고용 통합 설정이라 게임 안에서 '공식 설정'이라고 소개하지 않는다.
 * 숫자는 봇끼리 재어(npm run balance -- bonds, 2026-12-17) 인연 하나가 개인전 1등 비율을 1.4~2.9%p 올리도록 맞췄다
 * (판을 뒤집지는 않고 조합을 고를 까닭이 되는 정도, 캐릭터별 1등 비율은 0.9%p 넘게 바뀌지 않음, docs/02 6장).
 */
import { CHARACTERS, type CharId } from './data.ts';

export const BOND_IDS = ['pals', 'close', 'trust', 'tinker', 'easy', 'rival', 'care', 'water3', 'earth3'] as const;
export type BondId = (typeof BOND_IDS)[number];

/** 보너스. hp: 팀 체력, power: 공격력(이겼을 때 피해), atk: 덤빌 때 최종 값, def: 막을 때 최종 값, gauge: 처음 기술 게이지(%) */
export interface BondFx { hp: number; power: number; atk: number; def: number; gauge: number }

export interface BondDef {
  id: BondId;
  name: string;
  members: CharId[];
  fx: Partial<BondFx>;
  /** 한두 줄 이야기(세계관 관계도를 우리 말로) */
  story: string;
}

export const BONDS: Record<BondId, BondDef> = {
  pals: { id: 'pals', name: '단짝', members: ['dao', 'bazzi'], fx: { atk: 1, def: 1 }, story: '다오는 배찌를 믿고 함께 움직이고, 배찌는 위기에서 다오 곁을 떠나지 않아요.' },
  close: { id: 'close', name: '가까운 친구', members: ['dao', 'dizni'], fx: { hp: 5 }, story: '서로 믿고 돕는 가까운 친구예요. 다오가 위험한 결정을 하면 디지니가 말려요.' },
  trust: { id: 'trust', name: '믿고 맡기는 사이', members: ['marid', 'dizni'], fx: { power: 2 }, story: '마리드는 현장에서 디지니의 힘을 믿고 일을 맡길 줄 알아요.' },
  tinker: { id: 'tinker', name: '기술자 동료', members: ['ethi', 'mos'], fx: { gauge: 25 }, story: '서로의 실력을 인정하는 기술자예요. 시험을 건너뛰는 모스와 완벽한 조건을 기다리는 에띠.' },
  easy: { id: 'easy', name: '편한 친구', members: ['bazzi', 'kephi'], fx: { hp: 5 }, story: '함께 지내기 편한 사이예요. 자주 덜렁대는 배찌를 케피가 챙겨요.' },
  rival: { id: 'rival', name: '승부 상대', members: ['dao', 'uni'], fx: { atk: 2, power: 1 }, story: '우니는 다오에게 대등한 승부 상대로 인정받고 싶어 해요.' },
  care: { id: 'care', name: '챙겨 주는 사이', members: ['kephi', 'uni'], fx: { def: 2 }, story: '케피는 우니가 무사히 돌아왔는지 챙겨요. 우니도 도움이 필요할 땐 케피를 찾아요.' },
  water3: { id: 'water3', name: '물 친구 셋', members: ['dao', 'marid', 'sue'], fx: { hp: 6 }, story: '물 속성 세 친구가 한 팀이 되면 더 든든해요.' },
  earth3: { id: 'earth3', name: '흙 친구 셋', members: ['dizni', 'kephi', 'lodumani'], fx: { hp: 4, def: 1 }, story: '흙 속성 세 캐릭터가 한 팀이 되면 더 든든해요.' },
};

const ZERO: BondFx = { hp: 0, power: 0, atk: 0, def: 0, gauge: 0 };

/** 팀(3명)에서 켜지는 인연 */
export function bondsOf(team: readonly (CharId | { id: CharId })[]): BondId[] {
  const ids = new Set(team.map((m) => (typeof m === 'string' ? m : m.id)));
  return BOND_IDS.filter((b) => BONDS[b].members.every((c) => ids.has(c)));
}

/** 켜진 인연 보너스를 더한 값 */
export function bondFx(bonds: readonly BondId[] | undefined): BondFx {
  const out = { ...ZERO };
  for (const b of bonds ?? []) {
    const fx = BONDS[b]?.fx;
    if (!fx) continue;
    for (const k of Object.keys(ZERO) as (keyof BondFx)[]) out[k] += fx[k] ?? 0;
  }
  return out;
}

/** 보너스를 짧은 글로: '전투 +1', '체력 +3', '공격력 +1', '덤빌 때 +1', '막을 때 +1', '처음 기술 게이지 +25%' */
export function bondFxText(fx: Partial<BondFx>): string {
  const bits: string[] = [];
  if (fx.hp) bits.push(`체력 +${fx.hp}`);
  if (fx.power) bits.push(`공격력 +${fx.power}`);
  if (fx.atk && fx.atk === fx.def) bits.push(`전투 +${fx.atk}`);
  else {
    if (fx.atk) bits.push(`덤빌 때 +${fx.atk}`);
    if (fx.def) bits.push(`막을 때 +${fx.def}`);
  }
  if (fx.gauge) bits.push(`처음 기술 게이지 +${fx.gauge}%`);
  return bits.join(', ');
}

/** 인연 이름과 사람들: '단짝(다오·배찌)' */
export function bondLabel(b: BondId): string {
  return `${BONDS[b].name}(${BONDS[b].members.map((c) => CHARACTERS[c].name).join('·')})`;
}
