import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { DatabaseProxy } from '../support/proxy.js';
import { Server, until, type Answer } from '../support/server.js';

let database: TestDatabase;
beforeAll(async () => {
  database = await createDatabase();
  // A set with `reps` over 9,000 takes `reps - 9,000` tenths of a second to save.
  await database.pool.query(`
    create function sleep_before_set() returns trigger language plpgsql as
      $$ begin perform pg_sleep((new.reps - 9000) / 10.0); return new; end $$;
    create trigger sleep_before_set before insert on sets for each row
      when (new.reps > 9000) execute function sleep_before_set();

    -- Only the first save goes wrong: with 8,001 reps it fails after half a second, and with 8,002
    -- it hangs. The sequence keeps its value after a rollback.
    create sequence saves;
    create function first_goes_wrong() returns trigger language plpgsql as
      $$ begin
        if nextval('saves') = 1 then
          perform pg_sleep(case new.reps when 8001 then 0.5 else 60 end);
          raise exception 'the first save fails';
        end if;
        return new;
      end $$;
    create trigger first_goes_wrong before insert on sets for each row
      when (new.reps in (8001, 8002)) execute function first_goes_wrong()`);
});
afterAll(() => database.close());

const running: { server: Server; proxy: DatabaseProxy }[] = [];

/** An API with a database that can hang or disappear. */
async function start(env: Record<string, string> = {}) {
  const proxy = await DatabaseProxy.start(database.url);
  const server = await Server.start(proxy.url, env);
  running.push({ server, proxy });
  return { server, proxy };
}

afterEach(async () => {
  for (const { server, proxy } of running.splice(0)) {
    // None of the failures may stop the process.
    expect(server.isAlive()).toBe(true);
    await server.stop();
    await proxy.stop();
  }
});

const SEND_AGAIN = 'Not confirmed. Send again with the same key.';
const CHECK_HISTORY = 'Not confirmed. Check the history before sending again.';
const BUSY = 'The server is busy. Try again.';

function workout(seconds = 0) {
  return {
    userId: randomUUID(),
    date: '2026-01-15',
    exerciseName: 'Squat',
    sets: [{ reps: seconds === 0 ? 5 : 9000 + seconds * 10, weight: 100, unit: 'kg' }],
  };
}

async function workoutThatFirst(goes: 'fails' | 'hangs') {
  await database.pool.query('alter sequence saves restart');
  return {
    ...workout(),
    sets: [{ reps: goes === 'fails' ? 8001 : 8002, weight: 100, unit: 'kg' }],
  };
}

function readRecords(server: Server): Promise<Answer> {
  return server.get('/personal-records', { userId: 'client-7', exerciseName: 'squat' });
}

function expectUnavailable(answer: Answer, detail: string, retryAfter: string | null = '1'): void {
  expect(answer.body).toEqual({
    type: 'about:blank',
    title: 'Service Unavailable',
    status: 503,
    detail,
  });
  expect(answer.headers.get('retry-after')).toBe(retryAfter);
}

async function countEntries(userId: string): Promise<number> {
  const { rows } = await database.pool.query<{ count: number }>(
    'select count(*)::int as count from entries where user_id = $1',
    [userId],
  );
  return rows[0]!.count;
}

/** Waits until a write is asleep in the middle of its transaction. */
async function writeIsRunning(count = 1): Promise<void> {
  await until(async () => {
    const { rows } = await database.pool.query(
      `select from pg_stat_activity where wait_event = 'PgSleep' and datname = current_database()`,
    );
    return rows.length >= count;
  });
}

/** Holds a lock that makes every read of the records wait. */
async function lockSets<T>(work: () => Promise<T>): Promise<T> {
  const client = await database.pool.connect();
  try {
    await client.query('begin; lock table sets in access exclusive mode');
    return await work();
  } finally {
    await client.query('rollback');
    client.release();
  }
}

async function timed<T>(work: Promise<T>): Promise<{ result: T; ms: number }> {
  const start = performance.now();
  const result = await work;
  return { result, ms: performance.now() - start };
}

