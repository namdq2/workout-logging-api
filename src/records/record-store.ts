import { Injectable } from '@nestjs/common';
import { and, asc, between, eq, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import { Database, type Queries } from '../database/database.js';
import { estimated1RMTimes30, sets, volume } from '../database/schema.js';
import type { Unit, WeighedSet } from '../units/units.js';

export interface Period {
  from: string;
  to: string;
}

/** The best set of each record type. */
export interface BestSets {
  maxWeight: SourceSet;
  maxVolume: SourceSet;
  estimated1RM: SourceSet;
}

export interface SourceSet extends WeighedSet {
  entryId: number;
  setNumber: number;
  trainingDay: string;
}

// What each record compares, always in kg. Each value has its own index.
const COMPARED_VALUES = {
  maxWeight: sql`${sets.weightKg}`,
  maxVolume: volume(sets),
  estimated1RM: estimated1RMTimes30(sets),
};
type RecordType = keyof typeof COMPARED_VALUES;

/** The SQL that finds records. */
@Injectable()
export class RecordStore {
  constructor(private readonly database: Database) {}

  /** Gives the best sets of each period, or null for a period without a set that counts. */
  async findBestSets(
    userId: string,
    exercise: string,
    periods: (Period | null)[],
  ): Promise<(BestSets | null)[]> {
    const rows = await this.database.read((db) => bestSetsQuery(db, userId, exercise, periods));
    return periods.map((_, index) => {
      const best = rows
        .filter((row) => row.period === index)
        .map(({ record, weight, unit, ...row }) => [
          record,
          { ...row, weight: Number(weight), unit: unit as Unit },
        ]);
      // A set that counts can hold every record, so there are three rows or none.
      return best.length === 0 ? null : (Object.fromEntries(best) as BestSets);
    });
  }
}

/** One statement for all periods, so that all records come from the same moment. */
export function bestSetsQuery(
  db: Queries,
  userId: string,
  exercise: string,
  periods: (Period | null)[],
) {
  const queries = periods.flatMap((period, index) =>
    (Object.keys(COMPARED_VALUES) as RecordType[]).map((record) =>
      db
        .select({
          period: sql<number>`${index}::int`.as('period'),
          record: sql<RecordType>`${record}::text`.as('record'),
          trainingDay: sets.trainingDay,
          entryId: sets.entryId,
          setNumber: sets.setNumber,
          reps: sets.reps,
          weight: sets.weight,
          unit: sets.unit,
          weightKg: sets.weightKg,
        })
        .from(sets)
        .where(
          and(
            eq(sets.userId, userId),
            eq(sets.exercise, exercise),
            // Written as in the indexes. As a parameter, 0 would not match them.
            sql`${sets.reps} > 0`,
            period === null ? undefined : between(sets.trainingDay, period.from, period.to),
          ),
        )
        .orderBy(
          sql`${COMPARED_VALUES[record]} desc`,
          asc(sets.trainingDay),
          asc(sets.entryId),
          asc(sets.setNumber),
        )
        .limit(1),
    ),
  );
  const [first, second, ...others] = queries;
  return unionAll(first!, second!, ...others);
}
