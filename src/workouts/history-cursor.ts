import { createHash } from 'node:crypto';
import { checkDay } from '../training-day/training-day.js';
import type { HistoryFilters, Position } from './history.js';

/**
 * Encodes the last entry of a page, with a mark that ties it to the client and the filters. The
 * mark is a hash, so that the cursor does not show the client. It covers the position too, so that
 * a damaged cursor is noticed.
 */
export function writeCursor({ trainingDay, id }: Position, filters: HistoryFilters): string {
  const { userId, exercise, from, to, muscleGroup } = filters;
  // As JSON, no value can run into the next one.
  const marked = JSON.stringify([trainingDay, id, userId, exercise, from, to, muscleGroup]);
  const mark = createHash('sha256').update(marked).digest('base64url');
  return Buffer.from(`${trainingDay}.${id}.${mark}`).toString('base64url');
}

/** Returns null if the cursor is damaged, or belongs to another client or other filters. */
export function readCursor(cursor: string, filters: HistoryFilters): Position | null {
  const [trainingDay = '', id] = Buffer.from(cursor, 'base64url').toString().split('.');
  const position = { trainingDay, id: Number(id) };
  // Anyone can calculate the mark, so the values are checked before the database gets them.
  const canExist = checkDay('cursor', trainingDay) === null && Number.isSafeInteger(position.id);
  // Only the cursor that this API wrote for this position and these filters is the same text.
  return canExist && writeCursor(position, filters) === cursor ? position : null;
}
