import { once } from 'node:events';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startPostgres } from '../support/postgres.js';
import { Server, until } from '../support/server.js';

// These tests kill PostgreSQL, so they have one of their own.
let container: StartedPostgreSqlContainer;
let database: pg.Pool;
let server: Server;
beforeAll(async () => {
  container = await startPostgres();
  database = new pg.Pool({ connectionString: container.getConnectionUri(), max: 1 });
  database.on('error', () => undefined);
  await database.query(`
    create function sleep_before_set() returns trigger language plpgsql as
      $$ begin perform pg_sleep(2); return new; end $$;
    create trigger sleep_before_set before insert on sets for each row
      execute function sleep_before_set()`);
});
afterAll(async () => {
  await database.end();
  await container.stop();
});
beforeEach(async () => {
  server = await Server.start(container.getConnectionUri());
});
afterEach(() => server.stop());

function workout(userId: string) {
  return {
    userId,
    date: '2026-01-15',
    exerciseName: 'Squat',
    sets: [{ reps: 5, weight: 100, unit: 'kg' }],
  };
}

/** Waits until a write has inserted its entry and is asleep, and returns its process id. */
async function runningWrite(): Promise<number> {
  let pid: number | undefined;
  await until(async () => {
    const { rows } = await database.query<{ pid: number }>(
      `select pid from pg_stat_activity where wait_event = 'PgSleep'`,
    );
    pid = rows[0]?.pid;
    return pid !== undefined;
  });
  return pid!;
}

async function countEntries(userId: string): Promise<number> {
  const { rowCount } = await database.query('select from entries where user_id = $1', [userId]);
  return rowCount!;
}

/** Sends the workout until it is confirmed, as a caller does. */
async function resend(userId: string): Promise<number> {
  let status = 503;
  await until(async () => {
    ({ status } = await server.log(workout(userId), 'key'));
    return status !== 503;
  });
  return status;
}

describe('before a write is committed', () => {
  it('killing the API leaves nothing behind, and a resend is saved', async () => {
    const lost = server.log(workout('one'), 'key').catch(() => 'no answer');
    await runningWrite();
    server.process.kill('SIGKILL');
    await once(server.process, 'exit');
    expect(await lost).toBe('no answer');
    expect(await countEntries('one')).toBe(0);
    server = await Server.start(container.getConnectionUri());
    expect(await resend('one')).toBe(201);
    expect(await countEntries('one')).toBe(1);
  });

  it('a crash of the database leaves nothing behind, and a resend is saved', async () => {
    const lost = server.log(workout('two'), 'key');
    const pid = await runningWrite();
    // PostgreSQL then ends every connection and recovers, as after a crash.
    await container.exec(['kill', '-9', String(pid)]);
    expect((await lost).status).toBe(503);
    await until(() =>
      countEntries('two').then(
        (count) => count === 0,
        () => false,
      ),
    );
    expect(await resend('two')).toBe(201);
    expect(await countEntries('two')).toBe(1);
    expect(server.isAlive()).toBe(true);
  });
});
