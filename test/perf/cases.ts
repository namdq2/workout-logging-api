import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import {
  CLIENT,
  CLIENT_ENTRIES,
  EXERCISE,
  FIRST_DAY,
  LAST_DAY,
  LIGHT_MONTHS,
  RARE_GROUP,
  RARE_NAME_PART,
} from './data.ts';
import { send, type Case } from './load.ts';

interface Period {
  from: string;
  to: string;
}

const PAGE_SIZE = 20;
const LAST_MONTH = { from: '2025-12-01', to: '2025-12-31' };
const MONTH_BEFORE = { from: '2025-11-01', to: '2025-11-30' };
const FIRST_HALF = { from: FIRST_DAY, to: '2023-06-30' };
const SECOND_HALF = { from: '2023-07-01', to: LAST_DAY };

/** Every read of goal 3, with the answer that SQL of our own gives. */
export async function readCases(api: string, database: pg.Client): Promise<Case[]> {
  const nearTheEnd = CLIENT_ENTRIES - 100;
  const records = { userId: CLIENT, exerciseName: EXERCISE };
  const [halfA, halfB] = [SECOND_HALF, FIRST_HALF];
  const compare = (a: Period, b: Period) => ({
    ...records,
    ...a,
    compareFrom: b.from,
    compareTo: b.to,
  });

  const history = async (name: string, filters: object, condition: string, skip = 0) => {
    const { rows } = await database.query<{ id: number }>(
      `select id::int from entries where user_id = $1 and ${condition}
       order by training_day desc, id desc offset $2 limit $3`,
      [CLIENT, skip, PAGE_SIZE],
    );
    const ids = rows.map((row) => row.id);
    assert.ok(ids.length > 0, `${name}: nothing to find`);
    return readCase(api, name, '/workout-entries', { userId: CLIENT, ...filters }, (body) => {
      const { entries } = body as { entries: { id: number; sets: unknown[] }[] };
      assert.deepEqual(
        entries.map((entry) => entry.id),
        ids,
      );
      assert.ok(entries.every((entry) => entry.sets.length === 4));
    });
  };

  const recordsOf = async (
    name: string,
    path: string,
    query: Record<string, string>,
    periods: Record<string, Period | null>,
  ) => {
    const expected: Record<string, unknown> = { ...records, unit: 'kg' };
    for (const [field, period] of Object.entries(periods)) {
      expected[field] = await expectedPeriod(database, period);
    }
    return readCase(api, name, path, query, (body) => assert.deepEqual(body, expected));
  };
  const comparison = (name: string, a: Period, b: Period) =>
    recordsOf(name, '/personal-records/comparison', compare(a, b), { period: a, compareWith: b });

  return [
    await history('History: first page', {}, 'true'),
    await history(
      'History: a page near the end',
      { cursor: await cursorAfter(api, nearTheEnd) },
      'true',
      nearTheEnd,
    ),
    await history(
      'History: part of a name, 10 matches',
      { exerciseName: RARE_NAME_PART },
      `exercise = 'hip thrust'`,
    ),
    await history(
      'History: a muscle group, 10 matches',
      { muscleGroup: RARE_GROUP },
      `exercise = 'calf raise'`,
    ),
    await recordsOf('Records: all time', '/personal-records', records, { period: null }),
    await recordsOf(
      'Records: one month',
      '/personal-records',
      { ...records, ...LAST_MONTH },
      { period: LAST_MONTH },
    ),
    await comparison('Comparison: two months', LAST_MONTH, MONTH_BEFORE),
    await comparison('Comparison: two very light months', LIGHT_MONTHS[1], LIGHT_MONTHS[0]),
    await comparison('Comparison: two halves of the history', halfA, halfB),
  ];
}

/** Logs one more entry for the client with the long history. */
export function logCase(api: string): Case {
  return {
    name: 'Log one entry of 4 sets',
    send: () => logEntry(api),
    check: ({ status, body }) => {
      assert.equal(status, 201);
      assert.equal((body as { entries: { sets: unknown[] }[] }).entries[0]?.sets.length, 4);
    },
  };
}

export function logEntry(api: string, key: string = randomUUID()) {
  return send(`${api}/workout-entries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({
      userId: CLIENT,
      date: LAST_DAY,
      exerciseName: EXERCISE,
      sets: [
        { reps: 8, weight: 80, unit: 'kg' },
        { reps: 8, weight: 82.5, unit: 'kg' },
        { reps: 5, weight: 185, unit: 'lb' },
        { reps: 5, weight: 190, unit: 'lb' },
      ],
    }),
  });
}

/** Every request of a case is the same, so each of its answers must be too. */
function readCase(
  api: string,
  name: string,
  path: string,
  query: Record<string, string>,
  checkBody: (body: unknown) => void,
): Case {
  const url = `${api}${path}?${new URLSearchParams(query)}`;
  return {
    name,
    send: () => send(url),
    check: ({ status, body }) => {
      assert.equal(status, 200, JSON.stringify(body));
      checkBody(body);
    },
  };
}

/** Reads page after page as an app does, and gives the cursor after the first `count` entries. */
async function cursorAfter(api: string, count: number): Promise<string> {
  let cursor = '';
  for (let read = 0; read < count; read += 100) {
    const query = new URLSearchParams({ userId: CLIENT, limit: '100' });
    if (cursor !== '') query.set('cursor', cursor);
    const { status, body } = await send(`${api}/workout-entries?${query}`);
    assert.equal(status, 200, JSON.stringify(body));
    cursor = (body as { nextCursor: string }).nextCursor;
  }
  return cursor;
}

// For each record, what is compared and what is shown.
const RECORDS = {
  maxWeight: { compared: 'weight_kg', shown: 'weight_kg' },
  maxVolume: { compared: 'weight_kg * reps', shown: 'weight_kg * reps' },
  estimated1RM: { compared: 'weight_kg * (30 + reps)', shown: 'weight_kg * (30 + reps) / 30' },
};

/** The records of one period, found by sorting all of its sets. */
async function expectedPeriod(database: pg.Client, period: Period | null) {
  const records: Record<string, unknown> = {};
  for (const [name, { compared, shown }] of Object.entries(RECORDS)) {
    // `offset 0` keeps PostgreSQL from using the record indexes, which the API relies on.
    const { rows } = await database.query<Record<string, number | string>>(
      `select round(${shown}, 2)::float as value, training_day::text as date,
         entry_id::int, set_number, reps, round(weight_kg, 2)::float as weight_kg,
         weight::float, unit
       from (
         select * from sets
         where user_id = $1 and exercise = lower($2) and reps > 0
           and training_day between $3 and $4
         offset 0
       ) sets_of_period
       order by ${compared} desc, training_day, entry_id, set_number
       limit 1`,
      [CLIENT, EXERCISE, period?.from ?? FIRST_DAY, period?.to ?? LAST_DAY],
    );
    const best = rows[0];
    assert.ok(best, 'every measured period must have records');
    records[name] = {
      value: best.value,
      date: best.date,
      sourceSet: {
        entryId: best.entry_id,
        setNumber: best.set_number,
        reps: best.reps,
        weight: best.weight_kg,
        original: { weight: best.weight, unit: best.unit },
      },
    };
  }
  return {
    from: period?.from ?? null,
    to: period?.to ?? null,
    unfinished: period === null ? null : false,
    records,
  };
}
