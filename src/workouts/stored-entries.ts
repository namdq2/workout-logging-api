import { sets } from '../database/schema.js';
import type { Unit } from '../units/units.js';
import type { StoredEntry } from './workout.js';

/** The columns of a set that a query needs for `toStoredEntries`. */
export const setColumns = {
  reps: sets.reps,
  weight: sets.weight,
  unit: sets.unit,
  weightKg: sets.weightKg,
};

type Row = Omit<StoredEntry, 'sets'> & {
  [Column in keyof typeof setColumns]: (typeof sets.$inferSelect)[Column];
};

/** Turns one row for each set into one entry with its sets. Keeps the order of the rows. */
export function toStoredEntries(rows: Row[]): StoredEntry[] {
  const stored = new Map<number, StoredEntry>();
  for (const { reps, weight, unit, weightKg, ...entry } of rows) {
    if (!stored.has(entry.id)) stored.set(entry.id, { ...entry, sets: [] });
    stored.get(entry.id)!.sets.push({ reps, weight: Number(weight), unit: unit as Unit, weightKg });
  }
  return [...stored.values()];
}
