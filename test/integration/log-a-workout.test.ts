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

const SET = { reps: 8, weight: 225, unit: 'lb' };
const EXAMPLE = {
  userId: 'client-7',
  date: '2026-01-15',
  exerciseName: 'Bench Press',
  sets: [SET, { reps: 3, weight: 110, unit: 'kg' }],
};

function workout(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...EXAMPLE, userId: randomUUID(), ...changes };
}

async function countEntries(userId?: unknown): Promise<number> {
  const { rows } = await database.pool.query<{ count: number }>(
    'select count(*)::int as count from entries where $1::text is null or user_id = $1',
    [userId ?? null],
  );
  return rows[0]!.count;
}

function ids(answer: Answer): number[] {
  return (answer.body as { entries: { id: number }[] }).entries.map(({ id }) => id);
}

describe('a valid workout', () => {
  it('gives the answer of the API contract', async () => {
    const answer = await server.log(EXAMPLE, '5f0c7f5e-2f0b-4f0e-9d4e-0a6c1c3f8b21');
    expect(answer.status).toBe(201);
    expect(answer.body).toEqual({
      userId: 'client-7',
      unit: 'kg',
      entries: [
        {
          id: expect.any(Number) as number,
          date: '2026-01-15',
          exerciseName: 'Bench Press',
          muscleGroups: ['chest'],
          sets: [
            { reps: 8, weight: 102.06, original: { weight: 225, unit: 'lb' } },
            { reps: 3, weight: 110, original: { weight: 110, unit: 'kg' } },
          ],
        },
      ],
    });
  });

  it('stores what was entered next to the exact kg, also for zero reps and zero weight', async () => {
    const sets = [SET, { reps: 0, weight: 120.5, unit: 'kg' }, { reps: 12, weight: 0, unit: 'lb' }];
    const answer = await server.log(workout({ exerciseName: ' Face  PULL ', sets }));
    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({
      entries: [{ exerciseName: ' Face  PULL ', muscleGroups: [] }],
    });
    const { rows } = await database.pool.query(
      `select set_number, exercise, training_day::text, reps, weight, unit, weight_kg
       from sets where entry_id = $1 order by set_number`,
      ids(answer),
    );
    const copied = { exercise: 'face pull', training_day: '2026-01-15' };
    expect(rows).toEqual([
      { set_number: 1, ...copied, reps: 8, weight: '225', unit: 'lb', weight_kg: '102.05828325' },
      { set_number: 2, ...copied, reps: 0, weight: '120.5', unit: 'kg', weight_kg: '120.5' },
      { set_number: 3, ...copied, reps: 12, weight: '0', unit: 'lb', weight_kg: '0' },
    ]);
  });

  it('may be at every limit', async () => {
    const heaviest = { reps: 10_000, weight: 5000, unit: 'kg' };
    const answer = await server.log(
      workout({
        userId: 'x'.repeat(100),
        exerciseName: '🏋'.repeat(100),
        date: '1900-01-01',
        sets: Array.from({ length: 30 }, () => heaviest),
      }),
      'k'.repeat(100),
    );
    expect(answer.status).toBe(201);
  });
});

