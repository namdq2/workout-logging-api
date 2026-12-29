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

type Query = Record<string, string>;
interface HistoryAnswer {
  userId: string;
  unit: string;
  nextCursor: string | null;
  message?: string;
  entries: {
    id: number;
    date: string;
    exerciseName: string;
    muscleGroups: string[];
    sets: { reps: number; weight: number; original: { weight: number; unit: string } }[];
  }[];
}

async function log(
  userId: string,
  date: string,
  exerciseName = 'Squat',
  sets: object[] = [{ reps: 5, weight: 100, unit: 'kg' }],
): Promise<number> {
  const answer = await server.log({ userId, date, exerciseName, sets });
  expect(answer.status).toBe(201);
  return (answer.body as { entries: [{ id: number }] }).entries[0].id;
}

async function read(userId: string, query: Query = {}): Promise<HistoryAnswer> {
  const answer = await server.get('/workout-entries', { userId, ...query });
  expect(answer.status).toBe(200);
  return answer.body as HistoryAnswer;
}

const idsOf = ({ entries }: HistoryAnswer) => entries.map(({ id }) => id);
const ids = async (userId: string, query?: Query) => idsOf(await read(userId, query));
const names = async (userId: string, query?: Query) =>
  (await read(userId, query)).entries.map(({ exerciseName }) => exerciseName);

/** Reads from a cursor to the end, and returns the ids of each page. */
async function readPages(userId: string, query: Query, cursor: string | null = null) {
  const pages: number[][] = [];
  do {
    const page = await read(userId, { ...query, ...(cursor === null ? {} : { cursor }) });
    pages.push(idsOf(page));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return pages;
}

async function errorsOf(query: Query | string) {
  const answer =
    typeof query === 'string'
      ? await server.send(`/workout-entries?${query}`)
      : await server.get('/workout-entries', query);
  const { status, errors } = answer.body as {
    status: number;
    errors: { field: string; message: string }[];
  };
  expect(status).toBe(400);
  return errors;
}

describe('the history', () => {
  it('gives the answer of the API contract', async () => {
    const id = await log('client-7', '2026-01-15', 'Bench Press', [
      { reps: 8, weight: 225, unit: 'lb' },
      { reps: 3, weight: 110, unit: 'kg' },
    ]);
    const answer = await server.send('/workout-entries?userId=client-7&exerciseName=bench&unit=lb');
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      userId: 'client-7',
      unit: 'lb',
      nextCursor: null,
      entries: [
        {
          id,
          date: '2026-01-15',
          exerciseName: 'Bench Press',
          muscleGroups: ['chest'],
          sets: [
            { reps: 8, weight: 225, original: { weight: 225, unit: 'lb' } },
            { reps: 3, weight: 242.51, original: { weight: 110, unit: 'kg' } },
          ],
        },
      ],
    });
  });

  it('shows the newest day first, then the highest id, with the sets in the order sent', async () => {
    const user = randomUUID();
    const reps = [9, 1, 5, 30, 2, 7, 3, 8, 4, 6, 12, 11];
    const sets = reps.map((count) => ({ reps: count, weight: 100 - count, unit: 'kg' }));
    const middle = await log(user, '2026-01-15', 'Squat', sets);
    const newest = await log(user, '2026-01-16');
    const oldest = await log(user, '2025-12-31');
    const secondOfDay = await log(user, '2026-01-15', 'Row', sets);
    const history = await read(user);
    expect(idsOf(history)).toEqual([newest, secondOfDay, middle, oldest]);
    expect(history.entries[1]!.sets.map((set) => set.reps)).toEqual(reps);
    expect(history.entries[2]!.sets.map((set) => set.reps)).toEqual(reps);
  });

  it('shows kg by default, rounds to 2 decimals, and keeps the original weight', async () => {
    const user = randomUUID();
    await log(user, '2026-01-15', 'Squat', [
      { reps: 0, weight: 22.125, unit: 'kg' },
      { reps: 1, weight: 225.125, unit: 'lb' },
    ]);
    const weights = async (query?: Query) => {
      const { unit, entries } = await read(user, query);
      return [unit, ...entries[0]!.sets.map(({ weight, original }) => [weight, original])];
    };
    const kg = { weight: 22.125, unit: 'kg' };
    const lb = { weight: 225.125, unit: 'lb' };
    expect(await weights()).toEqual(['kg', [22.125, kg], [102.11, lb]]);
    expect(await weights({ unit: 'lb' })).toEqual(['lb', [48.78, kg], [225.125, lb]]);
  });

  it('is that of one client', async () => {
    const [user, other] = [randomUUID(), randomUUID()];
    const id = await log(user, '2026-01-15');
    await log(other, '2026-01-15');
    expect(await ids(user)).toEqual([id]);
    expect(await ids(user.toUpperCase())).toEqual([]);
  });

  it('is empty with a message if nothing matches', async () => {
    const user = randomUUID();
    const empty = {
      userId: user,
      unit: 'kg',
      nextCursor: null,
      entries: [],
      message: 'No entry was found for this client and these filters.',
    };
    expect(await read(user)).toEqual(empty);
    await log(user, '2026-01-15');
    expect(await read(user, { exerciseName: 'row' })).toEqual(empty);
    expect(await read(user)).not.toHaveProperty('message');
  });
});

