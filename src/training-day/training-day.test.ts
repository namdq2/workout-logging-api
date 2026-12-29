import { describe, expect, it } from 'vitest';
import { checkDay, checkTrainingDay, isUnfinished } from './training-day.js';

const NOW = new Date('2026-01-15T09:59:59.999Z');

describe('the training day of a workout', () => {
  it.each(['2026-01-15', '1900-01-01', '2024-02-29'])('accepts %s', (day) => {
    expect(checkTrainingDay(day, NOW)).toBeNull();
  });

  it.each([
    '2026-01-15T10:00:00Z',
    '2026-01-15 ',
    '2026-1-15',
    '20260115',
    '15-01-2026',
    '٢٠٢٦-01-15',
    '',
    20260115,
    null,
    undefined,
    {},
    ['2026-01-15'],
  ])('says what to send instead of %j', (value) => {
    expect(checkTrainingDay(value, NOW)).toBe(
      '`date` must be the day the client trained, as YYYY-MM-DD, for example "2026-01-15". ' +
        'Use the date where the client was. Do not cut it from a UTC timestamp.',
    );
  });

  it.each(['2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '2026-01-00', '2026-04-31'])(
    'refuses %s, which is not in the calendar',
    (day) => {
      expect(checkTrainingDay(day, NOW)).toBe('`date` must be a day that exists in the calendar.');
    },
  );

  it.each(['1899-12-31', '0026-01-15', '0000-01-01'])('refuses %s, before 1900', (day) => {
    expect(checkTrainingDay(day, NOW)).toBe('`date` must not be before 1900-01-01.');
  });

  it('refuses a day until it has started somewhere on Earth, at UTC+14', () => {
    const future = '`date` must not be in the future.';
    expect(checkTrainingDay('2026-01-16', NOW)).toBe(future);
    expect(checkTrainingDay('2026-01-16', new Date('2026-01-15T10:00:00Z'))).toBeNull();
    expect(checkTrainingDay('2026-01-17', new Date('2026-01-15T10:00:00Z'))).toBe(future);
  });
});

describe('a day of a period', () => {
  it('may be in the future', () => {
    expect(checkDay('to', '2999-12-31')).toBeNull();
  });

  it('is checked under its own name', () => {
    expect(checkDay('from', '2026-01')).toBe(
      '`from` must be a day written as YYYY-MM-DD, for example "2026-01-15".',
    );
    expect(checkDay('to', '2026-02-30')).toBe('`to` must be a day that exists in the calendar.');
    expect(checkDay('to', '1899-12-31')).toBe('`to` must not be before 1900-01-01.');
  });
});

describe('an unfinished period', () => {
  it('ends at 12:00 UTC on the day after its last day', () => {
    expect(isUnfinished('2026-01-31', new Date('2026-02-01T11:59:59.999Z'))).toBe(true);
    expect(isUnfinished('2026-01-31', new Date('2026-02-01T12:00:00.000Z'))).toBe(false);
  });

  it('works at the ends of the calendar', () => {
    expect(isUnfinished('2024-02-28', new Date('2024-02-29T11:59:59Z'))).toBe(true);
    expect(isUnfinished('9999-12-31', NOW)).toBe(true);
  });
});
