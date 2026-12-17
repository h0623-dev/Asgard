/**
 * 재화: 코인(판에서 버는 게임 돈)과 다이아(현금으로 충전하는 재화).
 * - 꾸미기(장식·물풍선·주사위·이름표)는 코인 또는 다이아로 산다. 다이아 값은 코인 값의 1/10(올림).
 * - 다이아 충전은 Google Play 결제만 쓴다(랩 트랙 규정, docs/01). 앱이 Google Play 에서 사고, 서버가 Google 의 서명을 확인한 뒤
 *   다이아를 넣는다(server/play-billing.ts). 한 결제(구매 토큰)는 한 번만 넣는다.
 * - 상품 id 는 Play Console › 수익 창출 › 인앱 상품의 '제품 ID'와 같아야 한다(docs/03).
 * 뽑기는 지금처럼 코인만 쓴다(다이아로 뽑으면 확률형 아이템 유료 판매가 되어 확률 공개 의무가 늘어난다).
 */
import type { Profile } from './progression.ts';

/** 다이아 충전 상품: gems 기본 + bonus 덤, won 은 VAT 포함 가격(Play Console 에 같은 값으로 넣는다. 앱은 Google Play 가 알려 준 가격을 보인다) */
export interface GemPack { id: string; gems: number; bonus: number; won: number; pic: 'gem' | 'gem_box' | 'gem_pile' }
export const GEM_PACKS: readonly GemPack[] = [
  { id: 'gems_60', gems: 60, bonus: 0, won: 1200, pic: 'gem' },
  { id: 'gems_300', gems: 300, bonus: 30, won: 5900, pic: 'gem' },
  { id: 'gems_600', gems: 600, bonus: 90, won: 11000, pic: 'gem_box' },
  { id: 'gems_1800', gems: 1800, bonus: 400, won: 33000, pic: 'gem_pile' },
];
export const gemPack = (id: unknown): GemPack | undefined => GEM_PACKS.find((p) => p.id === id);
/** 한 상품을 사면 받는 다이아 */
export const packGems = (p: GemPack) => p.gems + p.bonus;

/** 꾸미기 다이아 값: 코인 값의 1/10(올림) */
export const gemPriceOf = (coins: number) => Math.ceil(coins / 10);

export type PayWith = 'coins' | 'gems';
export const PAY_NAMES: Record<PayWith, string> = { coins: '코인', gems: '다이아' };

/** 값 치르기: 모자라면 null */
export function pay(p: Profile, coins: number, how: PayWith): Profile | null {
  if (how === 'gems') {
    const g = gemPriceOf(coins);
    return p.gems >= g ? { ...p, gems: p.gems - g } : null;
  }
  return p.coins >= coins ? { ...p, coins: p.coins - coins } : null;
}

/** '1,200원' */
export const wonText = (won: number) => `${won.toLocaleString('ko-KR')}원`;

/** 충전 창 안내(전자상거래법 청약철회, 미성년자 결제). 충전 창과 docs/02 에 같은 글 */
export const PAY_NOTICE = [
  '가격은 부가세를 포함한 값이에요. 결제는 Google Play 로 해요.',
  '산 다이아를 하나도 쓰지 않았다면 산 날부터 7일 안에 청약철회(결제 취소)할 수 있어요. 일부를 쓴 상품은 청약철회할 수 없어요.',
  '다이아로 산 꾸미기는 바로 쓰는 디지털 콘텐츠라 청약철회할 수 없어요.',
  '미성년자가 법정대리인의 동의 없이 결제하면 본인이나 법정대리인이 취소할 수 있어요.',
  '결제 취소·환불은 Google Play 에 요청하거나 게임 문의로 알려 주세요. 환불되면 그 결제로 받은 다이아는 빠져요.',
];
