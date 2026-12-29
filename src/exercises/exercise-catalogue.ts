import { Inject, Injectable } from '@nestjs/common';
import { Settings } from '../config/settings.js';
import { normaliseName } from './exercise-name.js';

/** Finds the muscle groups of an exercise, and the exercises of a group, by normalised names. */
@Injectable()
export class ExerciseCatalogue {
  /** All muscle groups in the file, in alphabetical order. */
  readonly muscleGroups: string[];
  private readonly groupsByExercise = new Map<string, string[]>();

  constructor(@Inject(Settings) settings: Pick<Settings, 'muscleGroups'>) {
    for (const [name, groups] of Object.entries(settings.muscleGroups)) {
      const exercise = normaliseName(name);
      if (exercise === '') throw new Error('The muscle group file has an exercise without a name.');
      if (this.groupsByExercise.has(exercise)) {
        throw new Error(`The muscle group file has the exercise "${exercise}" twice.`);
      }
      this.groupsByExercise.set(exercise, groups);
    }
    this.muscleGroups = [...new Set([...this.groupsByExercise.values()].flat())].sort();
  }

  muscleGroupsOf(exercise: string): string[] {
    return this.groupsByExercise.get(exercise) ?? [];
  }

  exercisesOf(muscleGroup: string): string[] {
    return [...this.groupsByExercise]
      .filter(([, groups]) => groups.includes(muscleGroup))
      .map(([exercise]) => exercise);
  }
}
