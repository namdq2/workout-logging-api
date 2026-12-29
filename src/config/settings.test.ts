import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Settings } from './settings.js';

function groupsFile(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'muscle-groups-')), 'groups.json');
  writeFileSync(path, content);
  return path;
}

describe('settings', () => {
  it('have working defaults', () => {
    expect(new Settings({})).toMatchObject({
      port: 3000,
      poolSize: 10,
      connectionWaitMs: 2000,
      lockTimeoutMs: 1000,
      transactionTimeoutMs: 5000,
      readTimeoutMs: 1500,
      readAnswerWaitMs: 2500,
      writeAnswerWaitMs: 6000,
      maxExercises: 30,
      maxSets: 30,
      maxBodyBytes: 102_400,
    });
    expect(new Settings({}).muscleGroups).toMatchObject({
      'Bench Press': ['chest'],
      Squat: ['legs'],
    });
    expect(new Settings({}).muscleGroups).not.toHaveProperty('Face Pull');
  });

  it('come from environment variables', () => {
    const settings = new Settings({
      PORT: '8080',
      DATABASE_URL: 'postgresql://a:b@db:5433/c',
      MAX_SETS: '12',
      MUSCLE_GROUPS_FILE: groupsFile('{ "Yoke Walk": ["core", "legs"] }'),
    });
    expect(settings).toMatchObject({
      port: 8080,
      databaseUrl: 'postgresql://a:b@db:5433/c',
      maxSets: 12,
      muscleGroups: { 'Yoke Walk': ['core', 'legs'] },
    });
  });

  it.each([
    ['PORT', '65536'],
    ['PORT', 'http'],
    ['PORT', ''],
    ['DATABASE_POOL_SIZE', '0'],
    ['DATABASE_CONNECTION_WAIT_MS', '-1'],
    ['LOCK_TIMEOUT_MS', '1.5'],
    ['TRANSACTION_TIMEOUT_MS', '5s'],
    ['READ_TIMEOUT_MS', '0'],
    ['READ_ANSWER_WAIT_MS', '1e3'],
    ['WRITE_ANSWER_WAIT_MS', '99999999999'],
    ['MAX_EXERCISES', '0'],
    ['MAX_SETS', '81'],
    ['MAX_BODY_BYTES', ' 100'],
  ])('refuse %s=%j', (name, value) => {
    expect(() => new Settings({ [name]: value })).toThrow(
      new RegExp(`${name} must be a whole number from \\d+ to \\d+\\.`),
    );
  });

  it('refuse a wrong database address without showing its password', () => {
    for (const url of ['localhost:5432/secret', 'mysql://user:secret@db/x', 'secret']) {
      expect(() => new Settings({ DATABASE_URL: url })).toThrow(
        /^Wrong settings: DATABASE_URL must look like postgres:\/\/user:password@host:5432\/name, percent-encoded\.$/,
      );
    }
  });

  it.each([
    'options=-c%20work_mem%3D1MB',
    'statement_timeout=0',
    'lock_timeout=1',
    'query_timeout=1',
    'host=elsewhere',
    'sslmode=disable&options=',
    'sslrootcert=/none',
    'sslmode=banana',
    'sslmode=',
    'sslmode=disable&sslmode=banana',
  ])('refuse a database address with any parameter but a known sslmode: ?%s', (query) => {
    const url = `postgres://a:secret@db/x?${query}`;
    expect(() => new Settings({ DATABASE_URL: url })).toThrow(
      'Wrong settings: DATABASE_URL may have only the parameter sslmode, which must be ' +
        'disable, prefer, require, verify-ca, verify-full or no-verify.',
    );
  });

  it.each(['disable', 'prefer', 'require', 'verify-ca', 'verify-full', 'no-verify'])(
    'accept a database address with sslmode=%s',
    (mode) => {
      const url = `postgres://a:b@db/x?sslmode=${mode}`;
      expect(new Settings({ DATABASE_URL: url }).databaseUrl).toBe(url);
    },
  );

  it('refuse a database address that is not percent-encoded correctly', () => {
    expect(() => new Settings({ DATABASE_URL: 'postgres://a:%FF@db/x' })).toThrow(
      /^Wrong settings: DATABASE_URL must look like/,
    );
  });

  it('limit every time to 10 minutes, so that sums of them still fit a timer', () => {
    expect(new Settings({ WRITE_ANSWER_WAIT_MS: '600000' }).writeAnswerWaitMs).toBe(600_000);
    for (const name of ['DATABASE_CONNECTION_WAIT_MS', 'WRITE_ANSWER_WAIT_MS']) {
      for (const value of ['600001', '2147483647']) {
        expect(() => new Settings({ [name]: value })).toThrow(
          `${name} must be a whole number from 1 to 600000.`,
        );
      }
    }
  });

  it('list every wrong value at once', () => {
    expect(() => new Settings({ PORT: 'x', MAX_SETS: 'y' })).toThrow(/PORT.*MAX_SETS/);
  });

  it.each([
    ['not JSON', '{'],
    ['a list', '[]'],
    ['no list of groups', '{ "Squat": "legs" }'],
    ['an empty list', '{ "Squat": [] }'],
    ['an empty group', '{ "Squat": [" "] }'],
    ['a group that is not text', '{ "Squat": [1] }'],
  ])('refuse a muscle group file with %s', (_, content) => {
    expect(() => new Settings({ MUSCLE_GROUPS_FILE: groupsFile(content) })).toThrow(
      /MUSCLE_GROUPS_FILE/,
    );
  });

  it('refuse a muscle group file that does not exist', () => {
    expect(() => new Settings({ MUSCLE_GROUPS_FILE: '/no/such/file.json' })).toThrow(
      'MUSCLE_GROUPS_FILE cannot be read: /no/such/file.json.',
    );
  });
});