describe('the filter by name', () => {
  it('finds any part, in any case, normalised like a stored name', async () => {
    const user = randomUUID();
    const stored = ' Incline\u00a0 D\u00e9velopp\u00e9 ';
    await log(user, '2026-01-15', stored);
    await log(user, '2026-01-15', 'Squat');
    for (const part of ['incline', 'LINE', 'e d', ' E \t D ', 'DE\u0301VELOPPE\u0301', '\u00c9']) {
      expect(await names(user, { exerciseName: part }), part).toEqual([stored]);
    }
    for (const part of ['inclined', 'developpe', 'incline-d']) {
      expect(await names(user, { exerciseName: part }), part).toEqual([]);
    }
  });

  it.each(['%', '_', '\\'])('takes %s as an ordinary character', async (character) => {
    const user = randomUUID();
    const name = `a${character}b`;
    await log(user, '2026-01-15', name);
    await log(user, '2026-01-15', 'axb');
    expect(await names(user, { exerciseName: character })).toEqual([name]);
    expect(await names(user, { exerciseName: name })).toEqual([name]);
    expect(await names(user, { exerciseName: `${character}${character}` })).toEqual([]);
  });
});

describe('the filter by day', () => {
  it('includes both days, and each may be sent alone or be in the future', async () => {
    const user = randomUUID();
    const days = ['2026-01-31', '2026-02-01', '2026-02-28', '2026-03-01'];
    for (const day of days) await log(user, day);
    const found = async (query: Query) =>
      (await read(user, query)).entries.map(({ date }) => date).reverse();
    expect(await found({ from: '2026-02-01', to: '2026-02-28' })).toEqual(days.slice(1, 3));
    expect(await found({ from: '2026-02-01', to: '2026-02-01' })).toEqual(days.slice(1, 2));
    expect(await found({ from: '2026-02-01' })).toEqual(days.slice(1));
    expect(await found({ to: '2026-02-28' })).toEqual(days.slice(0, 3));
    expect(await found({ to: '2999-12-31' })).toEqual(days);
    expect(await found({ from: '2999-12-31' })).toEqual([]);
  });
});

