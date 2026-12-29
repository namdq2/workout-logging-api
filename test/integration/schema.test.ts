import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';

let database: TestDatabase;
beforeAll(async () => {
  database = await createDatabase();
  await database.pool.query(
    `insert into entries (user_id, exercise_name, exercise, training_day, position)
     values ('client-7', 'Squat', 'squat', '2026-01-15', 1)`,
  );
});
afterAll(() => database.close());

function insertSet(values: Partial<Record<string, string | number | null>>): Promise<unknown> {
  const row = {
    entry_id: 1,
    set_number: 1,
    user_id: 'client-7',
    exercise: 'squat',
    training_day: '2026-01-15',
    reps: 5,
    weight: '100',
    unit: 'kg',
    weight_kg: '100',
    ...values,
  };
  const names = Object.keys(row);
  return database.pool.query(
    `insert into sets (${names.join()}) values (${names.map((_, i) => `$${i + 1}`).join()})`,
    Object.values(row),
  );
}

describe('the tables', () => {
  it.each([
    ['another client', { user_id: 'client-8' }],
    ['another exercise', { exercise: 'bench press' }],
    ['another day', { training_day: '2026-01-16' }],
    ['another entry id', { entry_id: 99 }],
  ])('refuse a set with %s than its entry', async (_, values) => {
    await expect(insertSet(values)).rejects.toMatchObject({
      constraint: 'sets_entry_foreign_key',
    });
  });

  it('refuse a set without a day', async () => {
    await expect(insertSet({ training_day: null })).rejects.toMatchObject({ code: '23502' });
  });

  it.each([{ weight_kg: 'NaN' }, { weight_kg: '-0.001' }, { weight_kg: '5000.001' }])(
    'refuse %j',
    async (values) => {
      await expect(insertSet(values)).rejects.toMatchObject({ constraint: 'sets_weight_kg_check' });
    },
  );

  it.each([{ reps: -1 }, { reps: 10_001 }])('refuse %j', async (values) => {
    await expect(insertSet(values)).rejects.toMatchObject({ constraint: 'sets_reps_check' });
  });

  it('refuse a changed day on the set only, or on the entry only', async () => {
    await insertSet({});
    for (const table of ['sets', 'entries']) {
      await expect(
        database.pool.query(`update ${table} set training_day = '2026-01-16'`),
      ).rejects.toMatchObject({ constraint: 'sets_entry_foreign_key' });
    }
  });

  it('keep one key per client and position, and any number of entries without a key', async () => {
    const insert = (user: string, key: string | null, position: number) =>
      database.pool.query(
        `insert into entries
           (user_id, exercise_name, exercise, training_day, idempotency_key, position)
         values ($1, 'Row', 'row', '2026-01-15', $2, $3)`,
        [user, key, position],
      );
    await insert('client-7', 'key', 1);
    await insert('client-7', 'key', 2);
    await insert('client-8', 'key', 1);
    await insert('client-7', null, 1);
    await insert('client-7', null, 1);
    await expect(insert('client-7', 'key', 1)).rejects.toMatchObject({
      constraint: 'entries_key_position_unique',
    });
  });

  it('do not depend on the text order of the operating system', async () => {
    const { rows } = await database.pool.query<{ name: string; collname: string }>(
      `select attrelid::regclass || '.' || attname as name, collname
       from pg_attribute join pg_collation on pg_collation.oid = attcollation
       where attrelid in ('entries'::regclass, 'sets'::regclass)`,
    );
    expect(rows).toHaveLength(7);
    expect(rows.filter((row) => row.collname !== 'C')).toEqual([]);
  });
});

describe('the migration', () => {
  const migrate = (url: string) =>
    execFileSync('node', ['dist/migrate.js'], {
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe',
    });

  it('changes nothing if it runs again', () => {
    expect(() => migrate(database.url)).not.toThrow();
  });

  it('fails if the database cannot be reached', () => {
    expect(() => migrate('postgres://workout:workout@127.0.0.1:1/workout')).toThrow(
      expect.objectContaining({ status: 1 }),
    );
  });
});