describe('a slow write', () => {
  it('makes a copy give up after 1 second, and then gets saved', async () => {
    const { server } = await start();
    const sent = workout(3);
    const first = server.log(sent, 'key');
    await writeIsRunning();
    const { result: copy, ms } = await timed(server.log(sent, 'key'));
    expectUnavailable(copy, SEND_AGAIN);
    expect(ms).toBeGreaterThan(950);
    expect(ms).toBeLessThan(2000);
    // The limit of a read, 1.5 seconds for one statement, does not apply to a write.
    expect((await first).status).toBe(201);
    expect((await server.log(sent, 'key')).status).toBe(200);
  });

  it('is stopped after 5 seconds, and nothing is stored', async () => {
    const { server } = await start({ DATABASE_POOL_SIZE: '2' });
    const [withKey, withoutKey] = [workout(20), workout(20)];
    const [one, two] = await Promise.all([
      timed(server.log(withKey, 'key')),
      timed(server.log(withoutKey)),
    ]);
    expectUnavailable(one.result, SEND_AGAIN);
    expectUnavailable(two.result, CHECK_HISTORY);
    for (const { ms } of [one, two]) {
      expect(ms).toBeGreaterThan(4900);
      expect(ms).toBeLessThan(6000);
    }
    // Two different limits end in the same answer, so the log must tell them apart.
    await until(() => server.requestLines().length === 2);
    expect(server.requestLines().map(({ cause }) => cause)).toEqual(
      Array(2).fill('The transaction went over its time limit.'),
    );
    expect(await countEntries(withKey.userId)).toBe(0);
    expect(await countEntries(withoutKey.userId)).toBe(0);
    expect((await server.log(workout())).status).toBe(201);
  });
});

describe('several copies with one key', () => {
  it('are saved by exactly one waiting copy if the first one fails', async () => {
    const { server } = await start();
    const sent = await workoutThatFirst('fails');
    const answers = await Promise.all(Array.from({ length: 10 }, () => server.log(sent, 'key')));
    expect(answers.map(({ status }) => status).sort()).toEqual([
      ...Array<number>(8).fill(200),
      201,
      500,
    ]);
    expect(await countEntries(sent.userId)).toBe(1);
  });

  it('are refused while the first one hangs, and saved once after its limit', async () => {
    const { server } = await start();
    const sent = await workoutThatFirst('hangs');
    const first = server.log(sent, 'key');
    await writeIsRunning();
    expectUnavailable(await server.log(sent, 'key'), SEND_AGAIN);
    const statuses: number[] = [];
    await until(async () => {
      statuses.push((await server.log(sent, 'key')).status);
      return statuses.at(-1) !== 503;
    });
    expect(statuses.at(-1)).toBe(201);
    expectUnavailable(await first, SEND_AGAIN);
    expect((await server.log(sent, 'key')).status).toBe(200);
    expect(await countEntries(sent.userId)).toBe(1);
  });

  it('do not stop other writes while they wait behind a slow first one', async () => {
    const { server } = await start();
    const sent = workout(3);
    const first = server.log(sent, 'key');
    await writeIsRunning();
    const copies = Array.from({ length: 9 }, () => timed(server.log(sent, 'key')));
    const others = Array.from({ length: 100 }, () => workout());
    const answers = await Promise.all(others.map((other) => server.log(other)));
    expect(answers.map(({ status }) => status)).toEqual(Array(100).fill(201));
    for (const { result, ms } of await Promise.all(copies)) {
      expectUnavailable(result, SEND_AGAIN);
      expect(ms).toBeGreaterThan(950);
      expect(ms).toBeLessThan(2000);
    }
    const kept = await Promise.all(others.map(({ userId }) => countEntries(userId)));
    expect(kept).toEqual(Array(100).fill(1));
    expect((await first).status).toBe(201);
    expect(await countEntries(sent.userId)).toBe(1);
  });
});

