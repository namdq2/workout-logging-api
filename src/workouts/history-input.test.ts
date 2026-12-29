import type { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { unitNames } from '../units/units.js';
import { writeCursor } from './history-cursor.js';
import { readHistoryRequest } from './history-input.js';

const GROUPS = ['back', 'chest', 'legs'];
const NO_FILTER = {
  userId: 'client-7',
  exercise: null,
  from: null,
  to: null,
  muscleGroup: null,
};

const read = (query: Record<string, string | string[]>) =>
  readHistoryRequest({ userId: 'client-7', ...query }, GROUPS);

function errorsOf(query: Record<string, string | string[]>): string[][] {
  try {
    readHistoryRequest(query, GROUPS);
  } catch (error) {
    const { errors } = (error as BadRequestException).getResponse() as {
      errors: { field: string; message: string }[];
    };
    return errors.map(({ field, message }) => [field, message]);
  }
  return [];
}

describe('reading a request for the history', () => {
  it('has no filter, 20 entries and kg by default', () => {
    expect(read({})).toEqual({ filters: NO_FILTER, unit: 'kg', limit: 20, after: null });
  });

  it('reads every parameter, and normalises the name', () => {
    const others = { from: '2026-01-01', to: '2026-01-01', muscleGroup: 'chest' };
    const filters = { userId: 'client-7', exercise: 'bench p', ...others };
    const after = { trainingDay: '2026-01-01', id: 5 };
    const cursor = writeCursor(after, filters);
    const sent = { ...others, exerciseName: ' BENCH\t P', unit: 'lb', limit: '100', cursor };
    expect(read(sent)).toEqual({ filters, unit: 'lb', limit: 100, after });
  });

  it('allows one day alone, also in the future', () => {
    expect(read({ from: '2999-01-01' }).filters).toEqual({ ...NO_FILTER, from: '2999-01-01' });
    expect(read({ to: '2999-01-01' }).filters).toEqual({ ...NO_FILTER, to: '2999-01-01' });
  });

  it.each(['0', '101', '1.5', '-1', 'ten', '', ' 5', '1e1', '0x10'])(
    'refuses the limit "%s"',
    (limit) => {
      expect(errorsOf({ userId: 'a', limit })).toEqual([
        ['limit', '`limit` must be a whole number from 1 to 100.'],
      ]);
    },
  );

  it('gives every error at once', () => {
    const query = {
      exerciseName: ' ',
      from: '2026-02-30',
      to: ['1', '2'],
      muscleGroup: 'arms',
      unit: 'ton',
      limit: '0',
      cursor: 'x',
      page: '2',
    };
    expect(errorsOf(query)).toEqual([
      ['to', '`to` must be sent only once.'],
      ['page', 'This parameter is not known.'],
      ['userId', '`userId` must be text with 1 to 100 characters.'],
      ['exerciseName', '`exerciseName` must not have only spaces.'],
      ['from', '`from` must be a day that exists in the calendar.'],
      ['to', '`to` must be a day written as YYYY-MM-DD, for example "2026-01-15".'],
      ['muscleGroup', '`muscleGroup` must be back, chest, or legs.'],
      ['unit', `\`unit\` must be ${unitNames()}.`],
      ['limit', '`limit` must be a whole number from 1 to 100.'],
      [
        'cursor',
        '`cursor` is damaged, or belongs to another client or other filters. ' +
          'Start again without it.',
      ],
    ]);
  });

  it('refuses a period that ends before it starts', () => {
    expect(errorsOf({ userId: 'a', from: '2026-01-02', to: '2026-01-01' })).toEqual([
      ['to', '`to` must not be before `from`.'],
    ]);
  });

  it('refuses empty filters', () => {
    const query = { userId: 'a', exerciseName: '', from: '', to: '', muscleGroup: '', cursor: '' };
    expect(errorsOf(query).map(([field]) => field)).toEqual([
      'exerciseName',
      'from',
      'to',
      'muscleGroup',
      'cursor',
    ]);
  });
});
