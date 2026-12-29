import { describe, expect, it } from 'vitest';
import {
  isTooHeavy,
  isUnit,
  isWeight,
  showEstimated1RM,
  showVolume,
  showWeight,
  toKg,
  unitNames,
  type Unit,
} from './units.js';

function set(weight: number, unit: Unit, reps: number) {
  return { weight, unit, reps, weightKg: toKg(weight, unit) };
}

describe('converting to kg', () => {
  it('is exact', () => {
    expect(toKg(225, 'lb')).toBe('102.05828325');
    expect(toKg(0.001, 'lb')).toBe('0.00045359237');
    expect(toKg(110.5, 'kg')).toBe('110.5');
    expect(toKg(0, 'lb')).toBe('0');
  });
});

describe('showing a weight', () => {
  it('rounds a half up to 2 decimals after converting', () => {
    expect(showWeight(set(225, 'lb', 1), 'kg')).toBe(102.06);
    expect(showWeight(set(110, 'kg', 1), 'lb')).toBe(242.51);
    expect(showVolume(set(22.125, 'kg', 1), 'kg')).toBe(22.13);
    expect(showVolume(set(1.005, 'kg', 1), 'kg')).toBe(1.01);
  });

  it('returns the original number if its own unit is asked for', () => {
    expect(showWeight(set(22.125, 'kg', 1), 'kg')).toBe(22.125);
    expect(showWeight(set(225.555, 'lb', 1), 'lb')).toBe(225.555);
  });

  it('shows the values of the example in the API contract', () => {
    expect(showVolume(set(225, 'lb', 8), 'kg')).toBe(816.47);
    expect(showVolume(set(225, 'lb', 8), 'lb')).toBe(1800);
    expect(showEstimated1RM(set(225, 'lb', 8), 'kg')).toBe(129.27);
    expect(showEstimated1RM(set(225, 'lb', 8), 'lb')).toBe(285);
  });

  it('rounds an exact half in lb up, although the value is calculated in kg', () => {
    // 0.15 lb × (1 + 1/30) is exactly 0.155 lb.
    expect(showEstimated1RM(set(0.15, 'lb', 1), 'lb')).toBe(0.16);
  });

  it('keeps the largest values exact', () => {
    expect(showVolume(set(5000, 'kg', 10_000), 'kg')).toBe(50_000_000);
    expect(showEstimated1RM(set(5000, 'kg', 10_000), 'kg')).toBe(1_671_666.67);
  });
});

describe('checking a weight', () => {
  it.each([0, 0.001, 102.058, 5000, 11_023.113])('accepts %d', (value) => {
    expect(isWeight(value)).toBe(true);
  });

  it.each([-1, -0.001, 1e-7, 0.0001, 102.0583, Infinity, NaN, '100', null, undefined, {}, [100]])(
    'refuses %s',
    (value) => {
      expect(isWeight(value)).toBe(false);
    },
  );

  it('compares the limit of 5,000 kg after conversion', () => {
    expect(isTooHeavy(toKg(5000, 'kg'))).toBe(false);
    expect(isTooHeavy(toKg(5000.001, 'kg'))).toBe(true);
    expect(isTooHeavy(toKg(11_023.113, 'lb'))).toBe(false);
    expect(isTooHeavy(toKg(11_023.114, 'lb'))).toBe(true);
  });
});

describe('the list of units', () => {
  it('holds kg and lb', () => {
    expect(isUnit('kg')).toBe(true);
    expect(isUnit('lb')).toBe(true);
    // Not the whole text, so that a new unit does not turn this test red.
    expect(unitNames()).toMatch(/^kg\b.*\blb\b/);
    expect(unitNames()).toMatch(/ or \w+$/);
  });

  it.each(['KG', 'ton', '', ' kg', 'constructor', '__proto__', null, 1])('refuses %s', (value) => {
    expect(isUnit(value)).toBe(false);
  });
});
