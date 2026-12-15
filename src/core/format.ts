const SMALL_UNITS = ['', 'K', 'M', 'B', 'T'];

/** 방치형 게임식 큰 수 표기: 1.23K, 45.6M, 7.89aa ... */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '∞';
  if (n < 0) return '-' + formatNumber(-n);
  if (n < 1000) return Math.floor(n).toString();
  const tier = Math.floor(Math.log10(n) / 3);
  let value = n / Math.pow(1000, tier);
  // 반올림으로 1000.00이 되는 경계 처리
  if (value >= 999.995) { value /= 1000; return withUnit(value, tier + 1); }
  return withUnit(value, tier);
}

function withUnit(value: number, tier: number): string {
  let unit: string;
  if (tier < SMALL_UNITS.length) unit = SMALL_UNITS[tier];
  else {
    const idx = tier - SMALL_UNITS.length;
    if (idx >= 26 * 26) return value.toFixed(2) + 'e' + tier * 3;
    unit = String.fromCharCode(97 + Math.floor(idx / 26)) + String.fromCharCode(97 + (idx % 26));
  }
  const digits = value < 10 ? 2 : value < 100 ? 1 : 0;
  return value.toFixed(digits) + unit;
}

export function formatDuration(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return `${m}분 ${s % 60}초`;
  return `${s}초`;
}