describe('a wrong workout is refused, and nothing is stored', () => {
  const inSet = (change: Record<string, unknown>) => ({ sets: [{ ...SET, ...change }] });
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  it.each<[string, Record<string, unknown>, string]>([
    ['no userId', { userId: undefined }, 'userId'],
    ['a null userId', { userId: null }, 'userId'],
    ['a number as userId', { userId: 7 }, 'userId'],
    ['an empty userId', { userId: '' }, 'userId'],
    ['a too long userId', { userId: 'x'.repeat(101) }, 'userId'],
    ['NUL in userId', { userId: 'a\0' }, 'userId'],
    ['broken Unicode in userId', { userId: 'a\ud800' }, 'userId'],
    ['no date', { date: undefined }, 'date'],
    ['a null date', { date: null }, 'date'],
    ['a number as date', { date: 20260115 }, 'date'],
    ['a day that does not exist', { date: '2026-02-30' }, 'date'],
    ['a day in the future', { date: inDays(2) }, 'date'],
    ['a day before 1900', { date: '1899-12-31' }, 'date'],
    ['no name', { exerciseName: undefined }, 'exerciseName'],
    ['a null name', { exerciseName: null }, 'exerciseName'],
    ['a list as name', { exerciseName: ['Squat'] }, 'exerciseName'],
    ['an empty name', { exerciseName: '' }, 'exerciseName'],
    ['a name of only Unicode spaces', { exerciseName: ' \u00a0\u3000\u0085' }, 'exerciseName'],
    ['a too long name', { exerciseName: 'x'.repeat(101) }, 'exerciseName'],
    ['NUL in the name', { exerciseName: 'Squat\0' }, 'exerciseName'],
    ['broken Unicode in the name', { exerciseName: '\udc00' }, 'exerciseName'],
    ['no sets', { sets: undefined }, 'sets'],
    ['null sets', { sets: null }, 'sets'],
    ['an object as sets', { sets: SET }, 'sets'],
    ['empty sets', { sets: [] }, 'sets'],
    ['31 sets', { sets: Array.from({ length: 31 }, () => SET) }, 'sets'],
    ['a set that is not an object', { sets: [SET, null] }, 'sets[1]'],
    ['no reps', inSet({ reps: undefined }), 'sets[0].reps'],
    ['null reps', inSet({ reps: null }), 'sets[0].reps'],
    ['text as reps', inSet({ reps: '8' }), 'sets[0].reps'],
    ['negative reps', inSet({ reps: -1 }), 'sets[0].reps'],
    ['half a rep', inSet({ reps: 7.5 }), 'sets[0].reps'],
    ['too many reps', inSet({ reps: 10_001 }), 'sets[0].reps'],
    ['no weight', inSet({ weight: undefined }), 'sets[0].weight'],
    ['null weight', inSet({ weight: null }), 'sets[0].weight'],
    ['text as weight', inSet({ weight: '100' }), 'sets[0].weight'],
    ['negative weight', inSet({ weight: -0.5 }), 'sets[0].weight'],
    ['1e-7', inSet({ weight: 1e-7 }), 'sets[0].weight'],
    ['4 decimals', inSet({ weight: 100.1234 }), 'sets[0].weight'],
    ['over 5,000 kg', inSet({ weight: 5000.001, unit: 'kg' }), 'sets[0].weight'],
    ['over 5,000 kg in lb', inSet({ weight: 11_023.114 }), 'sets[0].weight'],
    ['no unit', inSet({ unit: undefined }), 'sets[0].unit'],
    ['a null unit', inSet({ unit: null }), 'sets[0].unit'],
    ['an unknown unit', inSet({ unit: 'stone' }), 'sets[0].unit'],
    ['a unit in upper case', inSet({ unit: 'KG' }), 'sets[0].unit'],
    ['an unknown field', { notes: 'x' }, 'notes'],
    ['an unknown field in a set', inSet({ rpe: 9 }), 'sets[0].rpe'],
  ])('%s', async (_, changes, field) => {
    const before = await countEntries();
    const answer = await server.log(workout(changes));
    expect(answer.status).toBe(400);
    expect(answer.headers.get('content-type')).toContain('application/problem+json');
    expect(answer.body).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: '1 error was found.',
      errors: [{ field, message: expect.any(String) as string }],
    });
    expect(await countEntries()).toBe(before);
  });

  it('a number too large for JavaScript', async () => {
    const body = JSON.stringify(workout()).replace('225', '1e999');
    expect((await server.log(body)).body).toMatchObject({
      status: 400,
      errors: [{ field: 'sets[0].weight' }],
    });
  });

  it.each([
    ['weight', '100.00000000000000000001'],
    ['weight', '5000.00000000000000001'],
    ['weight', '1e-400'],
    ['weight', '-1e-400'],
    ['weight', '1e-99999999999999999999'],
    ['reps', '9999.99999999999999999'],
    ['reps', '5.00000000000000000001'],
  ])('%s of %s, which JavaScript would round to a valid number', async (field, number) => {
    const sent = workout({ sets: [{ reps: 5, weight: 100, unit: 'kg' }] });
    const before = await countEntries();
    const body = JSON.stringify(sent).replace(
      new RegExp(`"${field}":\\d+`),
      `"${field}":${number}`,
    );
    expect((await server.log(body)).body).toMatchObject({
      status: 400,
      detail: '1 error was found.',
      errors: [{ field: `sets[0].${field}` }],
    });
    expect(await countEntries()).toBe(before);
  });

  it('but not a number that is only written in another way', async () => {
    const body = JSON.stringify(workout({ sets: [{ reps: 5, weight: 100, unit: 'kg' }] }));
    for (const [written, weight] of [
      ['100.0', 100],
      ['1e2', 100],
      ['1.0050E+2', 100.5],
      ['100.50000000000000000000', 100.5],
      ['-0', 0],
      ['0e5', 0],
    ] as const) {
      const answer = await server.log(body.replace('"weight":100', `"weight":${written}`));
      expect(answer.body).toMatchObject({ entries: [{ sets: [{ original: { weight } }] }] });
    }
  });

  it('a timestamp as date, with the fixed advice', async () => {
    for (const date of ['2026-01-15T10:00:00Z', '2026-01-14T23:30:00+07:00', '2026-01-15T10:00']) {
      const answer = await server.log(workout({ date }));
      expect(answer.body).toMatchObject({
        status: 400,
        errors: [
          {
            field: 'date',
            message:
              '`date` must be the day the client trained, as YYYY-MM-DD, for example "2026-01-15". ' +
              'Use the date where the client was. Do not cut it from a UTC timestamp.',
          },
        ],
      });
    }
  });

  it('lists every error with its place', async () => {
    const answer = await server.log(
      { date: null, exerciseName: ' ', sets: [SET, { reps: -1, weight: -1 }], extra: 1 },
      'k'.repeat(101),
    );
    const { detail, errors } = answer.body as { detail: string; errors: { field: string }[] };
    expect(detail).toBe('8 errors were found.');
    expect(errors.map(({ field }) => field).sort()).toEqual([
      'Idempotency-Key',
      'date',
      'exerciseName',
      'extra',
      'sets[1].reps',
      'sets[1].unit',
      'sets[1].weight',
      'userId',
    ]);
  });

  it('a parameter in the URL, which is never known here', async () => {
    const sent = workout();
    const answer = await server.send('/workout-entries?userId=other', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sent),
    });
    expect(answer.body).toMatchObject({
      status: 400,
      errors: [{ field: 'userId', message: 'This parameter is not known.' }],
    });
    expect(await countEntries(sent.userId)).toBe(0);
  });

  it('holds at most 100 errors, and says that there are more', async () => {
    const badSet = { a: 1, b: 1, c: 1, d: 1 };
    const answer = await server.log(workout({ sets: Array.from({ length: 30 }, () => badSet) }));
    const { detail, errors } = answer.body as { detail: string; errors: unknown[] };
    expect(errors).toHaveLength(100);
    expect(detail).toBe('More than 100 errors were found. The first 100 are listed.');
  });

  it('does not check the items of a list that is too long', async () => {
    const answer = await server.log(workout({ sets: Array.from({ length: 5000 }, () => ({})) }));
    expect(answer.body).toMatchObject({
      detail: '1 error was found.',
      errors: [{ field: 'sets' }],
    });
  });
});

