import type { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { unitNames } from '../units/units.js';
import { readSingleWorkout } from './workout-input.js';

const NOW = new Date('2026-01-15T09:00:00Z');
const SET = { reps: 8, weight: 225, unit: 'lb' };
const BODY = { userId: 'client-7', date: '2026-01-15', exerciseName: ' Bench  Press', sets: [SET] };

function read(body: Record<string, unknown>, ...idempotencyKeys: string[]) {
  return readSingleWorkout({ body, query: {}, idempotencyKeys }, 30, NOW);
}

function errorsOf(body: Record<string, unknown>, ...keys: string[]): Record<string, string> {
  try {
    read(body, ...keys);
  } catch (error) {
    const { errors } = (error as BadRequestException).getResponse() as {
      errors: { field: string; message: string }[];
    };
    return Object.fromEntries(errors.map(({ field, message }) => [field, message]));
  }
  return {};
}

describe('reading a workout', () => {
  it('keeps what was sent next to its normalised form', () => {
    expect(read(BODY, 'key')).toEqual({
      userId: 'client-7',
      trainingDay: '2026-01-15',
      idempotencyKey: 'key',
      entries: [
        {
          exerciseName: ' Bench  Press',
          exercise: 'bench press',
          sets: [{ ...SET, weightKg: '102.05828325' }],
        },
      ],
    });
    expect(read(BODY).idempotencyKey).toBeNull();
  });

  it.each([
    { reps: 0, weight: 0, unit: 'kg' },
    { reps: 10_000, weight: 5000, unit: 'kg' },
    { reps: 1, weight: 11_023.113, unit: 'lb' },
    { reps: 1, weight: 0.001, unit: 'kg' },
  ])('accepts a set at the limit: %j', (set) => {
    expect(errorsOf({ ...BODY, sets: [set] })).toEqual({});
  });

  it('names every missing field', () => {
    expect(Object.keys(errorsOf({}))).toEqual(['userId', 'date', 'exerciseName', 'sets']);
    expect(Object.keys(errorsOf({ ...BODY, sets: [{}] }))).toEqual([
      'sets[0].unit',
      'sets[0].reps',
      'sets[0].weight',
    ]);
  });

  it.each<[Record<string, unknown>, string]>([
    [{ reps: -1 }, '`reps` must be a whole number from 0 to 10,000.'],
    [{ reps: 10_001 }, '`reps` must be a whole number from 0 to 10,000.'],
    [{ reps: 1.5 }, '`reps` must be a whole number from 0 to 10,000.'],
    [{ weight: -1 }, '`weight` must be a number that is not negative, with at most 3 decimals.'],
    [{ weight: 1e-7 }, '`weight` must be a number that is not negative, with at most 3 decimals.'],
    [{ weight: 11_023.114 }, '`weight` must be at most 5,000 kg.'],
    [{ unit: 'ton' }, `\`unit\` must be ${unitNames()}.`],
    [{ rpe: 8 }, 'This field is not known.'],
  ])('gives the place and the rule for %j in the second set', (change, message) => {
    const field = `sets[1].${Object.keys(change)[0]}`;
    expect(errorsOf({ ...BODY, sets: [SET, { ...SET, ...change }] })).toEqual({ [field]: message });
  });

  it('refuses a list of sets that is empty or too long, without checking its items', () => {
    const message = '`sets` must be a list of 1 to 30 sets.';
    expect(errorsOf({ ...BODY, sets: [] })).toEqual({ sets: message });
    expect(errorsOf({ ...BODY, sets: Array(31).fill({}) })).toEqual({ sets: message });
    expect(errorsOf({ ...BODY, sets: Array(30).fill(SET) })).toEqual({});
  });

  it('refuses a name of only spaces, a future day and a wrong key', () => {
    expect(errorsOf({ ...BODY, exerciseName: '\u3000 ' })).toEqual({
      exerciseName: '`exerciseName` must not have only spaces.',
    });
    expect(errorsOf({ ...BODY, date: '2026-01-16' })).toEqual({
      date: '`date` must not be in the future.',
    });
    for (const key of ['', 'k'.repeat(101)]) {
      expect(errorsOf(BODY, key)).toEqual({
        'Idempotency-Key': '`Idempotency-Key` must be text with 1 to 100 characters.',
      });
    }
  });
});
