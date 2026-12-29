import { describe, expect, it } from 'vitest';
import { InputErrors } from './input-errors.js';
import { parseQuery, readQuery } from './query.js';

function read(raw: string, known: string[]) {
  const errors = new InputErrors();
  const query = readQuery(errors, parseQuery(raw), known);
  return { query, errors: errors.list };
}

describe('a query', () => {
  it('is decoded, and an unencoded + is a space', () => {
    expect(read('name=bench%20press&a=a+b&b=a%2Bb&c=', ['name', 'a', 'b', 'c'])).toEqual({
      query: { name: 'bench press', a: 'a b', b: 'a+b', c: '' },
      errors: [],
    });
  });

  it('may not have an unknown or a repeated parameter', () => {
    expect(read('user=x&unit=kg&unit=kg&toString=1', ['unit']).errors).toEqual([
      { field: 'user', message: 'This parameter is not known.' },
      { field: 'unit', message: '`unit` must be sent only once.' },
      { field: 'toString', message: 'This parameter is not known.' },
    ]);
  });

  it('finds an unknown parameter behind a thousand others', () => {
    const raw = 'unit=kg&'.repeat(1000) + 'extra=1';
    expect(read(raw, ['unit']).errors.map(({ field }) => field)).toEqual(['unit', 'extra']);
  });

  it.each(['a=%', 'a=%zz', 'a=%FF', 'a=%ED%A0%80', '%C3=1'])(
    'refuses broken encoding: %s',
    (raw) => {
      expect(() => parseQuery(raw)).toThrow(
        expect.objectContaining({
          response: { detail: 'The query is not percent-encoded correctly.' },
        }),
      );
    },
  );
});
