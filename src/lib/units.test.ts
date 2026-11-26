import { describe, expect, it } from 'vitest';
import { formatWeight, fromKg, toKg } from './units.js';

describe('units', () => {
  it('converts lb to kg with the exact factor and kg passes through', () => {
    expect(toKg({ value: 100, unit: 'lb' })).toBeCloseTo(45.359237, 6);
    expect(toKg({ value: 200, unit: 'kg' })).toBe(200);
  });

  it('round-trips through kg', () => {
    expect(fromKg(toKg({ value: 272.5, unit: 'lb' }), 'lb')).toBeCloseTo(272.5, 9);
  });

  it('formats in the asked unit, to the nearest quarter, without trailing zeros', () => {
    expect(formatWeight({ value: 272.5, unit: 'lb' }, 'lb')).toBe('272.5 lb');
    expect(formatWeight({ value: 100, unit: 'kg' }, 'lb')).toBe('220.5 lb');
    expect(formatWeight({ value: 225, unit: 'lb' }, 'kg')).toBe('102 kg');
  });
});
