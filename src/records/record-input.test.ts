import type { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { readRecordsRequest } from './record-input.js';

const VALID = { userId: 'client-7', exerciseName: ' Bench  PRESS' };

function errorsOf(query: Record<string, string | string[]>): Record<string, string> {
  try {
    readRecordsRequest(query);
  } catch (error) {
    const { errors } = (error as BadRequestException).getResponse() as {
      errors: { field: string; message: string }[];
    };
    return Object.fromEntries(errors.map(({ field, message }) => [field, message]));
  }
  return {};
}

describe('reading a request for records', () => {
  it('uses kg and the whole history by default', () => {
    expect(readRecordsRequest(VALID)).toEqual({
      ...VALID,
      exercise: 'bench press',
      unit: 'kg',
      period: null,
    });
  });

  it('accepts a period of one day', () => {
    const period = { from: '2026-01-31', to: '2026-01-31' };
    expect(readRecordsRequest({ ...VALID, ...period, unit: 'lb' })).toMatchObject({
      unit: 'lb',
      period,
    });
  });

  it('needs both days, in order', () => {
    const together = '`from` and `to` must be sent together.';
    expect(errorsOf({ ...VALID, from: '2026-01-01' })).toEqual({ to: together });
    expect(errorsOf({ ...VALID, to: '2026-01-01' })).toEqual({ from: together });
    expect(errorsOf({ ...VALID, from: '2026-01-02', to: '2026-01-01' })).toEqual({
      to: '`to` must not be before `from`.',
    });
  });

  it('gives every error at once', () => {
    const query = { exerciseName: ' ', from: '1', to: ['2026-02-30', 'x'], unit: 'st', limit: '1' };
    expect(errorsOf(query)).toEqual({
      limit: 'This parameter is not known.',
      to: '`to` must be a day that exists in the calendar.',
      userId: '`userId` must be text with 1 to 100 characters.',
      exerciseName: '`exerciseName` must not have only spaces.',
      from: '`from` must be a day written as YYYY-MM-DD, for example "2026-01-15".',
      unit: '`unit` must be kg or lb.',
    });
  });
});
