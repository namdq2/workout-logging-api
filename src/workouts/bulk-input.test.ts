import type { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { readBulkWorkout } from './workout-input.js';

const NOW = new Date('2026-01-15T09:00:00Z');
const LIMITS = { maxExercises: 3, maxSets: 2 };
const SET = { reps: 5, weight: 120, unit: 'kg' };
const SQUAT = { exerciseName: 'Squat', sets: [SET] };
const BODY = { userId: 'client-7', date: '2026-01-15', entries: [SQUAT] };

function read(body: Record<string, unknown>, query = {}) {
  return readBulkWorkout({ body, query, idempotencyKeys: ['key'] }, LIMITS, NOW);
}

function errorsOf(
  body: Record<string, unknown>,
  query = {},
): { detail: string; fields: string[]; messages: string[] } {
  try {
    read(body, query);
  } catch (error) {
    const { detail, errors } = (error as BadRequestException).getResponse() as {
      detail: string;
      errors: { field: string; message: string }[];
    };
    return {
      detail,
      fields: errors.map(({ field }) => field),
      messages: errors.map(({ message }) => message),
    };
  }
  throw new Error('The workout was accepted.');
}

describe('reading a workout of several exercises', () => {
  it('keeps the exercises in the order sent, also one that appears twice', () => {
    const facePull = { exerciseName: ' Face  Pull', sets: [SET, SET] };
    const squat = { ...SQUAT, exercise: 'squat', sets: [{ ...SET, weightKg: '120' }] };
    expect(read({ ...BODY, entries: [SQUAT, facePull, SQUAT] })).toEqual({
      userId: 'client-7',
      trainingDay: '2026-01-15',
      idempotencyKey: 'key',
      entries: [
        squat,
        { ...facePull, exercise: 'face pull', sets: [...squat.sets, ...squat.sets] },
        squat,
      ],
    });
  });

  it('gives each error the place of its exercise', () => {
    const entries = [
      { ...SQUAT, exerciseName: ' ' },
      { exerciseName: 'Squat', sets: [SET, { ...SET, unit: 'stone', rpe: 8 }] },
      { sets: [] },
    ];
    expect(errorsOf({ ...BODY, entries }).fields).toEqual([
      'entries[0].exerciseName',
      'entries[1].sets[1].rpe',
      'entries[1].sets[1].unit',
      'entries[2].exerciseName',
      'entries[2].sets',
    ]);
  });

  it('refuses a list that is missing, empty or too long, without checking its items', () => {
    for (const entries of [undefined, null, SQUAT, [], Array(4).fill({})]) {
      expect(errorsOf({ ...BODY, entries })).toEqual({
        detail: '1 error was found.',
        fields: ['entries'],
        messages: ['`entries` must be a list of 1 to 3 exercises.'],
      });
    }
  });

  it('refuses an exercise that is not an object', () => {
    for (const entry of [null, 'Squat', [SQUAT]]) {
      expect(errorsOf({ ...BODY, entries: [SQUAT, entry] })).toMatchObject({
        fields: ['entries[1]'],
        messages: ['An exercise must be an object with `exerciseName` and `sets`.'],
      });
    }
  });

  it('refuses fields and parameters that do not belong there', () => {
    const entries = [{ ...SQUAT, date: '2026-01-15', userId: 'client-7' }];
    const body = { ...BODY, exerciseName: 'Squat', sets: [SET], entries };
    expect(errorsOf(body, { unit: 'kg' }).fields).toEqual([
      'unit',
      'exerciseName',
      'sets',
      'entries[0].date',
      'entries[0].userId',
    ]);
  });
});
