import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server, until } from '../support/server.js';

let database: TestDatabase;
let server: Server;
beforeAll(async () => {
  database = await createDatabase();
  server = await Server.start(database.url);
});
afterAll(async () => {
  await server.stop();
  await database.close();
});

const QUERY = { userId: 'secret-client', exerciseName: 'Secret Lift', limit: '1' };

it('a slow read is stopped after 1.5 seconds, and no log shows what the caller sent', async () => {
  for (const date of ['2026-01-15', '2026-01-16']) {
    const { userId, exerciseName } = QUERY;
    const sets = [{ reps: 5, weight: 100, unit: 'kg' }];
    expect((await server.log({ userId, exerciseName, date, sets })).status).toBe(201);
  }
  const first = await server.get('/workout-entries', QUERY);
  const cursor = (first.body as { nextCursor: string }).nextCursor;
  const next = { ...QUERY, cursor };
  expect((await server.get('/workout-entries', next)).status).toBe(200);
  expect((await server.get('/workout-entries', { ...next, unit: 'x' })).status).toBe(400);
  expect((await server.get('/workout-entries', { ...next, userId: 'secret' })).status).toBe(400);

  const client = await database.pool.connect();
  await client.query('begin; lock table sets in access exclusive mode');
  const start = performance.now();
  const slow = await server.get('/workout-entries', next);
  const ms = performance.now() - start;
  await client.query('rollback');
  client.release();

  expect(slow.body).toEqual({
    type: 'about:blank',
    title: 'Service Unavailable',
    status: 503,
    detail: 'The read took too long.',
  });
  expect(slow.headers.get('retry-after')).toBeNull();
  expect(ms).toBeGreaterThan(1450);
  expect(ms).toBeLessThan(2400);
  expect((await server.get('/workout-entries', next)).status).toBe(200);

  await until(() => server.requestLines().length === 8);
  expect(server.requestLines()[6]).toMatchObject({
    method: 'GET',
    path: '/workout-entries',
    status: 503,
    cause: 'The read went over its time limit.',
  });
  expect(server.output).not.toMatch(/secret/i);
  expect(server.output).not.toContain(cursor);
});