describe('a body that cannot be read', () => {
  const post = (body: BodyInit | null, type?: string) =>
    server.send('/workout-entries', {
      method: 'POST',
      headers: type === undefined ? {} : { 'Content-Type': type },
      body,
    });

  it.each(['{', '', '[]', 'null', '"text"', '7', '{"userId":"a"} x'])(
    'gets 400 without a list of errors: %s',
    async (body) => {
      const answer = await post(Buffer.from(body), 'application/json');
      expect(answer.body).toEqual({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'The body must be a JSON object.',
      });
    },
  );

  it('gets 400 with its own message if it is nested too deeply', async () => {
    const nested = (levels: number) => '{"a":'.repeat(levels) + '1' + '}'.repeat(levels);
    const answer = await post(nested(17_000), 'application/json');
    expect(answer.body).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'The body is nested too deeply.',
    });
    expect((await post(nested(100), 'application/json')).body).toMatchObject({
      status: 400,
      detail: '5 errors were found.',
    });
  });

  it('gets 400 if its bytes are not UTF-8, instead of repairing them', async () => {
    const body = Buffer.from(JSON.stringify(workout({ userId: 'client-\xff' })), 'latin1');
    expect(await post(body, 'application/json')).toMatchObject({ status: 400 });
  });

  it('gets 413 over 100 KB, and is accepted at 100 KB', async () => {
    const atLimit = JSON.stringify(workout()).padEnd(100 * 1024, ' ');
    expect(await post(atLimit, 'application/json')).toMatchObject({ status: 201 });
    const answer = await post(atLimit + ' ', 'application/json');
    expect(answer.body).toEqual({
      type: 'about:blank',
      title: 'Payload Too Large',
      status: 413,
      detail: 'The body is too large.',
    });
  });

  it('gets 415 with another Content-Type, or none', async () => {
    const body = Buffer.from(JSON.stringify(workout()));
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', undefined]) {
      expect((await post(body, type)).body).toMatchObject({
        title: 'Unsupported Media Type',
        status: 415,
      });
    }
    expect(await post(null)).toMatchObject({ status: 415 });
    expect(await post(body, 'Application/JSON; charset=utf-8')).toMatchObject({ status: 201 });
  });
});

