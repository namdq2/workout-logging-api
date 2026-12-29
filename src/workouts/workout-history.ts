import { Injectable } from '@nestjs/common';
import { Settings } from '../config/settings.js';
import { ExerciseCatalogue } from '../exercises/exercise-catalogue.js';
import type { Unit } from '../units/units.js';
import { toAnswer, type EntryAnswer } from './entry-answer.js';
import { exercisesByGroup } from './exercises-by-group.js';
import { writeCursor } from './history-cursor.js';
import { readHistoryRequest } from './history-input.js';
import { HistoryStore } from './history-store.js';

export interface HistoryAnswer {
  userId: string;
  unit: Unit;
  nextCursor: string | null;
  entries: EntryAnswer[];
  message?: string;
}

/** Filters the history of a client and returns it page by page. */
@Injectable()
export class WorkoutHistory {
  private readonly exercisesByGroup: Map<string, string[]>;

  constructor(
    settings: Settings,
    private readonly catalogue: ExerciseCatalogue,
    private readonly store: HistoryStore,
  ) {
    this.exercisesByGroup = exercisesByGroup(settings.muscleGroups);
  }

  async read(query: Record<string, string | string[]>): Promise<HistoryAnswer> {
    const muscleGroups = [...this.exercisesByGroup.keys()];
    const { filters, unit, limit, after } = readHistoryRequest(query, muscleGroups);
    const { userId, muscleGroup } = filters;
    // One more than the page holds, to know whether another page follows.
    const found = await this.store.readEntries({
      filters,
      exercisesOfGroup:
        muscleGroup === null ? null : (this.exercisesByGroup.get(muscleGroup) ?? []),
      after,
      limit: limit + 1,
    });
    const page = found.slice(0, limit);
    return {
      userId,
      unit,
      nextCursor: found.length > limit ? writeCursor(page.at(-1)!, filters) : null,
      entries: page.map((entry) => toAnswer(entry, unit, this.catalogue)),
      ...(page.length === 0 && {
        message: 'No entry was found for this client and these filters.',
      }),
    };
  }
}
