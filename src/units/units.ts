import { Decimal } from 'decimal.js';

// The only list of units, with the exact value of each one in kg. To add a unit, add a line.
const KG_PER_UNIT = {
  kg: '1',
  lb: '0.45359237',
};

export type Unit = keyof typeof KG_PER_UNIT;

export const MAX_WEIGHT_KG = 5000;
export const MAX_WEIGHT_DECIMALS = 3;

/** A set as stored: decimals are text, so that no other file calculates with them by accident. */
export interface WeighedSet {
  reps: number;
  weight: number;
  unit: Unit;
  weightKg: string;
}

// Products need up to 23 digits, and the default precision of decimal.js is 20.
const Exact = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP });

export function isUnit(value: unknown): value is Unit {
  return typeof value === 'string' && Object.hasOwn(KG_PER_UNIT, value);
}

export function unitNames(): string {
  return new Intl.ListFormat('en', { type: 'disjunction' }).format(Object.keys(KG_PER_UNIT));
}

export function isWeight(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    new Exact(value).decimalPlaces() <= MAX_WEIGHT_DECIMALS
  );
}

export function toKg(weight: number, unit: Unit): string {
  return new Exact(weight).times(KG_PER_UNIT[unit]).toFixed();
}

export function isTooHeavy(weightKg: string): boolean {
  return new Exact(weightKg).greaterThan(MAX_WEIGHT_KG);
}

export function showWeight(set: WeighedSet, unit: Unit): number {
  return set.unit === unit ? set.weight : inUnit(new Exact(set.weightKg), unit);
}

export function showVolume(set: WeighedSet, unit: Unit): number {
  return inUnit(new Exact(set.weightKg).times(set.reps), unit);
}

export function showEstimated1RM(set: WeighedSet, unit: Unit): number {
  return inUnit(new Exact(set.weightKg).times(30 + set.reps), unit, 30);
}

// Divides once: a second division could turn an exact half into slightly less, and round it down.
function inUnit(valueInKg: Decimal, unit: Unit, divisor = 1): number {
  return valueInKg.div(new Exact(KG_PER_UNIT[unit]).times(divisor)).toDecimalPlaces(2).toNumber();
}
