import type { MuscleGroups } from '../config/settings.js';
import { normaliseName } from '../exercises/exercise-name.js';

/** Turns the muscle group file around: the normalised names of the exercises of each group. */
export function exercisesByGroup(muscleGroups: MuscleGroups): Map<string, string[]> {
  const groups = [...new Set(Object.values(muscleGroups).flat())].sort();
  return new Map(
    groups.map((group) => [
      group,
      Object.keys(muscleGroups)
        .filter((name) => muscleGroups[name]!.includes(group))
        .map(normaliseName),
    ]),
  );
}
