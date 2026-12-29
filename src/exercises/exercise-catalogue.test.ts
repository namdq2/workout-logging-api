import { describe, expect, it } from 'vitest';
import { ExerciseCatalogue } from './exercise-catalogue.js';

describe('the exercise catalogue', () => {
  const catalogue = new ExerciseCatalogue({
    muscleGroups: { 'Bench Press': ['chest'], Deadlift: ['back', 'legs'] },
  });

  it('finds muscle groups by the normalised name', () => {
    expect(catalogue.muscleGroupsOf('bench press')).toEqual(['chest']);
    expect(catalogue.muscleGroupsOf('deadlift')).toEqual(['back', 'legs']);
  });

  it('gives an empty list for an exercise that is not in the file', () => {
    expect(catalogue.muscleGroupsOf('face pull')).toEqual([]);
    expect(catalogue.muscleGroupsOf('constructor')).toEqual([]);
  });

  it('lists the groups, and the normalised exercises of each one', () => {
    expect(catalogue.muscleGroups).toEqual(['back', 'chest', 'legs']);
    expect(catalogue.exercisesOf('legs')).toEqual(['deadlift']);
    expect(catalogue.exercisesOf('chest')).toEqual(['bench press']);
    expect(catalogue.exercisesOf('constructor')).toEqual([]);
  });

  it('refuses a file with one exercise written twice, or without a name', () => {
    expect(
      () => new ExerciseCatalogue({ muscleGroups: { Squat: ['legs'], ' SQUAT': ['core'] } }),
    ).toThrow('The muscle group file has the exercise "squat" twice.');
    expect(() => new ExerciseCatalogue({ muscleGroups: { ' ': ['legs'] } })).toThrow(
      'The muscle group file has an exercise without a name.',
    );
  });
});
