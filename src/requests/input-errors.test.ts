import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { InputErrors } from './input-errors.js';

function answerOf(errors: InputErrors): unknown {
  try {
    errors.throwIfAny();
  } catch (error) {
    return (error as BadRequestException).getResponse();
  }
  return null;
}

describe('a list of input errors', () => {
  it('lets a request without errors pass', () => {
    expect(answerOf(new InputErrors())).toBeNull();
  });

  it('gives every error with its place', () => {
    const errors = new InputErrors();
    errors.add('date', 'one');
    expect(answerOf(errors)).toEqual({
      detail: '1 error was found.',
      errors: [{ field: 'date', message: 'one' }],
    });
    errors.add('sets[0].reps', 'two');
    expect(answerOf(errors)).toMatchObject({
      detail: '2 errors were found.',
      errors: [{ field: 'date' }, { field: 'sets[0].reps', message: 'two' }],
    });
  });

  it('holds at most 100 errors, and says that there are more', () => {
    const errors = new InputErrors();
    for (let i = 0; i < 100; i += 1) errors.add(`f${i}`, 'wrong');
    expect(answerOf(errors)).toMatchObject({ detail: '100 errors were found.' });
    errors.add('f100', 'wrong');
    const answer = answerOf(errors) as { detail: string; errors: unknown[] };
    expect(answer.detail).toBe('More than 100 errors were found. The first 100 are listed.');
    expect(answer.errors).toHaveLength(100);
    expect(answer.errors.at(-1)).toEqual({ field: 'f99', message: 'wrong' });
  });
});
