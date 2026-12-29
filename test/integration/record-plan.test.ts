import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Settings } from '../../src/config/settings.js';
import { Database } from '../../src/database/database.js';
import { PersonalRecords } from '../../src/records/personal-records.js';
import { bestSetsQuery, RecordStore } from '../../src/records/record-store.js';
import { createDatabase, type TestDatabase } from '../support/database.js';

let testDatabase: TestDatabase;
let database: Database;
beforeAll(async () => {
  testDatabase = await createDatabase();
  database = new Database(new Settings({ DATABASE_URL: testDatabase.url }));
  // 500 clients with 10 entries of 4 sets. With so few sets for each client, PostgreSQL would
  // prefer one reused plan after the 5th run, if it were allowed to.
  await testDatabase.pool.query(`
    insert into entries (user_id, exercise_name, exercise, training_day, position)
      select 'client-' || n % 500, e, e, date '2020-01-01' + n % 2000, 1
      from generate_series(1, 5000) n, lateral (select case n / 500 % 2 when 0 then 'squat' else 'row' end e);
    insert into sets
      select id, s, user_id, exercise, training_day, (id * s) % 15, kg, 'kg', kg
      from entries, generate_series(1, 4) s, lateral (select 60 + (id * s) % 90 as kg);
    analyze entries, sets`);
});
afterAll(async () => {
  await database.onApplicationShutdown();
  await testDatabase.close();
});

const TWO_PERIODS = [
  { from: '2022-01-01', to: '2025-12-31' },
  { from: '2020-01-01', to: '2021-12-31' },
];
const PERIODS = [
  { name: 'a period', periods: [{ from: '2020-01-01', to: '2025-12-31' }] },
  { name: 'the whole history', periods: [null] },
  { name: 'two periods', periods: TWO_PERIODS },
];

/** Runs the work on a connection of the API, with the settings that the API gives it. */
function onConnection<T>(work: (client: pg.PoolClient, db: NodePgDatabase) => Promise<T>) {
  return database.read((db) => {
    const { $client } = db as unknown as { $client: pg.PoolClient };
    return work($client, db);
  });
}

describe.each(PERIODS)('the record query for $name', ({ periods }) => {
  it('is planned again for the dates of every request', async () => {
    const plans = await onConnection(async (client, db) => {
      const { sql: text, params: values } = bestSetsQuery(db, 'client-7', 'squat', periods).toSQL();
      const name = `records_${periods.length}_${periods[0] === null}`;
      for (let run = 0; run < 12; run += 1) {
        expect((await client.query({ name, text, values })).rows).toHaveLength(3 * periods.length);
      }
      const { rows } = await client.query<object>(
        'select custom_plans::int, generic_plans::int from pg_prepared_statements where name = $1',
        [name],
      );
      return rows;
    });
    expect(plans).toEqual([{ custom_plans: 12, generic_plans: 0 }]);
  });

  it('finds each record through an index, without sorting all sets', async () => {
    const plan = await onConnection(async (client, db) => {
      const { sql: text, params: values } = bestSetsQuery(db, 'client-7', 'squat', periods).toSQL();
      const { rows } = await client.query<{ 'QUERY PLAN': string }>(`explain ${text}`, values);
      return rows.map((row) => row['QUERY PLAN']).join('\n');
    });
    expect(plan).not.toContain('Seq Scan');
    if (periods[0] === null) {
      expect(plan).toContain('sets_max_weight_index');
      expect(plan).toContain('sets_max_volume_index');
      expect(plan).toContain('sets_estimated_1rm_index');
      expect(plan).not.toContain('Sort');
    }
  });
});

it('a comparison sends one statement, the record query for two periods', async () => {
  const expected = await onConnection((_, db) =>
    Promise.resolve(bestSetsQuery(db, 'client-7', 'squat', TWO_PERIODS).toSQL()),
  );
  const sent = vi.spyOn(pg.Client.prototype, 'query');
  try {
    const answer = await new PersonalRecords(new RecordStore(database)).compare({
      userId: 'client-7',
      exerciseName: 'Squat',
      from: '2022-01-01',
      to: '2025-12-31',
      compareFrom: '2020-01-01',
      compareTo: '2021-12-31',
    });
    expect(answer.compareWith.records).not.toBeNull();
    expect(sent.mock.calls).toEqual([
      [expect.objectContaining({ text: expected.sql }), expected.params],
    ]);
  } finally {
    sent.mockRestore();
  }
});
