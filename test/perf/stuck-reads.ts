import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { logEntry } from './cases.ts';
import { CLIENT, EXERCISE } from './data.ts';
import { send, type Answer } from './load.ts';

const POOL_SIZE = 10;
const WRITES = 100;
const WRITE_EVERY_MS = 50;

/**
 * Sends reads that get stuck, all at once, and then 20 writes per second for 5 seconds.
 *
 * It simulates reads that wait in the database for something slow, such as a busy disk, until
 * they reach their limit of 1.5 seconds. Reads and writes share 10 connections, so the question is
 * how many writes then wait too long for a free one and get 503 (ADR 0003).
 *
 * How the reads get stuck: `slow_part` is an empty table that inherits from `sets`. A read of
 * `sets` also reads the tables that inherit from it, so it waits for the lock on `slow_part`. An
 * insert into `sets` does not touch them, so nothing in the database slows the writes down.
 */
export async function writeDuringStuckReads(
  api: string,
  databaseUrl: string,
  reads: number,
): Promise<void> {
  const database = new pg.Client({ connectionString: databaseUrl });
  const locker = new pg.Client({ connectionString: databaseUrl });
  await database.connect();
  await locker.connect();
  try {
    await database.query('create table slow_part () inherits (sets)');
    await locker.query('begin; lock table slow_part in access exclusive mode');

    const query = new URLSearchParams({ userId: CLIENT, exerciseName: EXERCISE });
    const readAnswers = Promise.all(
      Array.from({ length: reads }, () => send(`${api}/personal-records?${query}`)),
    );
    await untilReadsHoldEveryConnection(database);

    const keys = Array.from({ length: WRITES }, () => randomUUID());
    const writeAnswers = await Promise.all(
      keys.map(async (key, index) => {
        await sleep(index * WRITE_EVERY_MS);
        return logEntry(api, key);
      }),
    );
    // A read that was not stuck would make the result look better than it is.
    for (const { status } of await readAnswers) assert.equal(status, 503, 'a read was not stuck');

    await checkSaved(database, keys, writeAnswers);
    const refused = writeAnswers.filter(({ status }) => status === 503).length;
    const slowest = Math.max(...writeAnswers.map(({ durationMs }) => durationMs));
    console.log(
      `${reads} stuck reads: ${WRITES} writes, ${refused} got 503, ` +
        `the slowest answer took ${(slowest / 1000).toFixed(2)} s`,
    );
  } finally {
    await locker.end();
    await database.query('drop table if exists slow_part');
    await database.end();
  }
}

async function untilReadsHoldEveryConnection(database: pg.Client): Promise<void> {
  const end = Date.now() + 1000;
  while (Date.now() < end) {
    const { rows } = await database.query<{ waiting: number }>(
      `select count(*)::int as waiting from pg_stat_activity
       where wait_event_type = 'Lock' and query like '%sets%'`,
    );
    if (rows[0]!.waiting === POOL_SIZE) return;
    await sleep(5);
  }
  throw new Error('The reads did not get stuck.');
}

/** Each write must be confirmed and saved, or refused with a 503 and not saved. */
async function checkSaved(database: pg.Client, keys: string[], answers: Answer[]): Promise<void> {
  const { rows } = await database.query<{ key: string }>(
    'select idempotency_key as key from entries where idempotency_key = any($1)',
    [keys],
  );
  const saved = new Set(rows.map(({ key }) => key));
  answers.forEach(({ status, body }, index) => {
    // These writes never got a connection, so a 503 here also means that nothing was saved.
    assert.equal(status, saved.has(keys[index]!) ? 201 : 503, JSON.stringify(body));
  });
}
