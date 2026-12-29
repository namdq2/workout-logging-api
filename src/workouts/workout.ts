import type { WeighedSet } from '../units/units.js';

/** The sets of one exercise, as sent and checked. */
export interface NewEntry {
  exerciseName: string;
  /** The normalised name. */
  exercise: string;
  sets: WeighedSet[];
}

/** What one request sends: one or more entries of one client and one day. */
export interface Workout {
  userId: string;
  trainingDay: string;
  idempotencyKey: string | null;
  entries: NewEntry[];
}

export interface StoredEntry extends NewEntry {
  id: number;
  trainingDay: string;
}
