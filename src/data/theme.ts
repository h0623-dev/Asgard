/**
 * IP 테마 레이어 — 화면에 보이는 이름/설명은 전부 여기서만 정의한다.
 *
 * 지금 값은 전부 임시(플레이스홀더)다. 아스가르드 IP 공식 자료(세계관 설정, 직업명,
 * 몬스터명, 지명)를 받으면 이 파일과 assets/ip/ 의 이미지만 교체하면 되도록 설계했다.
 * 공식 자료에 없는 고유명사를 임의로 만들어 IP 설정처럼 쓰지 말 것.
 */
import type { HeroId } from './heroes';
import type { EnemyId } from './enemies';
import type { UpgradeId } from './upgrades';

export interface NameDesc { name: string; desc: string }

export const THEME = {
  fortressName: '성채',
  heroes: {
    warrior: { name: '전사', desc: '성벽 앞 근접 적에게 강한 일격' },
    archer: { name: '궁수', desc: '멀리 있는 적을 빠르게 연사' },
    mage: { name: '마법사', desc: '범위 마법으로 여러 적을 공격' },
    priest: { name: '사제', desc: '성채를 치유하고 아군 공격력 강화' },
  } satisfies Record<HeroId, NameDesc>,
  enemies: {
    slime: { name: '슬라임', desc: '' },
    wolf: { name: '늑대', desc: '' },
    goblin: { name: '고블린', desc: '' },
    troll: { name: '트롤 (보스)', desc: '' },
  } satisfies Record<EnemyId, NameDesc>,
  upgrades: {
    fortress: { name: '성벽 보강', desc: '성채 최대 체력 +15%' },
    gold: { name: '전리품 수집', desc: '골드 획득량 +8%' },
    crit: { name: '급소 공략', desc: '치명타 확률 +1% (최대 40%)' },
    haste: { name: '전투 함성', desc: '공격 속도 +3% (최대 30회)' },
  } satisfies Record<UpgradeId, NameDesc>,
};