describe('a connection lost in the middle of a write', () => {
  it('gets 503, and a resend with the same key is kept once', async () => {
    const { server, proxy } = await start();
    const sent = workout(1);
    const lost = server.log(sent, 'key');
    await writeIsRunning();
    proxy.cut();
    expectUnavailable(await lost, SEND_AGAIN);
    await until(async () => (await server.log(sent, 'key')).status !== 503);
    expect((await server.log(sent, 'key')).status).toBe(200);
    expect(await countEntries(sent.userId)).toBe(1);
  });

  it('gets 503 also if the database ends the connection', async () => {
    const { server } = await start();
    const lost = server.log(workout(3));
    await writeIsRunning();
    await database.pool.query(
      `select pg_terminate_backend(pid) from pg_stat_activity
       where wait_event = 'PgSleep' and datname = current_database()`,
    );
    expectUnavailable(await lost, CHECK_HISTORY);
    expect((await server.log(workout())).status).toBe(201);
  });
});

describe('a database that hangs', () => {
  it('does not use up the connections, so later requests work', async () => {
    const { server, proxy } = await start({ DATABASE_POOL_SIZE: '2' });
    // Two connections are open, so that the next transactions hang at `begin`.
    await Promise.all([server.log(workout()), server.log(workout())]);
    proxy.hang();
    const answers = await Promise.all([
      ...[1, 2, 3].map(() => timed(server.log(workout(), 'key'))),
      timed(server.log(workout())),
    ]);
    answers.slice(0, 3).forEach(({ result }) => expectUnavailable(result, SEND_AGAIN));
    expectUnavailable(answers[3]!.result, CHECK_HISTORY);
    // The API's own limit is 6 seconds for the whole write.
    expect(Math.max(...answers.map(({ ms }) => ms))).toBeLessThan(7000);
    expect(Math.max(...answers.map(({ ms }) => ms))).toBeGreaterThan(5900);
    proxy.run();
    for (let i = 0; i < 4; i += 1) expect((await server.log(workout())).status).toBe(201);
  });

  it('at `begin`, more often than there are connections, loses none of them', async () => {
    const { server, proxy } = await start({
      DATABASE_POOL_SIZE: '2',
      // Long enough for a busy computer. The second two must wait longer than the first two do.
      WRITE_ANSWER_WAIT_MS: '3000',
      DATABASE_CONNECTION_WAIT_MS: '6000',
    });
    proxy.hangAtBegin();
    // The second two get their connections when the first two have given up.
    const answers = await Promise.all([1, 2, 3, 4].map(() => server.log(workout(), 'key')));
    answers.forEach((answer) => expectUnavailable(answer, SEND_AGAIN));
    expect(proxy.hungAtBegin).toBe(4);
    proxy.run();
    const later = await Promise.all([1, 2, 3, 4].map(() => server.log(workout())));
    expect(
      later.map(({ status }) => status),
      server.output,
    ).toEqual([201, 201, 201, 201]);
  });

  it('makes a read give up after 2.5 seconds', async () => {
    const { server, proxy } = await start();
    await readRecords(server);
    proxy.hang();
    const { result, ms } = await timed(readRecords(server));
    expectUnavailable(result, BUSY);
    expect(ms).toBeGreaterThan(2400);
    expect(ms).toBeLessThan(3500);
    proxy.run();
    expect((await readRecords(server)).status).toBe(200);
  });
});

describe('a slow read', () => {
  it('is stopped after 1.5 seconds, and should not be repeated at once', async () => {
    const { server } = await start();
    const { result, ms } = await lockSets(() => timed(readRecords(server)));
    expectUnavailable(result, 'The read took too long.', null);
    expect(ms).toBeGreaterThan(1450);
    expect(ms).toBeLessThan(2400);
    expect((await readRecords(server)).status).toBe(200);
  });
});

