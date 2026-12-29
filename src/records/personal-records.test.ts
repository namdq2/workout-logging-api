import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PersonalRecords } from './personal-records.js';
import type { RecordStore } from './record-store.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const emptyStore = { findBestSets: () => Promise.resolve([null, null]) } as unknown as RecordStore;

const FEBRUARY = ['2026-02-01', '2026-02-28'] as const;
const JANUARY = ['2026-01-01', '2026-01-31'] as const;

it.each([
  ['2026-02-01T11:59:59.999Z', { january: true, february: true }],
  ['2026-02-01T12:00:00.000Z', { january: false, february: true }],
  ['2026-03-01T11:59:59.999Z', { january: false, february: true }],
  ['2026-03-01T12:00:00.000Z', { january: false, february: false }],
])('decides at %s for each compared period if it is unfinished', async (now, expected) => {
  vi.setSystemTime(now);
  const compare = async (
    [from, to]: readonly string[],
    [compareFrom, compareTo]: readonly string[],
  ) => {
    const { period, compareWith } = await new PersonalRecords(emptyStore).compare({
      userId: 'client-7',
      exerciseName: 'squat',
      from: from!,
      to: to!,
      compareFrom: compareFrom!,
      compareTo: compareTo!,
    });
    return [period.unfinished, compareWith.unfinished];
  };
  expect(await compare(FEBRUARY, JANUARY)).toEqual([expected.february, expected.january]);
  expect(await compare(JANUARY, FEBRUARY)).toEqual([expected.january, expected.february]);
});
