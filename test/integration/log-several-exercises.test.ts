import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server, type Answer } from '../support/server.js';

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

const SET = { reps: 5, weight: 120, unit: 'kg' };
const SQUAT = { exerciseName: 'Squat', sets: [SET] };
const FACE_PULL = { exerciseName: 'Face Pull', sets: [{ reps: 15, weight: 20, unit: 'kg' }] };
const DEADLIFT = { exerciseName: 'Deadlift', sets: [SET, { reps: 3, weight: 315, unit: 'lb' }] };

function workout(entries: unknown = [SQUAT, FACE_PULL, DEADLIFT]) {
  return { userId: randomUUID(), date: '2026-01-16', entries };
}

function logSeveral(sent: unknown, key?: string): Promise<Answer> {
  return server.send('/workout-entries/bulk', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(key === undefined ? {} : { 'Idempotency-Key': key }),
    },
    body: JSON.stringify(sent),
  });
}

async function countEntries(userId: string): Promise<number> {
  const { rowCount } = await database.pool.query('select from entries where user_id = $1', [
    userId,
  ]);
  return rowCount!;
}

function ids(answer: Answer): number[] {
  return (answer.body as { entries: { id: number }[] }).entries.map(({ id }) => id);
}

function fields(answer: Answer): string[] {
  return (answer.body as { errors: { field: string }[] }).errors.map(({ field }) => field);
}

describe('a valid workout of several exercises', () => {
  it('gives the answer of the API contract', async () => {
    const answer = await logSeveral({
      userId: 'client-7',
      date: '2026-01-16',
      entries: [SQUAT, FACE_PULL],
    });
    expect(answer.status).toBe(201);
    expect(answer.body).toEqual({
      userId: 'client-7',
      unit: 'kg',
      entries: [
        {
          id: expect.any(Number) as number,
          date: '2026-01-16',
          exerciseName: 'Squat',
          muscleGroups: ['legs'],
          sets: [{ reps: 5, weight: 120, original: { weight: 120, unit: 'kg' } }],
        },
        {
          id: expect.any(Number) as number,
          date: '2026-01-16',
          exerciseName: 'Face Pull',
          muscleGroups: [],
          sets: [{ reps: 15, weight: 20, original: { weight: 20, unit: 'kg' } }],
        },
      ],
    });
    const [squat, facePull] = ids(answer);
    expect(squat).toBeLessThan(facePull!);
  });

  it('may have 30 exercises of 30 sets, each value at its limit', async () => {
    const names = Array.from({ length: 30 }, (_, index) => `${10 + index}${'🏋'.repeat(98)}`);
    const sent = workout(
      names.map((exerciseName, exercise) => ({
        exerciseName,
        sets: Array.from({ length: 30 }, (_, set) => ({
          reps: 10_000 - exercise,
          weight: 11_000.123 - set,
          unit: 'lb',
        })),
      })),
    );
    expect((await logSeveral(sent)).status).toBe(201);
    const { rows } = await database.pool.query(
      `select exercise_name as "exerciseName",
         json_agg(json_build_object('reps', reps, 'weight', weight, 'unit', unit)
           order by set_number) as sets
       from entries join sets on entry_id = id where entries.user_id = $1
       group by id order by id`,
      [sent.userId],
    );
    expect(rows).toEqual(sent.entries);
  });

  it('keeps an exercise that appears twice as two entries', async () => {
    const sent = workout([SQUAT, SQUAT]);
    const answer = await logSeveral(sent);
    expect(answer.status).toBe(201);
    expect(new Set(ids(answer)).size).toBe(2);
    expect(await countEntries(sent.userId)).toBe(2);
  });

  it('is shown in the history and counted for the records', async () => {
    const sent = workout();
    const logged = await logSeveral(sent);
    const { userId } = sent;
    const history = await server.get('/workout-entries', { userId });
    expect(history.body).toMatchObject({
      nextCursor: null,
      entries: [...(logged.body as { entries: unknown[] }).entries].reverse(),
    });
    const records = await server.get('/personal-records', { userId, exerciseName: 'deadlift' });
    expect(records.body).toMatchObject({
      period: {
        records: {
          maxWeight: { value: 142.88, sourceSet: { entryId: ids(logged)[2], setNumber: 2 } },
          maxVolume: { value: 600, sourceSet: { entryId: ids(logged)[2], setNumber: 1 } },
        },
      },
    });
  });
});

