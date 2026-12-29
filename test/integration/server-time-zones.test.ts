import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server } from '../support/server.js';

const TIME_ZONES = ['UTC', 'Asia/Ho_Chi_Minh', 'America/Los_Angeles'];

let database: TestDatabase;
let servers: Server[];
beforeAll(async () => {
  database = await createDatabase();
  servers = await Promise.all(TIME_ZONES.map((TZ) => Server.start(database.url, { TZ })));
});
afterAll(async () => {
  await Promise.all(servers.map((server) => server.stop()));
  await database.close();
});

it('gives the same records and `unfinished` in every time zone of the server', async () => {
  const days = ['2025-12-31', '2026-01-01', '2026-01-31', '2026-02-01'];
  // Each day is logged through each server, and later sets are heavier.
  let weight = 100;
  for (const date of days) {
    for (const server of servers) {
      weight += 1;
      const answer = await server.log({
        userId: 'client-7',
        date,
        exerciseName: 'Squat',
        sets: [{ reps: 5, weight, unit: 'kg' }],
      });
      expect(answer.body).toMatchObject({ entries: [{ date }] });
    }
  }

  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const lastDays = ['2025-12-31', '2026-01-01', '2026-01-31', day(-2), day(-1), day(0), day(1)];
  for (const to of lastDays) {
    const answers = await Promise.all(
      servers.map((server) =>
        server.get('/personal-records', {
          userId: 'client-7',
          exerciseName: 'squat',
          from: '2025-12-31',
          to,
        }),
      ),
    );
    expect(answers[0]!.status).toBe(200);
    for (const { body } of answers) expect(body).toEqual(answers[0]!.body);

    const comparisons = await Promise.all(
      servers.map((server) =>
        server.get('/personal-records/comparison', {
          userId: 'client-7',
          exerciseName: 'squat',
          from: '2025-12-31',
          to,
          compareFrom: '2026-01-01',
          compareTo: '2026-01-31',
        }),
      ),
    );
    for (const { body } of comparisons) {
      expect(body).toEqual({
        ...(answers[0]!.body as object),
        compareWith: {
          from: '2026-01-01',
          to: '2026-01-31',
          unfinished: false,
          records: expect.objectContaining({
            maxWeight: expect.objectContaining({ value: 109, date: '2026-01-31' }) as object,
          }) as object,
        },
      });
    }
  }

  for (const server of servers) {
    const january = {
      userId: 'client-7',
      exerciseName: 'squat',
      from: '2026-01-01',
      to: '2026-01-31',
    };
    expect((await server.get('/personal-records', january)).body).toMatchObject({
      period: { unfinished: false, records: { maxWeight: { value: 109, date: '2026-01-31' } } },
    });
  }
});
