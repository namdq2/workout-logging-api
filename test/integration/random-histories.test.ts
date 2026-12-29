import { afterAll, beforeAll, expect, it } from 'vitest';
import { expectedRecords, type OracleEntry } from '../oracle/oracle.ts';
import { randomHistory } from '../oracle/random-history.ts';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server } from '../support/server.js';

const HISTORIES = 1000;
const AT_A_TIME = 8;
// Set SEED to repeat a run.
const FIRST_SEED = Number(process.env.SEED ?? Math.floor(Math.random() * 1_000_000_000));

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

/** Logs one history through the API and returns the number of answers compared. */
async function check(seed: number): Promise<number> {
  const { entries, exerciseName, periods } = randomHistory(seed);
  const userId = `client-${seed}`;
  const logged: OracleEntry[] = [];
  for (const entry of entries) {
    const answer = await server.log({
      userId,
      date: entry.date,
      exerciseName: entry.exerciseName,
      sets: entry.sets.map((set) => ({ ...set, weight: Number(set.weight) })),
    });
    expect(answer.status, `seed ${seed}`).toBe(201);
    const { id } = (answer.body as { entries: [{ id: number }] }).entries[0];
    logged.push({ ...entry, id });
  }
  for (const period of periods) {
    for (const unit of ['kg', 'lb'] as const) {
      const answer = await server.get('/personal-records', {
        userId,
        exerciseName,
        unit,
        ...period,
      });
      const { records } = (answer.body as { period: { records: unknown } }).period;
      expect(records, `seed ${seed}, ${JSON.stringify(period)}, ${unit}`).toEqual(
        expectedRecords(logged, exerciseName, period, unit),
      );
    }
  }
  // The two months, and two periods that overlap in many histories.
  const [, firstMonth, secondMonth, oneDay, range] = periods;
  const pairs = [
    [secondMonth!, firstMonth!],
    [range!, oneDay!],
  ] as const;
  for (const [period, compareWith] of pairs) {
    for (const unit of ['kg', 'lb'] as const) {
      const answer = await server.get('/personal-records/comparison', {
        userId,
        exerciseName,
        unit,
        ...period,
        compareFrom: compareWith.from,
        compareTo: compareWith.to,
      });
      const body = answer.body as Record<'period' | 'compareWith', { records: unknown }>;
      expect(
        [body.period.records, body.compareWith.records],
        `seed ${seed}, ${JSON.stringify([period, compareWith])}, ${unit}`,
      ).toEqual([
        expectedRecords(logged, exerciseName, period, unit),
        expectedRecords(logged, exerciseName, compareWith, unit),
      ]);
    }
  }
  return (periods.length + pairs.length) * 2;
}

it('1,000 random histories match the separate calculation', { timeout: 240_000 }, async () => {
  console.log(`Random histories: SEED=${FIRST_SEED}`);
  let next = FIRST_SEED;
  let compared = 0;
  const worker = async () => {
    while (next < FIRST_SEED + HISTORIES) {
      const answers = await check(next++);
      compared += answers;
    }
  };
  await Promise.all(Array.from({ length: AT_A_TIME }, worker));
  expect(compared).toBe(HISTORIES * 16);
});