describe('no free connection within 2 seconds', () => {
  it('gets 503 for a read and for a write', async () => {
    const { server } = await start({ DATABASE_POOL_SIZE: '1' });
    const slow = server.log(workout(4));
    await writeIsRunning();
    const [read, write, writeWithKey] = await Promise.all([
      timed(readRecords(server)),
      timed(server.log(workout())),
      timed(server.log(workout(), 'key')),
    ]);
    expectUnavailable(read.result, BUSY);
    expectUnavailable(write.result, CHECK_HISTORY);
    expectUnavailable(writeWithKey.result, SEND_AGAIN);
    for (const { ms } of [read, write, writeWithKey]) {
      expect(ms).toBeGreaterThan(1900);
      expect(ms).toBeLessThan(3000);
    }
    expect((await slow).status).toBe(201);
  });
});

describe('a database that cannot be reached', () => {
  it('gives 503 until it is back, also if it was gone at the start', async () => {
    const proxy = await DatabaseProxy.start(database.url);
    await proxy.stop();
    const server = await Server.start(proxy.url);
    running.push({ server, proxy });

    const expectGone = async () => {
      expectUnavailable(await server.get('/health'), BUSY);
      expectUnavailable(await readRecords(server), BUSY);
      expectUnavailable(await server.log(workout()), CHECK_HISTORY);
      expectUnavailable(await server.log(workout(), 'key'), SEND_AGAIN);
    };
    const expectBack = async () => {
      const health = await server.get('/health');
      expect([health.status, health.body]).toEqual([200, { status: 'ok' }]);
      expect((await readRecords(server)).status).toBe(200);
      expect((await server.log(workout())).status).toBe(201);
    };
    await expectGone();
    await proxy.accept();
    await expectBack();
    await proxy.stop();
    await expectGone();
    await proxy.accept();
    await expectBack();
  });
});

describe('an unexpected failure', () => {
  it('gets 500 without internal details, for a write and for a read', async () => {
    const other = await createDatabase();
    const server = await Server.start(other.url);
    await other.pool.query('alter table sets rename to moved');
    for (const answer of [await server.log(workout()), await readRecords(server)]) {
      expect(answer.body).toEqual({
        type: 'about:blank',
        title: 'Internal Server Error',
        status: 500,
        detail: 'The server failed unexpectedly.',
      });
    }
    await other.pool.query('alter table moved rename to sets');
    expect((await readRecords(server)).status).toBe(200);
    expect(await server.stop()).toBe(0);
    await other.close();
  });
});

describe('SIGTERM', () => {
  it('lets a running request finish, and then the API stops with code 0', async () => {
    const server = await Server.start(database.url);
    const sent = workout(2);
    const slow = server.log(sent, 'key');
    await writeIsRunning();
    const stopped = server.stop();
    await until(() =>
      readRecords(server).then(
        () => false,
        () => true,
      ),
    );
    expect(server.isAlive()).toBe(true);
    expect((await slow).status).toBe(201);
    expect(await stopped).toBe(0);
    expect(await countEntries(sent.userId)).toBe(1);
  });

  it('repeated, or followed by SIGINT, still lets a running request finish', async () => {
    const server = await Server.start(database.url);
    const slow = server.log(workout(2));
    await writeIsRunning();
    const stopped = server.stop();
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGINT'] as const) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      server.process.kill(signal);
    }
    expect((await slow).status).toBe(201);
    expect(await stopped).toBe(0);
  });

  it('does not wait for ever for a request that never arrives completely', async () => {
    const server = await Server.start(database.url);
    await server.sendHalf();
    const slow = server.log(workout(4));
    await writeIsRunning();
    const stopped = timed(server.stop());
    expect((await slow).status).toBe(201);
    const { result, ms } = await stopped;
    expect(result).toBe(0);
    // A write may take 8 seconds, and Docker kills the process after 10.
    expect(ms).toBeGreaterThan(8000);
    expect(ms).toBeLessThan(9900);
  });
});

describe('GET /health', () => {
  it('refuses unknown and repeated parameters, like every endpoint', async () => {
    const { server } = await start();
    for (const query of ['?userId=a', '?userId=a&userId=b']) {
      expect((await server.send(`/health${query}`)).body).toMatchObject({
        status: 400,
        errors: [{ field: 'userId', message: 'This parameter is not known.' }],
      });
    }
  });
});