describe('the filter by muscle group', () => {
  it('finds every exercise of the group, whatever the spelling', async () => {
    const user = randomUUID();
    for (const name of ['Squat', 'bench  PRESS', 'Push-Up', 'Face Pull']) {
      await log(user, '2026-01-15', name);
    }
    expect(await names(user, { muscleGroup: 'chest' })).toEqual(['Push-Up', 'bench  PRESS']);
    expect(await names(user, { muscleGroup: 'triceps' })).toEqual(['Push-Up']);
    expect(await names(user, { muscleGroup: 'calves' })).toEqual([]);
    const { entries } = await read(user);
    expect(entries.map(({ muscleGroups }) => muscleGroups)).toEqual([
      [],
      ['chest', 'triceps'],
      ['chest'],
      ['legs'],
    ]);
  });

  it('never finds an exercise without a group', async () => {
    const user = randomUUID();
    await log(user, '2026-01-15', 'Face Pull');
    const groups = 'back, biceps, calves, chest, core, glutes, legs, shoulders, triceps'.split(
      ', ',
    );
    for (const muscleGroup of groups) expect(await ids(user, { muscleGroup })).toEqual([]);
  });

  it('must be in the file, and otherwise the answer lists the groups', async () => {
    expect(await errorsOf({ userId: 'a', muscleGroup: 'arms' })).toEqual([
      {
        field: 'muscleGroup',
        message:
          '`muscleGroup` must be back, biceps, calves, chest, core, glutes, legs, shoulders, or triceps.',
      },
    ]);
  });
});

it('all filters must match together', async () => {
  const user = randomUUID();
  const match = await log(user, '2026-01-15', 'Incline Bench Press');
  await log(user, '2026-01-14', 'Incline Bench Press');
  await log(user, '2026-01-17', 'Incline Bench Press');
  await log(user, '2026-01-15', 'Overhead Press');
  await log(user, '2026-01-15', 'Bench Dip');
  await log(randomUUID(), '2026-01-15', 'Incline Bench Press');
  const query = {
    exerciseName: 'bench',
    muscleGroup: 'shoulders',
    from: '2026-01-15',
    to: '2026-01-16',
  };
  expect(await ids(user, query)).toEqual([match]);
});

describe('reading page by page', () => {
  it('gives every entry once, also with several entries of one day at the border', async () => {
    const user = randomUUID();
    const twoSets = [1, 2].map((reps) => ({ reps, weight: 100, unit: 'kg' }));
    const logged: { id: number; day: string }[] = [];
    for (const day of ['2026-01-15', '2026-01-14', '2026-01-15', '2026-01-16', '2026-01-15']) {
      logged.push({ day, id: await log(user, day, 'Squat', twoSets) });
    }
    logged.push({ day: '2026-01-15', id: await log(user, '2026-01-15', 'Squat', twoSets) });
    const expected = logged
      .sort((a, b) => b.day.localeCompare(a.day) || b.id - a.id)
      .map(({ id }) => id);
    for (const size of [1, 2, 3, 4, 5, 6, 7]) {
      const pages = await readPages(user, { limit: String(size) });
      expect(pages.flat()).toEqual(expected);
      // The last page may be full, but never empty.
      expect(pages).toHaveLength(Math.ceil(expected.length / size));
    }
  });

  it('has 20 entries by default, and at most 100', async () => {
    const user = randomUUID();
    await database.pool.query(
      `with entry as (
         insert into entries (user_id, exercise_name, exercise, training_day, position)
         select $1, 'Squat', 'squat', '2026-01-15', 1 from generate_series(1, 101) returning *)
       insert into sets select id, 1, user_id, exercise, training_day, 5, 100, 'kg', 100 from entry`,
      [user],
    );
    const sizes = async (query: Query) => (await readPages(user, query)).map((page) => page.length);
    expect(await sizes({})).toEqual([20, 20, 20, 20, 20, 1]);
    expect(await sizes({ limit: '100' })).toEqual([100, 1]);
  });

  it('neither repeats nor misses an entry when others are logged in between', async () => {
    const user = randomUUID();
    const before: number[] = [];
    for (const day of ['11', '12', '13', '13', '14', '15']) {
      before.unshift(await log(user, `2026-01-${day}`));
    }
    const first = await read(user, { limit: '3' });
    expect(idsOf(first)).toEqual(before.slice(0, 3));
    await log(user, '2026-01-20');
    // On the day of the border, a new entry has a higher id, so it belongs to the part already read.
    await log(user, '2026-01-13');
    const older = await log(user, '2026-01-12');
    const rest = (await readPages(user, { limit: '2' }, first.nextCursor)).flat();
    expect(rest).toEqual([before[3], older, ...before.slice(4)]);
  });
});

