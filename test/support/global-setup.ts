import type { TestProject } from 'vitest/node';
import { startPostgres } from './postgres.js';

declare module 'vitest' {
  export interface ProvidedContext {
    postgresUrl: string;
  }
}

/** One PostgreSQL for the whole run. Its migrated database is copied for each test file. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  // Losing data after a power cut does not matter here.
  const container = await startPostgres(['max_connections=200', 'fsync=off']);
  project.provide('postgresUrl', container.getConnectionUri());
  return async () => {
    await container.stop();
  };
}
