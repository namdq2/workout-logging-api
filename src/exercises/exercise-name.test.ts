import { describe, expect, it } from 'vitest';
import { normaliseName } from './exercise-name.js';

describe('normalising an exercise name', () => {
  it.each([
    ['Bench Press', 'bench press'],
    ['  BENCH \t\n PRESS ', 'bench press'],
    ['\u00a0bench\u3000press\u2003', 'bench press'],
    ['bench\u0085press\u2028', 'bench press'],
    ['De\u0301veloppe\u0301', 'd\u00e9velopp\u00e9'],
    ['\u0110\u1ea8Y NG\u1ef0C', '\u0111\u1ea9y ng\u1ef1c'],
    // A capital sigma has two small forms, and the second one is only used at the end of a word.
    ['ΟΔΟΣ οδος', 'οδοσ οδοσ'],
  ])('%j becomes %j', (typed, normalised) => {
    expect(normaliseName(typed)).toBe(normalised);
  });

  it('keeps two names apart if only an accent differs', () => {
    expect(normaliseName('Développé')).not.toBe(normaliseName('Developpe'));
  });

  it('joins an accent that has a single character only in lower case', () => {
    expect(normaliseName('J\u030c')).toBe(normaliseName('\u01f0'));
  });

  it('turns a name of only spaces into an empty one', () => {
    expect(normaliseName(' \t\u00a0\u0085\u3000')).toBe('');
  });
});
