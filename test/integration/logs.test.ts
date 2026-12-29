import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server, until, type Answer } from '../support/server.js';

let database: TestDatabase;
let server: Server;
beforeAll(async () => {
  database = await createDatabase();
  await database.pool.query(`
    create function refuse_set() returns trigger language plpgsql as
      $$ begin raise exception 'refused % % %', new.user_id, new.exercise, new.weight; end $$;
    create trigger refuse_set before insert on sets for each row
      when (new.reps = 666) execute function refuse_set()`);
  server = await Server.start(database.url, { DATABASE_POOL_SIZE: '1', LOCK_TIMEOUT_MS: '200' });
});
afterAll(async () => {
  await server.stop();
  await database.close();
});

/** Sends one request, and returns the lines that were written for it. */
async function linesOf(send: () => Promise<Answer>): Promise<Record<string, unknown>[]> {
  const before = server.requestLines().length;
  await send();
  await until(() => server.requestLines().length > before);
  return server.requestLines().slice(before);
}

const RESERVED = { userId: 'secret-client', exerciseName: 'Secret Lift' };
const WEIGHT = 1234.567;
const KEY = 'secret-key';

function workout(reps: number, changes: object = {}) {
  return {
    ...RESERVED,
    date: '2026-01-15',
    sets: [{ reps, weight: WEIGHT, unit: 'lb' }],
    ...changes,
  };
}

const line = {
  requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
  durationMs: expect.any(Number) as number,
};

describe('the log', () => {
  it('has one line for each request, without its query', async () => {
    expect(await linesOf(() => server.get('/personal-records', RESERVED))).toEqual([
      { ...line, method: 'GET', path: '/personal-records', status: 200 },
    ]);
    expect(await linesOf(() => server.log({ userId: 7 }))).toEqual([
      { ...line, method: 'POST', path: '/workout-entries', status: 400 },
    ]);
  });

  it('has the path of the endpoint, and never a path that a caller made up', async () => {
    expect(await linesOf(() => server.send('/Workout-Entries/?userId=a'))).toEqual([
      { ...line, method: 'GET', path: '/workout-entries', status: 200 },
    ]);
    // Refused before the endpoint gets it, because it is not sent as JSON.
    expect(await linesOf(() => server.send('/workout-entries', { method: 'POST' }))).toEqual([
      { ...line, method: 'POST', path: '/workout-entries', status: 415 },
    ]);
    // The first one is a query whose question mark was encoded by mistake.
    for (const path of ['/workout-entries%3FuserId=secret-client', '/secret-client/x', '/%zz']) {
      expect(await linesOf(() => server.send(path))).toEqual([
        { ...line, method: 'GET', path: null, status: 404 },
      ]);
    }
  });

  it('gives each request its own id', () => {
    const ids = server.requestLines().map(({ requestId }) => requestId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has the cause of a 503', async () => {
    const client = await database.pool.connect();
    await client.query('begin; lock table entries, sets in access exclusive mode');
    const read = await linesOf(() => server.get('/personal-records', RESERVED));
    const write = await linesOf(() => server.log(workout(5), KEY));
    await client.query('rollback');
    client.release();
    expect(read).toMatchObject([{ status: 503, cause: 'The read went over its time limit.' }]);
    expect(write).toMatchObject([
      { status: 503, cause: 'The database did not give a lock in time.' },
    ]);
  });

  it('has the cause and the stack trace of a 500, without its message', async () => {
    const [failed, ...others] = await linesOf(() => server.log(workout(666), KEY));
    expect(others).toEqual([]);
    expect(failed).toMatchObject({ ...line, status: 500, cause: 'Database error P0001.' });
    expect(failed!.stack).toContainEqual(expect.stringContaining('workout-logging.js'));
  });
});

it('the log holds nothing that a caller sent', async () => {
  const statuses = [
    await server.log(workout(5), KEY),
    await server.log(workout(5), KEY),
    await server.log(workout(6), KEY),
    await server.log(workout(-1), KEY),
    await server.log(workout(666), `${KEY}-2`),
    await server.log(`${JSON.stringify(workout(5))}}`),
    await server.get('/personal-records', RESERVED),
    await server.get('/personal-records', { ...RESERVED, unit: 'secret-unit' }),
    await server.send(`/personal-records?userId=${RESERVED.userId}%FF`),
    await server.send(`/personal-records%3FuserId=${RESERVED.userId}`),
  ].map(({ status }) => status);
  expect(statuses).toEqual([201, 200, 422, 400, 500, 400, 200, 400, 400, 404]);

  // The database ends the connection in the middle of a write.
  const client = await database.pool.connect();
  await client.query('begin; lock table sets in access exclusive mode');
  const lost = server.log(workout(5), `${KEY}-3`);
  await until(async () => {
    const { rowCount } = await client.query(
      `select pg_terminate_backend(pid) from pg_stat_activity
       where wait_event_type = 'Lock' and datname = current_database()`,
    );
    return rowCount === 1;
  });
  expect((await lost).status).toBe(503);
  await client.query('rollback');
  client.release();

  // The line of this request comes last, so all others are there too.
  expect(await linesOf(() => server.get('/health'))).toHaveLength(1);
  expect(server.output).not.toMatch(/secret/i);
  expect(server.output).not.toMatch(/1234\.567|559\.99/);
});
