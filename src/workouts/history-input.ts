import { readText } from '../requests/fields.js';
import { InputErrors } from '../requests/input-errors.js';
import { readQuery } from '../requests/query.js';
import { checkDay } from '../training-day/training-day.js';
import { isUnit, unitNames, type Unit } from '../units/units.js';
import { readCursor } from './history-cursor.js';
import type { HistoryFilters, Position } from './history.js';
import { readExerciseName } from './workout-input.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export interface HistoryRequest {
  filters: HistoryFilters;
  unit: Unit;
  limit: number;
  /** The last entry already read. Null means the first page. */
  after: Position | null;
}

/**
 * Checks the query of `GET /workout-entries`. The functions below return a value that must not be
 * used after an error, and `throwIfAny` makes sure of that.
 */
export function readHistoryRequest(
  query: Record<string, string | string[]>,
  muscleGroups: string[],
): HistoryRequest {
  const errors = new InputErrors();
  const { userId, exerciseName, from, to, muscleGroup, unit, limit, cursor } = readQuery(
    errors,
    query,
    ['userId', 'exerciseName', 'from', 'to', 'muscleGroup', 'unit', 'limit', 'cursor'],
  );
  const filters = {
    userId: readText(errors, 'userId', userId),
    exercise: exerciseName === undefined ? null : readExerciseName(errors, exerciseName).exercise,
    ...readDays(errors, from, to),
    muscleGroup: readMuscleGroup(errors, muscleGroup, muscleGroups),
  };
  const request = {
    filters,
    unit: readUnit(errors, unit),
    limit: readLimit(errors, limit),
    after: readAfter(errors, cursor, filters),
  };
  errors.throwIfAny();
  return request;
}

function readDays(
  errors: InputErrors,
  from: string | undefined,
  to: string | undefined,
): Pick<HistoryFilters, 'from' | 'to'> {
  const read = (name: string, value: string | undefined): string | null => {
    if (value === undefined) return null;
    const problem = checkDay(name, value);
    if (problem === null) return value;
    errors.add(name, problem);
    return null;
  };
  const days = { from: read('from', from), to: read('to', to) };
  if (days.from !== null && days.to !== null && days.to < days.from) {
    errors.add('to', '`to` must not be before `from`.');
  }
  return days;
}

function readMuscleGroup(
  errors: InputErrors,
  value: string | undefined,
  known: string[],
): string | null {
  if (value === undefined) return null;
  if (!known.includes(value)) {
    const names = new Intl.ListFormat('en', { type: 'disjunction' }).format(known);
    errors.add('muscleGroup', `\`muscleGroup\` must be ${names}.`);
  }
  return value;
}

function readUnit(errors: InputErrors, value: string | undefined): Unit {
  if (value === undefined) return 'kg';
  if (isUnit(value)) return value;
  errors.add('unit', `\`unit\` must be ${unitNames()}.`);
  return 'kg';
}

function readLimit(errors: InputErrors, value: string | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  const limit = Number(value);
  if (!/^\d+$/.test(value) || limit < 1 || limit > MAX_LIMIT) {
    errors.add('limit', `\`limit\` must be a whole number from 1 to ${MAX_LIMIT}.`);
  }
  return limit;
}

function readAfter(
  errors: InputErrors,
  cursor: string | undefined,
  filters: HistoryFilters,
): Position | null {
  if (cursor === undefined) return null;
  const position = readCursor(cursor, filters);
  if (position === null) {
    errors.add(
      'cursor',
      '`cursor` is damaged, or belongs to another client or other filters. Start again without it.',
    );
  }
  return position;
}
