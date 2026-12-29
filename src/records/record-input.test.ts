import type { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { unitNames } from '../units/units.js';
import { readComparisonRequest, readRecordsRequest } from './record-input.js';

const VALID = { userId: 'client-7', exerciseName: ' Bench  PRESS' };

function errorsOf(
  query: Record<string, string | string[]>,
  read: (query: Record<string, string | string[]>) => unknown = readRecordsRequest,
): Record<string, string> {
  try {
    read(query);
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
    const query = {
      exerciseName: ' ',
      from: '1',
      to: ['2026-02-30', 'x'],
      unit: 'ton',
      limit: '1',
    };
    expect(errorsOf(query)).toEqual({
      limit: 'This parameter is not known.',
      to: '`to` must be a day that exists in the calendar.',
      userId: '`userId` must be text with 1 to 100 characters.',
      exerciseName: '`exerciseName` must not have only spaces.',
      from: '`from` must be a day written as YYYY-MM-DD, for example "2026-01-15".',
      unit: `\`unit\` must be ${unitNames()}.`,
    });
  });
});

describe('reading a request to compare two periods', () => {
  const february = { from: '2026-02-01', to: '2026-02-28' };
  const january = { compareFrom: '2026-01-01', compareTo: '2026-01-31' };
  const comparisonErrors = (query: Record<string, string | string[]>) =>
    errorsOf(query, readComparisonRequest);

  it('gives both periods', () => {
    expect(readComparisonRequest({ ...VALID, ...february, ...january })).toEqual({
      ...VALID,
      exercise: 'bench press',
      unit: 'kg',
      period: february,
      compareWith: { from: '2026-01-01', to: '2026-01-31' },
    });
  });

  it('needs all four days', () => {
    const required = '`from`, `to`, `compareFrom` and `compareTo` are all required.';
    expect(comparisonErrors(VALID)).toEqual({
      from: required,
      to: required,
      compareFrom: required,
      compareTo: required,
    });
    expect(comparisonErrors({ ...VALID, ...february, compareFrom: '2026-01-01' })).toEqual({
      compareTo: required,
    });
  });

  it('refuses each period that ends before it starts', () => {
    expect(
      comparisonErrors({
        ...VALID,
        from: '2026-02-02',
        to: '2026-02-01',
        compareFrom: '2026-01-02',
        compareTo: '2026-01-01',
      }),
    ).toEqual({
      to: '`to` must not be before `from`.',
      compareTo: '`compareTo` must not be before `compareFrom`.',
    });
  });

  it('gives every error at once', () => {
    const query = {
      userId: '',
      from: '1',
      to: '2026-02-28',
      compareFrom: ['2026-01-01', '2026-01-01'],
      compareTo: '2026-02-30',
      unit: 'ton',
      limit: '1',
    };
    expect(comparisonErrors(query)).toEqual({
      compareFrom: '`compareFrom` must be sent only once.',
      limit: 'This parameter is not known.',
      userId: '`userId` must be text with 1 to 100 characters.',
      exerciseName: '`exerciseName` must be text with 1 to 100 characters.',
      from: '`from` must be a day written as YYYY-MM-DD, for example "2026-01-15".',
      compareTo: '`compareTo` must be a day that exists in the calendar.',
      unit: `\`unit\` must be ${unitNames()}.`,
    });
  });
});
