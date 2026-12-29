import { Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { Database, type Queries } from '../database/database.js';
import { entries, sets } from '../database/schema.js';
import type { Unit } from '../units/units.js';
import type { NewEntry, StoredEntry, Workout } from './workout.js';

export interface SaveResult {
  /** False if the key was already used. `entries` are then the ones stored before. */
  isNew: boolean;
  entries: StoredEntry[];
}

/** The SQL that saves a workout. */
@Injectable()
export class WorkoutStore {
  constructor(private readonly database: Database) {}

  save(workout: Workout, notConfirmed: string): Promise<SaveResult> {
    return this.database.write(notConfirmed, async (tx) => {
      const [first, ...others] = workout.entries as [NewEntry, ...NewEntry[]];
      // Alone, so that copies of a request wait here for each other and never in the middle.
      const [firstId] = await tx
        .insert(entries)
        .values(toRow(workout, first, 1))
        .onConflictDoNothing({
          target: [entries.userId, entries.idempotencyKey, entries.position],
        })
        .returning({ id: entries.id });
      if (firstId === undefined) {
        // A separate statement, because the insert above cannot see what the first copy committed
        // while it waited.
        return { isNew: false, entries: await readByKey(tx, workout) };
      }
      const otherIds =
        others.length === 0
          ? []
          : await tx
              .insert(entries)
              .values(others.map((entry, index) => toRow(workout, entry, index + 2)))
              .returning({ id: entries.id });
      const stored = [firstId, ...otherIds].map(({ id }, index) => ({
        ...workout.entries[index]!,
        id,
        trainingDay: workout.trainingDay,
      }));
      await tx.insert(sets).values(stored.flatMap((entry) => toSetRows(workout.userId, entry)));
      return { isNew: true, entries: stored };
    });
  }
}

function toRow(workout: Workout, entry: NewEntry, position: number): typeof entries.$inferInsert {
  return {
    userId: workout.userId,
    exerciseName: entry.exerciseName,
    exercise: entry.exercise,
    trainingDay: workout.trainingDay,
    idempotencyKey: workout.idempotencyKey,
    position,
  };
}

function toSetRows(userId: string, entry: StoredEntry): (typeof sets.$inferInsert)[] {
  return entry.sets.map((set, index) => ({
    entryId: entry.id,
    setNumber: index + 1,
    userId,
    exercise: entry.exercise,
    trainingDay: entry.trainingDay,
    reps: set.reps,
    weight: String(set.weight),
    unit: set.unit,
    weightKg: set.weightKg,
  }));
}

/** Reads the entries of a key in the order they were sent, each with its sets. */
async function readByKey(tx: Queries, workout: Workout): Promise<StoredEntry[]> {
  const rows = await tx
    .select({
      id: entries.id,
      exerciseName: entries.exerciseName,
      exercise: entries.exercise,
      trainingDay: entries.trainingDay,
      reps: sets.reps,
      weight: sets.weight,
      unit: sets.unit,
      weightKg: sets.weightKg,
    })
    .from(entries)
    .innerJoin(sets, eq(sets.entryId, entries.id))
    .where(
      and(
        eq(entries.userId, workout.userId),
        eq(entries.idempotencyKey, workout.idempotencyKey ?? ''),
      ),
    )
    .orderBy(asc(entries.position), asc(sets.setNumber));

  const stored = new Map<number, StoredEntry>();
  for (const { reps, weight, unit, weightKg, ...entry } of rows) {
    if (!stored.has(entry.id)) stored.set(entry.id, { ...entry, sets: [] });
    stored.get(entry.id)!.sets.push({ reps, weight: Number(weight), unit: unit as Unit, weightKg });
  }
  return [...stored.values()];
}
