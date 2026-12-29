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

type SentSet = [reps: number, weight: number, unit?: 'kg' | 'lb'];
interface Source {
  value: number;
  date: string;
  sourceSet: { entryId: number; setNumber: number };
}
interface RecordsAnswer {
  period: {
    from: string | null;
    to: string | null;
    unfinished: boolean | null;
    message?: string;
    records: { maxWeight: Source; maxVolume: Source; estimated1RM: Source } | null;
  };
}

async function log(userId: string, date: string, sets: SentSet[], exerciseName = 'Squat') {
  const answer = await server.log({
    userId,
    date,
    exerciseName,
    sets: sets.map(([reps, weight, unit = 'kg']) => ({ reps, weight, unit })),
  });
  expect(answer.status).toBe(201);
  return (answer.body as { entries: [{ id: number }] }).entries[0].id;
}

async function read(userId: string, query: Record<string, string> = {}) {
  const answer = await server.get('/personal-records', {
    userId,
    exerciseName: 'squat',
    ...query,
  });
  expect(answer.status).toBe(200);
  return answer.body as RecordsAnswer;
}

/** The source set of each record, as "entry/set". */
async function sources(userId: string, query: Record<string, string> = {}) {
  const { records } = (await read(userId, query)).period;
  const source = ({ sourceSet }: Source) => `${sourceSet.entryId}/${sourceSet.setNumber}`;
  return records && [records.maxWeight, records.maxVolume, records.estimated1RM].map(source);
}

describe('the records of a period', () => {
  it('give the answer of the API contract', async () => {
    const id = await log(
      'client-7',
      '2026-01-15',
      [
        [8, 225, 'lb'],
        [3, 110],
      ],
      'Bench Press',
    );
    const answer = await server.send(
      '/personal-records?userId=client-7&exerciseName=bench%20press&from=2026-01-01&to=2026-01-31',
    );
    const date = '2026-01-15';
    const set1 = {
      entryId: id,
      setNumber: 1,
      reps: 8,
      weight: 102.06,
      original: { weight: 225, unit: 'lb' },
    };
    const set2 = {
      entryId: id,
      setNumber: 2,
      reps: 3,
      weight: 110,
      original: { weight: 110, unit: 'kg' },
    };
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      userId: 'client-7',
      exerciseName: 'bench press',
      unit: 'kg',
      period: {
        from: '2026-01-01',
        to: '2026-01-31',
        unfinished: false,
        records: {
          maxWeight: { value: 110, date, sourceSet: set2 },
          maxVolume: { value: 816.47, date, sourceSet: set1 },
          estimated1RM: { value: 129.27, date, sourceSet: set1 },
        },
      },
    });
  });

  it('can come from three different sets', async () => {
    const user = randomUUID();
    const first = await log(user, '2026-01-10', [
      [1, 120],
      [20, 60],
    ]);
    const second = await log(user, '2026-01-12', [[5, 110]]);
    expect(await sources(user)).toEqual([`${first}/1`, `${first}/2`, `${second}/1`]);
    expect((await read(user)).period.records).toMatchObject({
      maxWeight: { value: 120, date: '2026-01-10' },
      maxVolume: { value: 1200, date: '2026-01-10' },
      estimated1RM: { value: 128.33, date: '2026-01-12' },
    });
  });

  it('count both borders, and only those days', async () => {
    const user = randomUUID();
    await log(user, '2026-01-31', [[5, 200]]);
    const first = await log(user, '2026-02-01', [[5, 100]]);
    const last = await log(user, '2026-02-28', [[5, 150]]);
    await log(user, '2026-03-01', [[5, 200]]);
    const period = (from: string, to: string) => sources(user, { from, to });
    expect(await period('2026-02-01', '2026-02-28')).toEqual(Array(3).fill(`${last}/1`));
    expect(await period('2026-02-01', '2026-02-27')).toEqual(Array(3).fill(`${first}/1`));
    expect(await period('2026-02-02', '2026-02-27')).toBeNull();
  });

  it('are those of one client and one exercise, whatever the spelling', async () => {
    const user = randomUUID();
    const id = await log(user, '2026-01-01', [[5, 100]], ' SQUAT ');
    await log(user, '2026-01-01', [[5, 300]], 'Front Squat');
    await log(randomUUID(), '2026-01-01', [[5, 300]]);
    expect(await sources(user, { exerciseName: '\u00a0squat' })).toEqual(Array(3).fill(`${id}/1`));
  });

  it('come from the same sets in every unit', async () => {
    const user = randomUUID();
    // 225 lb is 102.05828325 kg, so both weights are 102.06 kg after rounding.
    await log(user, '2026-01-01', [[5, 102.058]]);
    const id = await log(user, '2026-01-02', [[5, 225, 'lb']]);
    for (const unit of ['kg', 'lb']) {
      expect(await sources(user, { unit })).toEqual(Array(3).fill(`${id}/1`));
    }
    expect(await read(user, { unit: 'lb' })).toMatchObject({
      unit: 'lb',
      period: {
        records: {
          maxWeight: {
            value: 225,
            sourceSet: { weight: 225, original: { weight: 225, unit: 'lb' } },
          },
          maxVolume: { value: 1125 },
          estimated1RM: { value: 262.5 },
        },
      },
    });
  });
});