describe('a cursor', () => {
  const START_AGAIN = {
    field: 'cursor',
    message:
      '`cursor` is damaged, or belongs to another client or other filters. Start again without it.',
  };
  const filters = { exerciseName: 'Squat', from: '2026-01-01', to: '2026-01-31', limit: '1' };
  let userId: string;
  let cursor: string;
  beforeAll(async () => {
    userId = randomUUID();
    await log(userId, '2026-01-15');
    await log(userId, '2026-01-16');
    cursor = (await read(userId, filters)).nextCursor!;
  });

  it.each<[string, Query]>([
    ['another client', { userId: 'someone else' }],
    ['another name', { exerciseName: 'Squa' }],
    ['another first day', { from: '2026-01-02' }],
    ['another last day', { to: '2026-01-30' }],
    ['one more filter', { muscleGroup: 'legs' }],
  ])('is refused with %s', async (_, change) => {
    expect(await errorsOf({ userId, ...filters, cursor, ...change })).toEqual([START_AGAIN]);
  });

  it('is refused without the filters', async () => {
    expect(await errorsOf({ userId, cursor })).toEqual([START_AGAIN]);
  });

  it.each(['', 'x', '%', '\0', 'MjAyNi0wMi0zMC4xLng'])(
    'is refused if it is damaged: %j',
    async (damaged) => {
      expect(await errorsOf({ userId, ...filters, cursor: damaged })).toEqual([START_AGAIN]);
    },
  );

  it('goes on with an equal filter, another unit and another page size', async () => {
    const rest = { exerciseName: ' sQUAT\u00a0', unit: 'lb', limit: '50', cursor };
    const page = await read(userId, { ...filters, ...rest });
    expect(page).toMatchObject({ unit: 'lb', nextCursor: null, entries: [{ date: '2026-01-15' }] });
    expect(page.entries).toHaveLength(1);
  });
});

describe('a wrong request', () => {
  it.each<[string, Query, string[]]>([
    ['no userId', {}, ['userId']],
    ['a name of only spaces', { userId: 'a', exerciseName: ' \u3000' }, ['exerciseName']],
    ['a limit of 0', { userId: 'a', limit: '0' }, ['limit']],
    ['a limit of 101', { userId: 'a', limit: '101' }, ['limit']],
    ['a limit of 1.5', { userId: 'a', limit: '1.5' }, ['limit']],
    ['a limit in words', { userId: 'a', limit: 'ten' }, ['limit']],
    ['to before from', { userId: 'a', from: '2026-02-01', to: '2026-01-31' }, ['to']],
    ['a day not in the calendar', { userId: 'a', from: '2026-02-30' }, ['from']],
    ['a day before 1900', { userId: 'a', to: '1899-12-31' }, ['to']],
    ['an unknown unit', { userId: 'a', unit: 'stone' }, ['unit']],
    ['an unknown parameter', { userId: 'a', exercise: 'x' }, ['exercise']],
    [
      'several errors',
      { page: '2', exerciseName: '', from: 'x', to: 'x', muscleGroup: 'x', unit: 'x', limit: 'x' },
      ['page', 'userId', 'exerciseName', 'from', 'to', 'muscleGroup', 'unit', 'limit'],
    ],
  ])('gets 400 for %s', async (_, query, fields) => {
    expect((await errorsOf(query)).map(({ field }) => field)).toEqual(fields);
  });

  it.each(['userId', 'exerciseName', 'from', 'to', 'muscleGroup', 'unit', 'limit', 'cursor'])(
    'gets 400 for a repeated %s',
    async (name) => {
      expect(await errorsOf(`userId=a&${name}=1&${name}=1`)).toContainEqual({
        field: name,
        message: `\`${name}\` must be sent only once.`,
      });
    },
  );
});
