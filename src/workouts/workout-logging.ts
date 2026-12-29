import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { Settings } from '../config/settings.js';
import { ExerciseCatalogue } from '../exercises/exercise-catalogue.js';
import { toAnswer, type EntryAnswer } from './entry-answer.js';
import type { StoredEntry, Workout } from './workout.js';
import { readSingleWorkout } from './workout-input.js';
import { WorkoutStore } from './workout-store.js';

const SEND_AGAIN = 'Not confirmed. Send again with the same key.';
const CHECK_HISTORY = 'Not confirmed. Check the history before sending again.';
const KEY_ALREADY_USED =
  'This key was already used for a workout with other content. Nothing was changed. ' +
  'A new key adds another workout, and does not correct the first one.';

export interface LogResult {
  isNew: boolean;
  answer: { userId: string; unit: 'kg'; entries: EntryAnswer[] };
}

/** Checks a workout and saves it whole, or not at all. */
@Injectable()
export class WorkoutLogging {
  constructor(
    private readonly settings: Settings,
    private readonly catalogue: ExerciseCatalogue,
    private readonly store: WorkoutStore,
  ) {}

  logOne(body: Record<string, unknown>, idempotencyKey: string | undefined): Promise<LogResult> {
    return this.save(readSingleWorkout(body, idempotencyKey, this.settings.maxSets, new Date()));
  }

  private async save(workout: Workout): Promise<LogResult> {
    const { isNew, entries } = await this.store.save(
      workout,
      workout.idempotencyKey === null ? CHECK_HISTORY : SEND_AGAIN,
    );
    if (!isNew && !hasSameContent(workout, entries)) {
      throw new UnprocessableEntityException({
        detail: KEY_ALREADY_USED,
        entryIds: entries.map(({ id }) => id),
      });
    }
    return {
      isNew,
      answer: {
        userId: workout.userId,
        unit: 'kg',
        entries: entries.map((entry) => toAnswer(entry, 'kg', this.catalogue)),
      },
    };
  }
}

// Compares what counts: the normalised name and the exact kg, not how they were written.
function hasSameContent(workout: Workout, stored: StoredEntry[]): boolean {
  return (
    workout.entries.length === stored.length &&
    workout.entries.every((entry, index) => {
      const other = stored[index]!;
      return (
        workout.trainingDay === other.trainingDay &&
        entry.exercise === other.exercise &&
        entry.sets.length === other.sets.length &&
        entry.sets.every(
          (set, i) => set.reps === other.sets[i]!.reps && set.weightKg === other.sets[i]!.weightKg,
        )
      );
    })
  );
}
