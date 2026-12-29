import { normaliseName } from '../exercises/exercise-name.js';
import { checkKnownFields, isObject, readText } from '../requests/fields.js';
import { InputErrors } from '../requests/input-errors.js';
import { readQuery } from '../requests/query.js';
import { checkTrainingDay } from '../training-day/training-day.js';
import {
  isTooHeavy,
  isUnit,
  isWeight,
  MAX_WEIGHT_DECIMALS,
  MAX_WEIGHT_KG,
  toKg,
  unitNames,
  type WeighedSet,
} from '../units/units.js';
import type { NewEntry, Workout } from './workout.js';

const MAX_REPS = 10_000;

/** The parts of a request that logs a workout, unchecked. */
export interface LogRequest {
  body: Record<string, unknown>;
  query: Record<string, string | string[]>;
  /** The value of each `Idempotency-Key` header. */
  idempotencyKeys: string[];
}

/** Checks a request to `POST /workout-entries`. */
export function readSingleWorkout(request: LogRequest, maxSets: number, now: Date): Workout {
  return readWorkout(request, now, ['exerciseName', 'sets'], (errors) => [
    readEntry(errors, request.body, maxSets),
  ]);
}

/** Checks a request to `POST /workout-entries/bulk`. */
export function readBulkWorkout(
  request: LogRequest,
  limits: { maxExercises: number; maxSets: number },
  now: Date,
): Workout {
  return readWorkout(request, now, ['entries'], (errors) =>
    readEntries(errors, request.body.entries, limits),
  );
}

/**
 * Checks a whole request. Only the fields with the entries differ between the endpoints. The
 * functions below return a value that must not be used after an error, and `throwIfAny` makes sure
 * of that.
 */
function readWorkout(
  { body, query, idempotencyKeys }: LogRequest,
  now: Date,
  entryFields: string[],
  readNewEntries: (errors: InputErrors) => NewEntry[],
): Workout {
  const errors = new InputErrors();
  readQuery(errors, query, []);
  checkKnownFields(errors, body, ['userId', 'date', ...entryFields]);
  const workout = {
    ...readHead(errors, body, idempotencyKeys, now),
    entries: readNewEntries(errors),
  };
  errors.throwIfAny();
  return workout;
}

/** Reads what all entries of a request share. */
function readHead(
  errors: InputErrors,
  body: Record<string, unknown>,
  idempotencyKeys: string[],
  now: Date,
): Omit<Workout, 'entries'> {
  const idempotencyKey = readKey(errors, idempotencyKeys);
  const userId = readText(errors, 'userId', body.userId);
  const problem = checkTrainingDay(body.date, now);
  if (problem !== null) errors.add('date', problem);
  return { userId, trainingDay: body.date as string, idempotencyKey };
}

function readKey(errors: InputErrors, keys: string[]): string | null {
  if (keys.length === 0) return null;
  if (keys.length > 1) {
    errors.add('Idempotency-Key', '`Idempotency-Key` must be sent only once.');
    return null;
  }
  return readText(errors, 'Idempotency-Key', keys[0]);
}

function readEntries(
  errors: InputErrors,
  value: unknown,
  { maxExercises, maxSets }: { maxExercises: number; maxSets: number },
): NewEntry[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxExercises) {
    errors.add('entries', `\`entries\` must be a list of 1 to ${maxExercises} exercises.`);
    return [];
  }
  return value.map((entry: unknown, index) => {
    const place = `entries[${index}]`;
    if (!isObject(entry)) {
      errors.add(place, 'An exercise must be an object with `exerciseName` and `sets`.');
      return { exerciseName: '', exercise: '', sets: [] };
    }
    checkKnownFields(errors, entry, ['exerciseName', 'sets'], `${place}.`);
    return readEntry(errors, entry, maxSets, `${place}.`);
  });
}

function readEntry(
  errors: InputErrors,
  value: Record<string, unknown>,
  maxSets: number,
  place = '',
): NewEntry {
  return {
    ...readExerciseName(errors, value.exerciseName, place),
    sets: readSets(errors, value.sets, maxSets, place),
  };
}

/** Reads a name, or a part of one, and normalises it. */
export function readExerciseName(
  errors: InputErrors,
  value: unknown,
  place = '',
): Pick<NewEntry, 'exerciseName' | 'exercise'> {
  const exerciseName = readText(errors, 'exerciseName', value, place);
  const exercise = normaliseName(exerciseName);
  if (exerciseName !== '' && exercise === '') {
    errors.add(`${place}exerciseName`, '`exerciseName` must not have only spaces.');
  }
  return { exerciseName, exercise };
}

function readSets(
  errors: InputErrors,
  value: unknown,
  maxSets: number,
  place: string,
): WeighedSet[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxSets) {
    errors.add(`${place}sets`, `\`sets\` must be a list of 1 to ${maxSets} sets.`);
    return [];
  }
  return value.map((set: unknown, index) => readSet(errors, set, `${place}sets[${index}]`));
}

function readSet(errors: InputErrors, value: unknown, place: string): WeighedSet {
  const invalid: WeighedSet = { reps: 0, weight: 0, unit: 'kg', weightKg: '0' };
  if (!isObject(value)) {
    errors.add(place, 'A set must be an object with `reps`, `weight` and `unit`.');
    return invalid;
  }
  checkKnownFields(errors, value, ['reps', 'weight', 'unit'], `${place}.`);
  const { unit, reps, weight } = value;

  if (!isUnit(unit)) errors.add(`${place}.unit`, `\`unit\` must be ${unitNames()}.`);
  if (!isReps(reps)) {
    errors.add(
      `${place}.reps`,
      `\`reps\` must be a whole number from 0 to ${MAX_REPS.toLocaleString('en')}.`,
    );
  }
  if (!isWeight(weight)) {
    errors.add(
      `${place}.weight`,
      `\`weight\` must be a number that is not negative, with at most ${MAX_WEIGHT_DECIMALS} decimals.`,
    );
  }
  if (!isUnit(unit) || !isReps(reps) || !isWeight(weight)) return invalid;

  const weightKg = toKg(weight, unit);
  if (isTooHeavy(weightKg)) {
    errors.add(
      `${place}.weight`,
      `\`weight\` must be at most ${MAX_WEIGHT_KG.toLocaleString('en')} kg.`,
    );
  }
  return { reps, weight, unit, weightKg };
}

function isReps(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_REPS;
}
