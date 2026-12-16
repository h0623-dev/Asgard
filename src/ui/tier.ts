/** 랭크 등급 표시(로비 랭킹 탭·광장·친구·판 결과에서 같이 쓴다). 그림 없이 글자와 색만 쓴다 */
import { tierOf, type Tier } from '../shared/ranking.ts';
import { el } from './dom.ts';

/** 등급 이름표. points 를 주면 그 점수의 등급 */
export function tierPill(t: Tier | number, cls = ''): HTMLElement {
  const tier = typeof t === 'number' ? tierOf(t) : t;
  return el('span', { class: `tier t-${tier.id}${cls ? ` ${cls}` : ''}` }, tier.name);
}

/** +24 / -8 / ±0 */
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `${n}` : '±0');