describe('a set with zero reps', () => {
  it('never holds a record', async () => {
    const user = randomUUID();
    const id = await log(user, '2026-01-01', [
      [0, 300],
      [1, 0],
    ]);
    expect(await sources(user)).toEqual(Array(3).fill(`${id}/2`));
  });

  it('leaves the records empty if there is no other set, which is not an error', async () => {
    const user = randomUUID();
    await log(user, '2026-01-01', [[0, 300]]);
    expect(await read(user, { from: '2026-01-01', to: '2026-01-31' })).toEqual({
      userId: user,
      exerciseName: 'squat',
      unit: 'kg',
      period: {
        from: '2026-01-01',
        to: '2026-01-31',
        unfinished: false,
        records: null,
        message: 'No set with at least one rep was logged for this exercise in this period.',
      },
    });
    expect((await read(randomUUID())).period).toEqual({
      from: null,
      to: null,
      unfinished: null,
      records: null,
      message: 'No set with at least one rep was logged for this exercise.',
    });
  });
});

describe('equal sets', () => {
  it('give the record to the earliest day, then the entry logged first, then the first set', async () => {
    const user = randomUUID();
    const later = await log(user, '2026-01-20', [
      [5, 100],
      [5, 100],
    ]);
    expect(await sources(user)).toEqual(Array(3).fill(`${later}/1`));
    await log(user, '2026-01-20', [[5, 100]]);
    expect(await sources(user)).toEqual(Array(3).fill(`${later}/1`));
    const late = await log(user, '2026-01-19', [[5, 100]]);
    expect(await sources(user)).toEqual(Array(3).fill(`${late}/1`));
  });

  it('of one day give it to the entry logged first, also if a later one has it in an earlier set', async () => {
    const user = randomUUID();
    const first = await log(user, '2026-01-20', [
      [1, 10],
      [5, 100],
    ]);
    await log(user, '2026-01-20', [
      [5, 100],
      [1, 10],
    ]);
    expect(await sources(user)).toEqual(Array(3).fill(`${first}/2`));
  });

  it('of one entry give it to the first set, also if the database stored a later one before it', async () => {
    const user = randomUUID();
    const { rows } = await database.pool.query<{ id: string }>(
      `insert into entries (user_id, exercise_name, exercise, training_day, position)
       values ($1, 'Squat', 'squat', '2026-01-20', 1) returning id`,
      [user],
    );
    const id = rows[0]!.id;
    for (const setNumber of [3, 2, 1]) {
      await database.pool.query(
        `insert into sets
           (entry_id, set_number, user_id, exercise, training_day, reps, weight, unit, weight_kg)
         values ($1, $2, $3, 'squat', '2026-01-20', 5, 100, 'kg', 100)`,
        [id, setNumber, user],
      );
    }
    expect(await sources(user)).toEqual(Array(3).fill(`${id}/1`));
  });

  // Each pair is logged in both orders. A rounding error favours one of the two sets, so in one of
  // the orders the later set would win.
  it.each<[string, number, SentSet, SentSet]>([
    ['estimates', 2, [20, 30], [10, 37.5]],
    ['volumes', 1, [8, 225, 'lb'], [12, 150, 'lb']],
  ])('are compared without rounding: %s', async (_, record, one, other) => {
    for (const [earlier, later] of [
      [one, other],
      [other, one],
    ] as const) {
      const user = randomUUID();
      const id = await log(user, '2026-01-01', [earlier]);
      await log(user, '2026-01-02', [later]);
      expect((await sources(user))?.[record]).toBe(`${id}/1`);
    }
  });
});

