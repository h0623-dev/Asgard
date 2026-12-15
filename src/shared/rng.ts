/**
 * 시드 기반 난수 (mulberry32).
 * 게임 상태에 32비트 상태값 하나만 저장하면 되므로 서버가 상태를 그대로 저장·복원할 수 있다.
 */
export function nextRandom(state: { rng: number }): number {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 0 이상 n 미만 정수 */
export function randomInt(state: { rng: number }, n: number): number {
  return Math.floor(nextRandom(state) * n);
}

/** 독립 난수 함수(테스트, 봇 시뮬레이션용) */
export function createRng(seed: number): () => number {
  const s = { rng: seed >>> 0 };
  return () => nextRandom(s);
}
