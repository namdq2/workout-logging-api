import type { ExerciseCatalogue } from '../exercises/exercise-catalogue.js';
import { showWeight, type Unit } from '../units/units.js';
import type { StoredEntry } from './workout.js';

export interface EntryAnswer {
  id: number;
  date: string;
  exerciseName: string;
  muscleGroups: string[];
  sets: { reps: number; weight: number; original: { weight: number; unit: Unit } }[];
}

/** An entry as the API shows it, with its weights in the unit asked for. */
export function toAnswer(
  entry: StoredEntry,
  unit: Unit,
  catalogue: ExerciseCatalogue,
): EntryAnswer {
  return {
    id: entry.id,
    date: entry.trainingDay,
    exerciseName: entry.exerciseName,
    muscleGroups: catalogue.muscleGroupsOf(entry.exercise),
    sets: entry.sets.map((set) => ({
      reps: set.reps,
      weight: showWeight(set, unit),
      original: { weight: set.weight, unit: set.unit },
    })),
  };
}
