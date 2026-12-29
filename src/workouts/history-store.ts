import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { Database, type Queries } from '../database/database.js';
import { entries, sets } from '../database/schema.js';
import type { HistoryFilters, Position } from './history.js';
import { setColumns, toStoredEntries } from './stored-entries.js';
import type { StoredEntry } from './workout.js';

export interface PageRequest {
  filters: HistoryFilters;
  /** The normalised names of the exercises in the muscle group, or null without that filter. */
  exercisesOfGroup: string[] | null;
  after: Position | null;
  limit: number;
}

/** The SQL that reads the history. */
@Injectable()
export class HistoryStore {
  constructor(private readonly database: Database) {}

  /** Reads the first entries after a position, the newest training day first. */
  async readEntries(request: PageRequest): Promise<StoredEntry[]> {
    return toStoredEntries(await this.database.read((db) => pageQuery(db, request)));
  }
}

/** One statement for the entries and their sets, so that a page comes from one moment. */
export function pageQuery(db: Queries, { filters, exercisesOfGroup, after, limit }: PageRequest) {
  const { userId, exercise, from, to } = filters;
  // The limit counts entries, so it is applied before the sets are joined.
  const page = db
    .select({
      id: entries.id,
      exerciseName: entries.exerciseName,
      exercise: entries.exercise,
      trainingDay: entries.trainingDay,
    })
    .from(entries)
    .where(
      and(
        eq(entries.userId, userId),
        // Unlike LIKE, this has no special characters.
        exercise === null ? undefined : sql`strpos(${entries.exercise}, ${exercise}) > 0`,
        exercisesOfGroup === null ? undefined : inArray(entries.exercise, exercisesOfGroup),
        from === null ? undefined : gte(entries.trainingDay, from),
        to === null ? undefined : lte(entries.trainingDay, to),
        // Compared as a pair, so that the index can start at this position.
        after === null
          ? undefined
          : sql`(${entries.trainingDay}, ${entries.id}) < (${after.trainingDay}, ${after.id})`,
      ),
    )
    .orderBy(desc(entries.trainingDay), desc(entries.id))
    .limit(limit)
    .as('page');
  return db
    .select({
      id: page.id,
      exerciseName: page.exerciseName,
      exercise: page.exercise,
      trainingDay: page.trainingDay,
      ...setColumns,
    })
    .from(page)
    .innerJoin(sets, eq(sets.entryId, page.id))
    .orderBy(desc(page.trainingDay), desc(page.id), asc(sets.setNumber));
}