describe('a wrong workout is refused, and nothing is stored', () => {
  it.each<[string, Record<string, unknown>, string[]]>([
    [
      'one wrong exercise among three',
      { entries: [SQUAT, { ...FACE_PULL, sets: [] }, DEADLIFT] },
      ['entries[1].sets'],
    ],
    [
      'errors in several exercises',
      {
        date: null,
        entries: [
          { ...SQUAT, exerciseName: ' ' },
          { ...SQUAT, sets: [{ ...SET, unit: 'stone' }] },
          { ...SQUAT, sets: [SET, { ...SET, reps: -1, weight: -1 }] },
        ],
      },
      [
        'date',
        'entries[0].exerciseName',
        'entries[1].sets[0].unit',
        'entries[2].sets[1].reps',
        'entries[2].sets[1].weight',
      ],
    ],
    ['no exercises', { entries: [] }, ['entries']],
    ['31 exercises, which are not checked', { entries: Array(31).fill({}) }, ['entries']],
    ['an exercise that is not an object', { entries: [SQUAT, null] }, ['entries[1]']],
    ['an unknown field', { notes: 'x' }, ['notes']],
    ['`sets` at the top level', { sets: [SET] }, ['sets']],
    [
      'a day inside an exercise',
      { entries: [SQUAT, { ...SQUAT, date: '2026-01-16' }] },
      ['entries[1].date'],
    ],
  ])('%s', async (_, changes, expected) => {
    const sent = workout();
    const answer = await logSeveral({ ...sent, ...changes });
    expect(answer.status).toBe(400);
    expect(fields(answer)).toEqual(expected);
    expect(await countEntries(sent.userId)).toBe(0);
  });

  it('holds at most 100 errors of all exercises together', async () => {
    const answer = await logSeveral(workout(Array(4).fill({ ...SQUAT, sets: Array(30).fill({}) })));
    expect(fields(answer)).toHaveLength(100);
    expect(fields(answer).at(-1)).toBe('entries[1].sets[3].unit');
    expect(answer.body).toMatchObject({
      detail: 'More than 100 errors were found. The first 100 are listed.',
    });
  });
});

describe('a key', () => {
  it('marks a resend, which gets 200 and the same entries', async () => {
    const sent = workout();
    const first = await logSeveral(sent, 'key');
    const second = await logSeveral(sent, 'key');
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body).toEqual(first.body);
    expect(await countEntries(sent.userId)).toBe(3);
  });

  it.each<[string, unknown[]]>([
    ['one exercise more', [SQUAT, FACE_PULL, DEADLIFT, SQUAT]],
    ['one exercise fewer', [SQUAT, FACE_PULL]],
    ['another order', [SQUAT, DEADLIFT, FACE_PULL]],
    [
      'another set in the last exercise',
      [SQUAT, FACE_PULL, { ...DEADLIFT, sets: [SET, { reps: 3, weight: 316, unit: 'lb' }] }],
    ],
  ])('cannot be used again with %s', async (_, entries) => {
    const sent = workout();
    const first = await logSeveral(sent, 'key');
    const second = await logSeveral({ ...sent, entries }, 'key');
    expect(second.status).toBe(422);
    expect(second.body).toMatchObject({ entryIds: ids(first) });
    expect((await logSeveral(sent, 'key')).body).toEqual(first.body);
    expect(await countEntries(sent.userId)).toBe(3);
  });

  it('is shared with the endpoint for one exercise, and compared by content', async () => {
    const bulk = workout([SQUAT]);
    const { userId, date } = bulk;
    const single = { userId, date, ...SQUAT };

    const bulkFirst = await logSeveral(bulk, 'bulk first');
    const singleFirst = await server.log(single, 'single first');
    expect([bulkFirst.status, singleFirst.status]).toEqual([201, 201]);

    const sameSingle = await server.log(single, 'bulk first');
    const sameBulk = await logSeveral(bulk, 'single first');
    expect([sameSingle.status, sameBulk.status]).toEqual([200, 200]);
    expect(sameSingle.body).toEqual(bulkFirst.body);
    expect(sameBulk.body).toEqual(singleFirst.body);

    const otherSingle = await server.log({ ...single, ...DEADLIFT }, 'bulk first');
    const otherBulk = await logSeveral({ ...bulk, entries: [SQUAT, SQUAT] }, 'single first');
    expect([otherSingle.status, otherBulk.status]).toEqual([422, 422]);
    expect(otherSingle.body).toMatchObject({ entryIds: ids(bulkFirst) });
    expect(otherBulk.body).toMatchObject({ entryIds: ids(singleFirst) });
    expect(await countEntries(userId)).toBe(2);
  });
});