describe('a body with a wrong Content-Encoding', () => {
  it('gets 415 with a message about the encoding', async () => {
    const answer = await server.send('/workout-entries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'foo' },
      body: JSON.stringify(workout()),
    });
    expect(answer.body).toEqual({
      type: 'about:blank',
      title: 'Unsupported Media Type',
      status: 415,
      detail: 'This `Content-Encoding` is not supported. Send the body without one.',
    });
  });
});

describe('a key', () => {
  it.each([
    ['a', 'b'],
    ['a', 'a'],
    ['', ''],
  ])('may not be sent twice: %j and %j', async (first, second) => {
    const sent = workout();
    const answer = await server.logWithKeys(sent, [first, second]);
    expect(answer.body).toMatchObject({
      status: 400,
      detail: '1 error was found.',
      errors: [{ field: 'Idempotency-Key', message: '`Idempotency-Key` must be sent only once.' }],
    });
    expect(await countEntries(sent.userId)).toBe(0);
  });

  it('has 1 to 100 characters', async () => {
    for (const key of ['', 'k'.repeat(101)]) {
      const sent = workout();
      expect((await server.log(sent, key)).body).toMatchObject({
        status: 400,
        errors: [{ field: 'Idempotency-Key' }],
      });
      expect(await countEntries(sent.userId)).toBe(0);
    }
  });

  it('marks a resend, which gets 200 and the same entries', async () => {
    const sent = workout();
    const first = await server.log(sent, 'key');
    const second = await server.log(sent, 'key');
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body).toEqual(first.body);
    expect(await countEntries(sent.userId)).toBe(1);
  });

  it('accepts the same content written in another way', async () => {
    const sent = workout({ sets: [{ reps: 5, weight: 0, unit: 'kg' }, SET] });
    const first = await server.log(sent, 'key');
    const again = {
      exerciseName: ' BENCH\tpress ',
      sets: [{ reps: 5, weight: 0, unit: 'lb' }, SET],
    };
    const second = await server.log({ ...sent, ...again }, 'key');
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
  });

  it('belongs to one client, and is compared exactly', async () => {
    const [one, two] = [workout(), workout()];
    expect((await server.log(one, 'key')).status).toBe(201);
    expect((await server.log(two, 'key')).status).toBe(201);
    expect((await server.log(one, 'KEY')).status).toBe(201);
  });

  it.each<[string, Record<string, unknown>]>([
    ['weight', { sets: [{ ...SET, weight: 225.001 }, EXAMPLE.sets[1]] }],
    ['unit', { sets: [{ ...SET, unit: 'kg' }, EXAMPLE.sets[1]] }],
    ['rep', { sets: [SET, { ...EXAMPLE.sets[1], reps: 4 }] }],
    ['date', { date: '2026-01-16' }],
    ['name', { exerciseName: 'Bench Presses' }],
    ['order of the sets', { sets: [...EXAMPLE.sets].reverse() }],
    ['number of sets, one fewer', { sets: [SET] }],
    ['number of sets, one more', { sets: [...EXAMPLE.sets, SET] }],
  ])('cannot be used again with another %s', async (_, changes) => {
    const sent = workout();
    const first = await server.log(sent, 'key');
    const second = await server.log({ ...sent, ...changes }, 'key');
    expect(second.status).toBe(422);
    expect(second.body).toEqual({
      type: 'about:blank',
      title: 'Unprocessable Entity',
      status: 422,
      detail:
        'This key was already used for a workout with other content. Nothing was changed. ' +
        'A new key adds another workout, and does not correct the first one.',
      entryIds: ids(first),
    });
    expect((await server.log(sent, 'key')).body).toEqual(first.body);
    expect(await countEntries(sent.userId)).toBe(1);
  });

  it('stays free after a refused request', async () => {
    const sent = workout();
    expect((await server.log({ ...sent, date: null }, 'key')).status).toBe(400);
    expect((await server.log(sent, 'key')).status).toBe(201);
  });
});

