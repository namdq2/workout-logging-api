import { sql, type SQL } from 'drizzle-orm';
import {
  bigint,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  timestamp,
  unique,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// The C collation does not depend on the operating system, so an upgrade cannot reorder an index.
const text = customType<{ data: string }>({ dataType: () => 'text COLLATE "C"' });

// Each expression exists once, in one piece. A query and its index must match exactly, and an
// expression built from fragments can lose its brackets.
export const volume = (set: { weightKg: AnyPgColumn; reps: AnyPgColumn }): SQL<string> =>
  sql`(${set.weightKg} * ${set.reps})`;
/** The estimated 1RM times 30. Leaving out the division keeps every comparison exact. */
export const estimated1RMTimes30 = (set: {
  weightKg: AnyPgColumn;
  reps: AnyPgColumn;
}): SQL<string> => sql`(${set.weightKg} * (30 + ${set.reps}))`;

export const entries = pgTable(
  'entries',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    userId: text('user_id').notNull(),
    exerciseName: text('exercise_name').notNull(),
    /** The normalised name. It decides which exercise this is. */
    exercise: text().notNull(),
    trainingDay: date('training_day', { mode: 'string' }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    idempotencyKey: text('idempotency_key'),
    position: integer().notNull(),
  },
  (entry) => [
    unique('entries_key_position_unique').on(entry.userId, entry.idempotencyKey, entry.position),
    unique('entries_copied_columns_unique').on(
      entry.id,
      entry.userId,
      entry.exercise,
      entry.trainingDay,
    ),
    index('entries_history_index').on(entry.userId, entry.trainingDay, entry.id),
  ],
);

export const sets = pgTable(
  'sets',
  {
    entryId: bigint('entry_id', { mode: 'number' }).notNull(),
    setNumber: integer('set_number').notNull(),
    // Copied from the entry, because an index covers only one table.
    userId: text('user_id').notNull(),
    exercise: text().notNull(),
    trainingDay: date('training_day', { mode: 'string' }).notNull(),
    reps: integer().notNull(),
    weight: numeric().notNull(),
    unit: text().notNull(),
    weightKg: numeric('weight_kg').notNull(),
  },
  (set) => {
    const recordIndex = (name: string, value: SQL) =>
      index(name)
        .on(set.userId, set.exercise, value, set.trainingDay, set.entryId, set.setNumber)
        .where(sql`${set.reps} > 0`);
    return [
      primaryKey({ name: 'sets_primary_key', columns: [set.entryId, set.setNumber] }),
      foreignKey({
        name: 'sets_entry_foreign_key',
        columns: [set.entryId, set.userId, set.exercise, set.trainingDay],
        foreignColumns: [entries.id, entries.userId, entries.exercise, entries.trainingDay],
      }),
      // These also refuse NaN, which PostgreSQL sorts above every number.
      check('sets_weight_kg_check', sql`${set.weightKg} between 0 and 5000`),
      check('sets_reps_check', sql`${set.reps} between 0 and 10000`),
      index('sets_period_index').on(set.userId, set.exercise, set.trainingDay),
      recordIndex('sets_max_weight_index', sql`${set.weightKg} desc`),
      recordIndex('sets_max_volume_index', sql`${volume(set)} desc`),
      recordIndex('sets_estimated_1rm_index', sql`${estimated1RMTimes30(set)} desc`),
    ];
  },
);
