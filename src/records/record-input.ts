import { normaliseName } from '../exercises/exercise-name.js';
import { readText } from '../requests/fields.js';
import { InputErrors } from '../requests/input-errors.js';
import { readQuery } from '../requests/query.js';
import { checkDay } from '../training-day/training-day.js';
import { isUnit, unitNames, type Unit } from '../units/units.js';
import type { Period } from './record-store.js';

export interface RecordsRequest {
  userId: string;
  exerciseName: string;
  /** The normalised name. */
  exercise: string;
  unit: Unit;
  /** Null means the whole history. */
  period: Period | null;
}

type Query = Record<string, string | undefined>;

/** Checks the query of `GET /personal-records`. */
export function readRecordsRequest(query: Record<string, string | string[]>): RecordsRequest {
  const errors = new InputErrors();
  const values = readQuery(errors, query, ['userId', 'exerciseName', 'from', 'to', 'unit']);
  const request = {
    ...readExercise(errors, values),
    period:
      values.from === undefined && values.to === undefined
        ? null
        : readPeriod(errors, values, 'from', 'to'),
    unit: readUnit(errors, values.unit),
  };
  errors.throwIfAny();
  return request;
}

function readExercise(
  errors: InputErrors,
  values: Query,
): Pick<RecordsRequest, 'userId' | 'exerciseName' | 'exercise'> {
  const userId = readText(errors, 'userId', values.userId);
  const exerciseName = readText(errors, 'exerciseName', values.exerciseName);
  const exercise = normaliseName(exerciseName);
  if (exerciseName !== '' && exercise === '') {
    errors.add('exerciseName', '`exerciseName` must not have only spaces.');
  }
  return { userId, exerciseName, exercise };
}

function readPeriod(errors: InputErrors, values: Query, first: string, last: string): Period {
  const check = (name: string): string => {
    const value = values[name];
    const problem =
      value === undefined
        ? `\`${first}\` and \`${last}\` must be sent together.`
        : checkDay(name, value);
    if (problem === null) return value ?? '';
    errors.add(name, problem);
    return '';
  };
  const from = check(first);
  const to = check(last);
  if (from !== '' && to !== '' && to < from) {
    errors.add(last, `\`${last}\` must not be before \`${first}\`.`);
  }
  return { from, to };
}

function readUnit(errors: InputErrors, value: string | undefined): Unit {
  if (value === undefined) return 'kg';
  if (isUnit(value)) return value;
  errors.add('unit', `\`unit\` must be ${unitNames()}.`);
  return 'kg';
}
