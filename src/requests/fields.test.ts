import { describe, expect, it } from 'vitest';
import { checkKnownFields, isObject, readText } from './fields.js';
import { InputErrors } from './input-errors.js';

function errorsOf(check: (errors: InputErrors) => void): [string, string][] {
  const errors = new InputErrors();
  check(errors);
  return errors.list.map(({ field, message }) => [field, message]);
}

describe('a text field', () => {
  it.each(['a', ' ', 'x'.repeat(100), '🏋'.repeat(100), 'Kéo xà', '\ufffd'])(
    'accepts %j',
    (value) => {
      expect(errorsOf((errors) => expect(readText(errors, 'userId', value)).toBe(value))).toEqual(
        [],
      );
    },
  );

  it.each(['', 'x'.repeat(101), '🏋'.repeat(101), 7, null, undefined, {}, ['a']])(
    'refuses %j, which is not text of 1 to 100 characters',
    (value) => {
      expect(errorsOf((errors) => readText(errors, 'userId', value))).toEqual([
        ['userId', '`userId` must be text with 1 to 100 characters.'],
      ]);
    },
  );

  it.each(['a\0b', '\ud800', 'a\udc00b'])('refuses NUL and broken Unicode: %j', (value) => {
    expect(errorsOf((errors) => readText(errors, 'userId', value))).toEqual([
      ['userId', '`userId` must not have a NUL character or broken Unicode.'],
    ]);
  });
});

describe('unknown fields', () => {
  it('are errors, each with its place', () => {
    const value = JSON.parse('{ "reps": 1, "rep": 2, "__proto__": 3 }') as Record<string, unknown>;
    expect(errorsOf((errors) => checkKnownFields(errors, value, ['reps'], 'sets[1].'))).toEqual([
      ['sets[1].rep', 'This field is not known.'],
      ['sets[1].__proto__', 'This field is not known.'],
    ]);
  });
});

describe('a JSON object', () => {
  it('is not a list, null or a simple value', () => {
    expect(isObject({})).toBe(true);
    for (const value of [[], null, 'text', 1, undefined]) expect(isObject(value)).toBe(false);
  });
});
