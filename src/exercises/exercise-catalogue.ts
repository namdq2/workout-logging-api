import { Inject, Injectable } from '@nestjs/common';
import { Settings } from '../config/settings.js';
import { normaliseName } from './exercise-name.js';

/** Finds the muscle groups of an exercise by its normalised name. */
@Injectable()
export class ExerciseCatalogue {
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
  }

  muscleGroupsOf(exercise: string): string[] {
    return this.groupsByExercise.get(exercise) ?? [];
  }
}
