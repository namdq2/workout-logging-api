import { readFileSync } from 'node:fs';

type Environment = Record<string, string | undefined>;

/** Exercise names as written in the file, each with one or more muscle groups. */
export type MuscleGroups = Record<string, string[]>;

// The values that the driver knows.
const SSL_MODES = ['disable', 'prefer', 'require', 'verify-ca', 'verify-full', 'no-verify'];

// Far above any sensible limit, and low enough that a sum of limits still fits a timer.
const MAX_TIME_LIMIT_MS = 10 * 60 * 1000;

/** All settings, read and checked once at start. */
export class Settings {
  readonly port: number;
  readonly databaseUrl: string;
  readonly poolSize: number;
  readonly connectionWaitMs: number;
  readonly lockTimeoutMs: number;
  readonly transactionTimeoutMs: number;
  readonly readTimeoutMs: number;
  readonly readAnswerWaitMs: number;
  readonly writeAnswerWaitMs: number;
  readonly maxExercises: number;
  readonly maxSets: number;
  readonly maxBodyBytes: number;
  readonly muscleGroups: MuscleGroups;

  constructor(env: Environment) {
    const problems: string[] = [];

    const wholeNumber = (name: string, fallback: number, min: number, max: number): number => {
      const text = env[name] ?? String(fallback);
      const value = Number(text);
      if (!/^\d+$/.test(text) || value < min || value > max) {
        problems.push(`${name} must be a whole number from ${min} to ${max}.`);
      }
      return value;
    };
    const milliseconds = (name: string, fallback: number) =>
      wholeNumber(name, fallback, 1, MAX_TIME_LIMIT_MS);
    const attempt = <T>(read: () => T, fallback: T): T => {
      try {
        return read();
      } catch (error) {
        problems.push((error as Error).message);
        return fallback;
      }
    };

    // Port 0 lets the operating system choose a free port.
    this.port = wholeNumber('PORT', 3000, 0, 65_535);
    this.databaseUrl = attempt(() => readDatabaseUrl(env), '');
    this.poolSize = wholeNumber('DATABASE_POOL_SIZE', 10, 1, 1000);
    this.connectionWaitMs = milliseconds('DATABASE_CONNECTION_WAIT_MS', 2000);
    this.lockTimeoutMs = milliseconds('LOCK_TIMEOUT_MS', 1000);
    this.transactionTimeoutMs = milliseconds('TRANSACTION_TIMEOUT_MS', 5000);
    this.readTimeoutMs = milliseconds('READ_TIMEOUT_MS', 1500);
    this.readAnswerWaitMs = milliseconds('READ_ANSWER_WAIT_MS', 2500);
    this.writeAnswerWaitMs = milliseconds('WRITE_ANSWER_WAIT_MS', 6000);
    // One INSERT saves all sets, and PostgreSQL allows 65,535 values in it: 80 × 80 × 9 fit.
    this.maxExercises = wholeNumber('MAX_EXERCISES', 30, 1, 80);
    this.maxSets = wholeNumber('MAX_SETS', 30, 1, 80);
    this.maxBodyBytes = wholeNumber('MAX_BODY_BYTES', 100 * 1024, 1, 100 * 1024 * 1024);
    this.muscleGroups = attempt(
      () => readMuscleGroups(env.MUSCLE_GROUPS_FILE ?? 'config/muscle-groups.json'),
      {},
    );

    if (problems.length > 0) throw new Error(`Wrong settings: ${problems.join(' ')}`);
  }
}

/** Separate, because the migration needs no other setting. Never shows the value: it has a password. */
export function readDatabaseUrl(env: Environment): string {
  const url = env.DATABASE_URL ?? 'postgres://workout:workout@localhost:5432/workout';
  if (!URL.canParse(url) || !/^postgres(ql)?:\/\/[^/]/.test(url) || !isPercentEncoded(url)) {
    throw new Error(
      'DATABASE_URL must look like postgres://user:password@host:5432/name, percent-encoded.',
    );
  }
  // The driver lets other parameters replace settings of the API without a word. `options`, for
  // example, would remove the time limits.
  const parameters = [...new URL(url).searchParams];
  if (!parameters.every(([name, value]) => name === 'sslmode' && SSL_MODES.includes(value))) {
    const modes = new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(SSL_MODES);
    throw new Error(`DATABASE_URL may have only the parameter sslmode, which must be ${modes}.`);
  }
  return url;
}

function isPercentEncoded(text: string): boolean {
  try {
    decodeURIComponent(text);
    return true;
  } catch {
    return false;
  }
}

function readMuscleGroups(path: string): MuscleGroups {
  let content: string;
  try {
    content = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`MUSCLE_GROUPS_FILE cannot be read: ${path}.`);
  }
  let groups: unknown;
  try {
    groups = JSON.parse(content);
  } catch {
    throw new Error(`MUSCLE_GROUPS_FILE is not valid JSON: ${path}.`);
  }
  if (!isMuscleGroups(groups)) {
    throw new Error(
      `MUSCLE_GROUPS_FILE must give each exercise a list of one or more groups, ` +
        `such as { "Squat": ["legs"] }: ${path}.`,
    );
  }
  return groups;
}

function isMuscleGroups(value: unknown): value is MuscleGroups {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (groups) =>
        Array.isArray(groups) &&
        groups.length > 0 &&
        groups.every((group) => typeof group === 'string' && group.trim() !== ''),
    )
  );
}
