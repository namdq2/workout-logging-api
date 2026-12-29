import { execFileSync } from 'node:child_process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    postgresUrl: string;
  }
}

/** Starts one PostgreSQL on a free port. Its default database is migrated once and then copied. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer('postgres:18.6-alpine')
    .withDatabase('migrated')
    // Losing data after a power cut does not matter here.
    .withCommand(['postgres', '-c', 'max_connections=200', '-c', 'fsync=off'])
    .start();
  const url = container.getConnectionUri();
  execFileSync('node', ['dist/migrate.js'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });
  project.provide('postgresUrl', url);
  return async () => {
    await container.stop();
  };
}
