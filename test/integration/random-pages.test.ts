import { afterAll, beforeAll, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server } from '../support/server.js';

const ENTRIES = 150;
const REQUESTS = 300;
// Set SEED to repeat a run.
const SEED = Number(process.env.SEED ?? Math.floor(Math.random() * 1_000_000_000));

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

const USERS = ['a', 'A', 'a.b'];
const DAYS = ['2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03', '2026-02-01'];
// The normalised name and the groups are written out, so that the test does not use the code of
// the API to know what it should find.
const NAMES = [
  { typed: 'Bench  Press', exercise: 'bench press', groups: ['chest'] },
  { typed: 'bench press', exercise: 'bench press', groups: ['chest'] },
  { typed: 'Push-Up', exercise: 'push-up', groups: ['chest', 'triceps'] },
  { typed: ' DIP ', exercise: 'dip', groups: ['chest', 'triceps'] },
  { typed: 'Dip 50%', exercise: 'dip 50%', groups: [] },
  { typed: 'Dip_50\\', exercise: 'dip_50\\', groups: [] },
  { typed: 'D\u00c9VELOPP\u00c9', exercise: 'd\u00e9velopp\u00e9', groups: [] },
];
const PARTS = ['p', 'PRESS', 'h p', 'up', '%', '_', '\\', '50', 'e\u0301', 'dip', 'x'];
const GROUPS = ['chest', 'triceps', 'back'];

// A linear congruential generator, so that a seed always gives the same run.
let state = SEED % 2_147_483_647 || 1;
function pick<T>(items: readonly T[]): T {
  state = (state * 48_271) % 2_147_483_647;
  return items[state % items.length]!;
}
const maybe = <T>(items: readonly T[]): T | undefined => pick([pick(items), undefined]);

it('every page of random filters matches a plain filter in memory', async () => {
  console.log(`Random pages: SEED=${SEED}`);
  const logged: { id: number; user: string; date: string; name: (typeof NAMES)[number] }[] = [];
  for (let count = 0; count < ENTRIES; count += 1) {
    const [user, date, name] = [pick(USERS), pick(DAYS), pick(NAMES)];
    const set = { reps: 1, weight: 1, unit: 'kg' };
    const sets = pick([[set], [set, set], [set, set, set]]);
    const answer = await server.log({ userId: user, date, exerciseName: name.typed, sets });
    const { id } = (answer.body as { entries: [{ id: number }] }).entries[0];
    logged.push({ id, user, date, name });
  }
  const newestFirst = logged.sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id,
  );

  for (let count = 0; count < REQUESTS; count += 1) {
    const userId = pick(USERS);
    const [exerciseName, muscleGroup] = [maybe(PARTS), maybe(GROUPS)];
    const [from, to] = [maybe(DAYS), maybe(DAYS)];
    if (from !== undefined && to !== undefined && to < from) continue;
    const limit = pick([1, 2, 3, 7, 20, 100]);
    const part = exerciseName?.normalize('NFC').toLowerCase() ?? '';
    const expected = newestFirst.filter(
      ({ user, date, name }) =>
        user === userId &&
        name.exercise.includes(part) &&
        (muscleGroup === undefined || name.groups.includes(muscleGroup)) &&
        (from === undefined || date >= from) &&
        (to === undefined || date <= to),
    );

    const sent = Object.entries({ userId, exerciseName, muscleGroup, from, to, limit: `${limit}` });
    const query = Object.fromEntries(
      sent.filter((filter): filter is [string, string] => filter[1] !== undefined),
    );
    const found: number[] = [];
    let cursor: string | null = null;
    do {
      const answer = await server.get('/workout-entries', {
        ...query,
        ...(cursor === null ? {} : { cursor }),
      });
      const page = answer.body as { entries: { id: number }[]; nextCursor: string | null };
      found.push(...page.entries.map(({ id }) => id));
      cursor = page.nextCursor;
      if (cursor !== null) expect(page.entries).toHaveLength(limit);
    } while (cursor !== null);
    expect(found, `seed ${SEED}, ${JSON.stringify(query)}`).toEqual(expected.map(({ id }) => id));
  }
});
