import { cpSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type TestDatabase } from '../support/database.js';
import { Server } from '../support/server.js';

let database: TestDatabase;
beforeAll(async () => {
  database = await createDatabase();
});
afterAll(() => database.close());

describe('a wrong setting', () => {
  const folder = mkdtempSync(join(tmpdir(), 'workout-start-'));
  const twice = join(folder, 'twice.json');
  writeFileSync(twice, '{ "Squat": ["legs"], "SQUAT": ["core"] }');

  it.each<[Record<string, string>, string]>([
    [{ PORT: 'http' }, 'PORT must be a whole number from 0 to 65535.'],
    [{ DATABASE_URL: 'mysql://a:hunter2@b/c' }, 'DATABASE_URL must look like postgres://'],
    [{ MUSCLE_GROUPS_FILE: 'missing.json' }, 'MUSCLE_GROUPS_FILE cannot be read: missing.json.'],
    [{ MUSCLE_GROUPS_FILE: twice }, 'The muscle group file has the exercise \\"squat\\" twice.'],
  ])('stops the start with a clear message: %j', async (env, message) => {
    const failure = await Server.start(database.url, env).catch((error: Error) => error.message);
    expect(failure).toContain(`The API cannot start. `);
    expect(failure).toContain(message);
    expect(failure).not.toContain('hunter2');
  });
});

describe('the settings', () => {
  it('change the limits and the muscle groups without a change of the code', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'workout-settings-'));
    const file = join(folder, 'groups.json');
    writeFileSync(file, '{ "Yoke Walk": ["core"] }');
    const server = await Server.start(database.url, {
      MUSCLE_GROUPS_FILE: file,
      MAX_SETS: '1',
      MAX_BODY_BYTES: '300',
    });
    const set = { reps: 1, weight: 100, unit: 'kg' };
    const workout = { userId: 'a', date: '2026-01-15', exerciseName: 'yoke walk', sets: [set] };
    expect((await server.log(workout)).body).toMatchObject({
      entries: [{ muscleGroups: ['core'] }],
    });
    expect((await server.log({ ...workout, sets: [set, set] })).body).toMatchObject({
      errors: [{ field: 'sets', message: '`sets` must be a list of 1 to 1 sets.' }],
    });
    expect((await server.log({ ...workout, userId: 'a'.repeat(300) })).status).toBe(413);
    expect(await server.stop()).toBe(0);
  });
});

describe('a new unit', () => {
  it('needs one line in the list of units, and nothing else', async () => {
    // A copy of the built API, in which only that line is added.
    const folder = mkdtempSync(join(tmpdir(), 'workout-stone-'));
    cpSync('dist', join(folder, 'dist'), { recursive: true });
    for (const name of ['node_modules', 'package.json', 'config']) {
      symlinkSync(resolve(name), join(folder, name));
    }
    const units = join(folder, 'dist/units/units.js');
    const code = readFileSync(units, 'utf8');
    const changed = code.replace(/^( *)lb: '0\.45359237',$/m, "$&\n$1stone: '6.35029318',");
    expect(changed.split('\n')).toHaveLength(code.split('\n').length + 1);
    writeFileSync(units, changed);

    const server = await Server.start(database.url, {}, folder);
    const workout = (weight: number, unit: string) => ({
      userId: 'stone-client',
      date: '2026-01-15',
      exerciseName: 'Squat',
      sets: [{ reps: 3, weight, unit }],
    });
    expect((await server.log(workout(10.5, 'stone'))).body).toMatchObject({
      entries: [{ sets: [{ weight: 66.68, original: { weight: 10.5, unit: 'stone' } }] }],
    });
    // 5,000 kg is about 787.365 stone.
    expect((await server.log(workout(787.4, 'stone'))).status).toBe(400);
    expect((await server.log(workout(1, 'ton'))).body).toMatchObject({
      errors: [
        {
          field: 'sets[0].unit',
          message: expect.stringMatching(/^`unit` must be kg, lb, .*\bstone\b.*\.$/) as string,
        },
      ],
    });
    await server.log(workout(63.503, 'kg'));
    const query = { userId: 'stone-client', exerciseName: 'squat', unit: 'stone' };
    expect((await server.get('/personal-records', query)).body).toMatchObject({
      unit: 'stone',
      period: { records: { maxWeight: { value: 10.5 }, maxVolume: { value: 31.5 } } },
    });
    expect(await server.stop()).toBe(0);
  });
});