describe('an unfinished period', () => {
  it('is marked, and may end in the future', async () => {
    const user = randomUUID();
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const unfinished = async (to: string) =>
      (await read(user, { from: '2026-01-01', to })).period.unfinished;
    expect(await unfinished(day(-2))).toBe(false);
    expect(await unfinished(day(0))).toBe(true);
    expect(await unfinished('2999-12-31')).toBe(true);
  });
});

describe('a wrong request', () => {
  const valid = { userId: 'a', exerciseName: 'squat' };

  it.each<[string, Record<string, string>, string[]]>([
    ['no userId', { exerciseName: 'squat' }, ['userId']],
    ['an empty userId', { ...valid, userId: '' }, ['userId']],
    ['no exerciseName', { userId: 'a' }, ['exerciseName']],
    ['a name of only spaces', { ...valid, exerciseName: ' \u3000' }, ['exerciseName']],
    ['only from', { ...valid, from: '2026-01-01' }, ['to']],
    ['only to', { ...valid, to: '2026-01-01' }, ['from']],
    ['to before from', { ...valid, from: '2026-02-01', to: '2026-01-31' }, ['to']],
    ['a timestamp', { ...valid, from: '2026-01-01T00:00:00Z', to: '2026-01-31' }, ['from']],
    ['a day not in the calendar', { ...valid, from: '2026-01-01', to: '2026-02-30' }, ['to']],
    ['a day before 1900', { ...valid, from: '1899-12-31', to: '2026-01-01' }, ['from']],
    ['empty days', { ...valid, from: '', to: '' }, ['from', 'to']],
    ['an unknown unit', { ...valid, unit: 'ton' }, ['unit']],
    ['an unknown parameter', { ...valid, exercise: 'x' }, ['exercise']],
    ['several errors', { from: 'x', unit: 'x' }, ['userId', 'exerciseName', 'from', 'to', 'unit']],
  ])('gets 400 for %s', async (_, query, fields) => {
    const answer = await server.get('/personal-records', query);
    const { status, errors } = answer.body as { status: number; errors: { field: string }[] };
    expect(status).toBe(400);
    expect(errors.map(({ field }) => field)).toEqual(fields);
  });

  it.each(['userId=b', 'exerciseName=squat', 'unit=kg&unit=kg'])(
    'gets 400 for a repeated parameter: %s',
    async (repeated) => {
      const answer = await server.send(`/personal-records?userId=a&exerciseName=squat&${repeated}`);
      const field = repeated.split('=')[0]!;
      expect(answer.body).toMatchObject({
        status: 400,
        errors: [{ field, message: `\`${field}\` must be sent only once.` }],
      });
    },
  );

  it('gets 400 for broken percent-encoding', async () => {
    const answer = await server.send('/personal-records?userId=%FF&exerciseName=squat');
    expect(answer.body).toMatchObject({
      status: 400,
      detail: 'The query is not percent-encoded correctly.',
    });
  });
});