describe('requests at the same time', () => {
  it('are all kept if they are different workouts', async () => {
    const sent = workout();
    const answers = await Promise.all(Array.from({ length: 100 }, () => server.log(sent)));
    expect(answers.map(({ status }) => status)).toEqual(Array(100).fill(201));
    expect(new Set(answers.flatMap(ids)).size).toBe(100);
    expect(await countEntries(sent.userId)).toBe(100);
  });

  it('are kept once if they are copies with one key', async () => {
    const sent = workout();
    const answers = await Promise.all(Array.from({ length: 10 }, () => server.log(sent, 'key')));
    expect(answers.map(({ status }) => status).sort()).toEqual([
      ...Array<number>(9).fill(200),
      201,
    ]);
    expect(new Set(answers.flatMap(ids)).size).toBe(1);
    expect(await countEntries(sent.userId)).toBe(1);
  });
});

describe('a failure after the first insert', () => {
  it('stores nothing, and shows no internal details', async () => {
    await database.pool.query(`
      create function refuse_set() returns trigger language plpgsql as
        $$ begin raise exception 'internal detail'; end $$;
      create trigger refuse_set before insert on sets for each row
        when (new.reps = 666) execute function refuse_set()`);
    const sent = workout({ sets: [SET, { ...SET, reps: 666 }] });
    const answer = await server.log(sent, 'key');
    expect(answer.body).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      detail: 'The server failed unexpectedly.',
    });
    expect(await countEntries(sent.userId)).toBe(0);
    expect((await server.log({ ...sent, sets: [SET] }, 'key')).status).toBe(201);
  });
});

describe('any other path', () => {
  it.each([
    ['GET', '/'],
    ['GET', '/nothing'],
    ['POST', '/nothing'],
    ['DELETE', '/workout-entries'],
  ])('%s %s gets 404', async (method, path) => {
    const answer = await server.send(path, { method });
    expect(answer.headers.get('content-type')).toContain('application/problem+json');
    expect(answer.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: 'There is nothing at this address.',
    });
  });
});
