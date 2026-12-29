import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ProblemFilter } from './problem.filter.js';

/** Gives an error to the filter, and returns the answer and what the log line will hold. */
function handle(error: unknown) {
  let answer: unknown;
  const response = {
    locals: {} as { failure?: { cause?: string; stack?: string[] } },
    set: () => response,
    status: () => response,
    type: () => response,
    json: (body: unknown) => {
      answer = body;
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => response }) };
  new ProblemFilter().catch(error, host as unknown as ArgumentsHost);
  return { answer, failure: response.locals.failure };
}

describe('an unexpected error that does not come from the database', () => {
  it('is logged with its type and its stack trace, but never with its message', () => {
    const { answer, failure } = handle(
      new TypeError('client-7 cannot log Secret Lift\nwith 1234.5 kg'),
    );
    expect(failure?.cause).toBe('TypeError');
    expect(failure?.stack?.[0]).toMatch(/^at .*problem\.filter\.test\.ts/);
    expect(JSON.stringify([answer, failure])).not.toMatch(/client-7|Secret Lift|1234\.5/);
    expect(answer).toMatchObject({ status: 500, detail: 'The server failed unexpectedly.' });
  });

  it('may also be something else than an error', () => {
    const { answer, failure } = handle('client-7');
    expect(answer).toMatchObject({ status: 500 });
    expect(JSON.stringify([answer, failure])).not.toContain('client-7');
  });
});
