import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Settings } from '../../src/config/settings.js';
import { Database } from '../../src/database/database.js';
import { pageQuery, type PageRequest } from '../../src/workouts/history-store.js';
import { createDatabase, type TestDatabase } from '../support/database.js';

let testDatabase: TestDatabase;
let database: Database;
beforeAll(async () => {
  testDatabase = await createDatabase();
  database = new Database(new Settings({ DATABASE_URL: testDatabase.url }));
  // 20,000 entries of 4 sets, half of them for one client, in five years. One in 100 is a plank.
  await testDatabase.pool.query(`
    insert into entries (user_id, exercise_name, exercise, training_day, position)
      select 'client-' || n % 2, e, e, date '2021-01-01' + n * 7 % 1826, 1
      from generate_series(1, 20000) n,
        lateral (select case when n % 200 < 2 then 'plank' when n % 4 < 2 then 'squat' else 'row' end e);
    insert into sets
      select id, s, user_id, exercise, training_day, 5, 100, 'kg', 100
      from entries, generate_series(1, 4) s;
    analyze entries, sets`);
});
afterAll(async () => {
  await database.onApplicationShutdown();
  await testDatabase.close();
});

const EVERYTHING = { userId: 'client-1', exercise: null, from: null, to: null, muscleGroup: null };
const FIRST_PAGE: PageRequest = {
  filters: EVERYTHING,
  exercisesOfGroup: null,
  after: null,
  limit: 21,
};

/** Runs the query of the API on one of its connections, and returns the plan as text. */
function explain(request: PageRequest): Promise<string> {
  return database.read(async (db) => {
    const { $client } = db as unknown as { $client: pg.PoolClient };
    const { sql: text, params } = pageQuery(db, request).toSQL();
    const { rows } = await $client.query<{ 'QUERY PLAN': string }>(
      `explain (analyze, costs off) ${text}`,
      params,
    );
    return rows.map((row) => row['QUERY PLAN']).join('\n');
  });
}

describe('the page query uses the history index', () => {
  it.each<[string, Partial<PageRequest>]>([
    ['the first page', {}],
    ['the largest page', { limit: 101 }],
    ['a page near the end', { after: { trainingDay: '2021-02-01', id: 1 } }],
    ['a period', { filters: { ...EVERYTHING, from: '2023-01-01', to: '2023-01-31' } }],
    ['a common name', { filters: { ...EVERYTHING, exercise: 'squ' } }],
    ['a rare name', { filters: { ...EVERYTHING, exercise: 'plank' } }],
    ['a name that nothing matches', { filters: { ...EVERYTHING, exercise: 'x' } }],
    ['a common muscle group', { exercisesOfGroup: ['squat', 'lunge'] }],
    ['a rare muscle group', { exercisesOfGroup: ['plank', 'crunch'] }],
  ])('for %s', async (_, change) => {
    const plan = await explain({ ...FIRST_PAGE, ...change });
    expect(plan).toContain('entries_history_index');
    expect(plan).not.toContain('Seq Scan');
  });

  it('and starts at the position of the cursor', async () => {
    const plan = await explain({ ...FIRST_PAGE, after: { trainingDay: '2021-02-01', id: 1 } });
    expect(plan).toMatch(/Index Cond: .*ROW\(training_day, id\) < ROW/);
    expect(plan).not.toContain('Rows Removed by Filter');
  });

  // Every entry of the client must be read here, so another index on the client is as good.
  it('or another index, for a muscle group that nothing matches', async () => {
    const plan = await explain({ ...FIRST_PAGE, exercisesOfGroup: ['crunch'] });
    expect(plan).toContain("Index Cond: (user_id = 'client-1'::text)");
    expect(plan).not.toContain('Seq Scan');
  });
});
