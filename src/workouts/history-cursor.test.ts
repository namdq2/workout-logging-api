import { describe, expect, it } from 'vitest';
import { readCursor, writeCursor } from './history-cursor.js';
import type { HistoryFilters, Position } from './history.js';

const NO_FILTER = { exercise: null, from: null, to: null, muscleGroup: null };
const FILTERS: HistoryFilters = { ...NO_FILTER, userId: 'client-7', exercise: 'bench' };
const POSITION: Position = { trainingDay: '2026-01-15', id: 1042 };
const CURSOR = writeCursor(POSITION, FILTERS);

const encode = (text: string) => Buffer.from(text).toString('base64url');
const decode = (cursor: string) => Buffer.from(cursor, 'base64url').toString();

describe('a cursor', () => {
  it.each([
    POSITION,
    { trainingDay: '1900-01-01', id: 1 },
    { trainingDay: '9999-12-31', id: 2 ** 53 - 1 },
  ])('keeps its values: %o', (position) => {
    expect(readCursor(writeCursor(position, FILTERS), FILTERS)).toEqual(position);
  });

  it('can be put in a URL as it is, and does not show the client', () => {
    expect(CURSOR).toMatch(/^[\w-]+$/);
    expect(decode(CURSOR)).not.toContain('client');
  });

  it('is refused after a change of any character', () => {
    for (let index = 0; index < CURSOR.length; index += 1) {
      const other = CURSOR[index] === 'A' ? 'B' : 'A';
      const damaged = CURSOR.slice(0, index) + other + CURSOR.slice(index + 1);
      expect(readCursor(damaged, FILTERS), damaged).toBeNull();
    }
  });

  it('is refused if it is cut anywhere, or empty', () => {
    for (let length = 0; length < CURSOR.length; length += 1) {
      expect(readCursor(CURSOR.slice(0, length), FILTERS)).toBeNull();
    }
  });

  it.each([
    ['text that is no cursor', 'next'],
    ['characters that base64 ignores', `${CURSOR}=`],
    ['a space', ` ${CURSOR}`],
    ['the text without its encoding', decode(CURSOR)],
    ['one more member', encode(`${decode(CURSOR)}.1`)],
    ['bytes that are not UTF-8', Buffer.from([0xff, 0xfe]).toString('base64url')],
  ])('is refused with %s', (_, cursor) => {
    expect(readCursor(cursor, FILTERS)).toBeNull();
  });

  // The mark is right, so only the check of the position itself can refuse these.
  it.each([
    { trainingDay: '2026-02-30', id: 1 },
    { trainingDay: 'infinity', id: 1 },
    { trainingDay: '', id: 1 },
    { trainingDay: '2026-01-15', id: 1.5 },
    { trainingDay: '2026-01-15', id: NaN },
    { trainingDay: '2026-01-15', id: Infinity },
    { trainingDay: '2026-01-15', id: 2 ** 63 },
  ])('is refused with a position that cannot exist: %o', (position) => {
    expect(readCursor(writeCursor(position, FILTERS), FILTERS)).toBeNull();
  });

  it.each<[string, Partial<HistoryFilters>]>([
    ['another client', { userId: 'client-8' }],
    ['another name', { exercise: 'benc' }],
    ['no name', { exercise: null }],
    ['a first day', { from: '2026-01-01' }],
    ['a last day', { to: '2026-01-31' }],
    ['a muscle group', { muscleGroup: 'chest' }],
  ])('is refused with %s', (_, change) => {
    expect(readCursor(CURSOR, { ...FILTERS, ...change })).toBeNull();
  });

  it('does not mix up two filters', () => {
    const day = '2026-01-15';
    const pairs: [Partial<HistoryFilters>, Partial<HistoryFilters>][] = [
      [{ from: day }, { to: day }],
      [{ exercise: 'back' }, { muscleGroup: 'back' }],
      [{ exercise: 'null' }, { exercise: null }],
      [
        { userId: 'a', exercise: 'b.c' },
        { userId: 'a.b', exercise: 'c' },
      ],
      [
        { userId: 'a', exercise: 'b","c' },
        { userId: 'a","b', exercise: 'c' },
      ],
    ];
    for (const [one, other] of pairs) {
      const cursor = writeCursor(POSITION, { ...FILTERS, ...NO_FILTER, ...one });
      expect(readCursor(cursor, { ...FILTERS, ...NO_FILTER, ...other })).toBeNull();
    }
  });
});
