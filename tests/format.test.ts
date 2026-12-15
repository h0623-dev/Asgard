import { describe, expect, it } from 'vitest';
import { formatDuration, formatNumber } from '../src/core/format';

describe('formatNumber', () => {
  it('작은 수는 정수로', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(999.9)).toBe('999');
  });
  it('단위 표기', () => {
    expect(formatNumber(1234)).toBe('1.23K');
    expect(formatNumber(45_600_000)).toBe('45.6M');
    expect(formatNumber(1e15)).toBe('1.00aa');
    expect(formatNumber(2.5e18)).toBe('2.50ab');
  });
  it('경계 반올림', () => {
    expect(formatNumber(999_999)).toBe('1.00M');
  });
  it('음수/무한', () => {
    expect(formatNumber(-1500)).toBe('-1.50K');
    expect(formatNumber(Infinity)).toBe('∞');
  });
});

describe('formatDuration', () => {
  it('시/분/초', () => {
    expect(formatDuration(42)).toBe('42초');
    expect(formatDuration(125)).toBe('2분 5초');
    expect(formatDuration(3 * 3600 + 7 * 60)).toBe('3시간 7분');
  });
});
