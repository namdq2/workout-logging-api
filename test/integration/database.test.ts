import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Settings } from '../../src/config/settings.js';
import { Database } from '../../src/database/database.js';
import { createDatabase, type TestDatabase } from '../support/database.js';

let testDatabase: TestDatabase;
let database: Database;
beforeAll(async () => {
  testDatabase = await createDatabase();
  database = new Database(
    new Settings({ DATABASE_URL: testDatabase.url, TRANSACTION_TIMEOUT_MS: '200' }),
  );
});
afterAll(async () => {
  await database.onApplicationShutdown();
  await testDatabase.close();
});

it('a transaction that goes over its limit between two statements has the right cause', async () => {
  const write = database.write('Not confirmed.', async (tx) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await tx.execute(sql`select 1`);
  });
  await expect(write).rejects.toMatchObject({
    status: 503,
    cause: 'The transaction went over its time limit.',
  });
});
