import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server } from '../support/server.js';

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

interface Period {
  from: string;
  to: string;
}
interface PeriodAnswer extends Period {
  records: { maxWeight: { value: number } } | null;
  message?: string;
}

const JANUARY = { from: '2026-01-01', to: '2026-01-31' };
const FEBRUARY = { from: '2026-02-01', to: '2026-02-28' };
const NO_SET = 'No set with at least one rep was logged for this exercise in this period.';

/** Logs one set of 5 reps. */
async function log(userId: string, date: string, weight: number): Promise<void> {
  const sets = [{ reps: 5, weight, unit: 'kg' }];
  const answer = await server.log({ userId, date, exerciseName: 'Squat', sets });
  expect(answer.status).toBe(201);
}

/** Compares two periods, and checks that each one equals the answer for that period alone. */
async function compare(userId: string, period: Period, compareWith: Period, unit = 'kg') {
  const query = { userId, exerciseName: 'squat', unit };
  const answer = await server.get('/personal-records/comparison', {
    ...query,
    ...period,
    compareFrom: compareWith.from,
    compareTo: compareWith.to,
  });
  expect(answer.status).toBe(200);
  const [one, other] = await Promise.all(
    [period, compareWith].map((days) => server.get('/personal-records', { ...query, ...days })),
  );
  expect(answer.body).toEqual({
    ...(one!.body as object),
    compareWith: (other!.body as { period: unknown }).period,
  });
  return answer.body as { period: PeriodAnswer; compareWith: PeriodAnswer };
}

/** The heaviest weight of each period, or null for a period without records. */
async function heaviest(userId: string, period: Period, compareWith: Period) {
  const answer = await compare(userId, period, compareWith);
  return [answer.period, answer.compareWith].map(({ records }) => records?.maxWeight.value ?? null);
}

describe('two periods', () => {
  it('give the answer of the API contract', async () => {
    const logged = await server.log({
      userId: 'client-7',
      date: '2026-01-15',
      exerciseName: 'Bench Press',
      sets: [
        { reps: 8, weight: 225, unit: 'lb' },
        { reps: 3, weight: 110, unit: 'kg' },
      ],
    });
    const entryId = (logged.body as { entries: [{ id: number }] }).entries[0].id;
    const answer = await server.send(
      '/personal-records/comparison?userId=client-7&exerciseName=bench%20press' +
        '&from=2026-02-01&to=2026-02-28&compareFrom=2026-01-01&compareTo=2026-01-31',
    );
    const date = '2026-01-15';
    const set1 = {
      entryId,
      setNumber: 1,
      reps: 8,
      weight: 102.06,
      original: { weight: 225, unit: 'lb' },
    };
    const set2 = {
      entryId,
      setNumber: 2,
      reps: 3,
      weight: 110,
      original: { weight: 110, unit: 'kg' },
    };
    const unfinished = expect.any(Boolean) as boolean;
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      userId: 'client-7',
      exerciseName: 'bench press',
      unit: 'kg',
      period: { ...FEBRUARY, unfinished, records: null, message: NO_SET },
      compareWith: {
        ...JANUARY,
        unfinished,
        records: {
          maxWeight: { value: 110, date, sourceSet: set2 },
          maxVolume: { value: 816.47, date, sourceSet: set1 },
          estimated1RM: { value: 129.27, date, sourceSet: set1 },
        },
      },
    });
  });

  it('each give the same as a request for that period alone, in every unit', async () => {
    const user = randomUUID();
    await log(user, '2026-01-31', 100);
    await log(user, '2026-02-01', 90);
    for (const unit of ['kg', 'lb']) await compare(user, FEBRUARY, JANUARY, unit);
  });

  it('may be empty, one of them or both', async () => {
    const user = randomUUID();
    expect(await compare(user, FEBRUARY, JANUARY)).toMatchObject({
      period: { ...FEBRUARY, records: null, message: NO_SET },
      compareWith: { ...JANUARY, records: null, message: NO_SET },
    });
    await log(user, '2026-02-10', 90);
    const answer = await compare(user, FEBRUARY, JANUARY);
    expect(answer.period.records).not.toBeNull();
    expect(answer.period).not.toHaveProperty('message');
    expect(answer.compareWith).toMatchObject({ records: null, message: NO_SET });
  });

  it('may come in any order, overlap, be equal, and have different lengths', async () => {
    const user = randomUUID();
    await log(user, '2026-01-10', 100);
    await log(user, '2026-01-31', 120);
    await log(user, '2026-02-01', 110);
    const allYear = { from: '2026-01-01', to: '2026-12-31' };
    const oneDay = { from: '2026-01-10', to: '2026-01-10' };
    const overlap = { from: '2026-01-31', to: '2026-02-28' };
    expect(await heaviest(user, FEBRUARY, JANUARY)).toEqual([110, 120]);
    expect(await heaviest(user, JANUARY, FEBRUARY)).toEqual([120, 110]);
    expect(await heaviest(user, overlap, JANUARY)).toEqual([120, 120]);
    expect(await heaviest(user, JANUARY, JANUARY)).toEqual([120, 120]);
    expect(await heaviest(user, allYear, oneDay)).toEqual([120, 100]);
  });
});

