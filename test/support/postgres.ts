import { execFileSync } from 'node:child_process';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

/** Starts PostgreSQL on a free port, and creates the tables in its default database. */
export async function startPostgres(options: string[] = []): Promise<StartedPostgreSqlContainer> {
  const container = await new PostgreSqlContainer('postgres:18.6-alpine')
    .withDatabase('migrated')
    .withCommand(['postgres', ...options.flatMap((option) => ['-c', option])])
    .start();
  execFileSync('node', ['dist/migrate.js'], {
    env: { ...process.env, DATABASE_URL: container.getConnectionUri() },
    stdio: 'inherit',
  });
  return container;
}