describe('a wrong request', () => {
  const PATH = '/personal-records/comparison';
  const valid: Record<string, string> = {
    userId: 'a',
    exerciseName: 'squat',
    ...FEBRUARY,
    compareFrom: JANUARY.from,
    compareTo: JANUARY.to,
  };

  async function wrongFields(search: string) {
    const answer = await server.send(`${PATH}?${search}`);
    const { status, errors } = answer.body as { status: number; errors: { field: string }[] };
    expect(answer.status).toBe(400);
    expect(status).toBe(400);
    return errors.map(({ field }) => field);
  }

  it.each(Object.keys(valid))('gets 400 without %s', async (name) => {
    const query = Object.entries(valid).filter(([other]) => other !== name);
    expect(await wrongFields(new URLSearchParams(query).toString())).toEqual([name]);
  });

  it.each([...Object.keys(valid), 'unit'])('gets 400 for a repeated %s', async (name) => {
    const query = new URLSearchParams({ unit: 'kg', ...valid });
    query.append(name, query.get(name)!);
    expect(await wrongFields(query.toString())).toEqual([name]);
  });

  it.each<[string, Record<string, string>, string[]]>([
    ['a first period that ends before it starts', { to: '2026-01-31' }, ['to']],
    ['a second period that ends before it starts', { compareTo: '2025-12-31' }, ['compareTo']],
    ['a timestamp', { compareFrom: '2026-01-01T00:00:00Z' }, ['compareFrom']],
    ['a day not in the calendar', { compareTo: '2026-02-30' }, ['compareTo']],
    ['a day before 1900', { compareFrom: '1899-12-31' }, ['compareFrom']],
    ['a name of only spaces', { exerciseName: ' \u3000' }, ['exerciseName']],
    ['an unknown unit', { unit: 'stone' }, ['unit']],
    ['an unknown parameter', { compare: 'x' }, ['compare']],
    [
      'several errors',
      { userId: '', to: '2026-01-31', compareFrom: 'x', compareTo: '', unit: 'x', limit: '1' },
      ['limit', 'userId', 'to', 'compareFrom', 'compareTo', 'unit'],
    ],
  ])('gets 400 for %s', async (_, changes, fields) => {
    const query = new URLSearchParams({ ...valid, ...changes });
    expect(await wrongFields(query.toString())).toEqual(fields);
  });
});

it('a slow comparison is stopped after 1.5 seconds, and the log holds nothing a caller sent', async () => {
  const own = await Server.start(database.url);
  const secret = {
    userId: 'secret-client',
    exerciseName: 'Secret Lift',
    ...FEBRUARY,
    compareFrom: JANUARY.from,
    compareTo: JANUARY.to,
  };
  const path = '/personal-records/comparison';
  const client = await database.pool.connect();
  try {
    await client.query('begin; lock table sets in access exclusive mode');
    const start = performance.now();
    const slow = await own.get(path, secret);
    const ms = performance.now() - start;
    expect(slow.body).toEqual({
      type: 'about:blank',
      title: 'Service Unavailable',
      status: 503,
      detail: 'The read took too long.',
    });
    expect(slow.headers.get('retry-after')).toBeNull();
    expect(ms).toBeGreaterThan(1450);
    expect(ms).toBeLessThan(2400);
  } finally {
    await client.query('rollback');
    client.release();
  }
  expect((await own.get(path, secret)).status).toBe(200);
  expect((await own.get(path, { ...secret, unit: 'secret-unit' })).status).toBe(400);
  // After the process has stopped, everything it wrote has arrived.
  await own.stop();
  expect(own.requestLines()).toMatchObject([
    { path, status: 503, cause: 'The read went over its time limit.' },
    { path, status: 200 },
    { path, status: 400 },
  ]);
  expect(own.output).not.toMatch(/secret/i);
});
