import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { readDatabaseUrl } from './config/settings.js';

// Updates the tables once, then stops.
try {
  const client = new pg.Client({ connectionString: readDatabaseUrl(process.env) });
  await client.connect();
  try {
    await migrate(drizzle({ client }), {
      migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
    });
  } finally {
    await client.end();
  }
  console.log('The tables are up to date.');
} catch (error) {
  console.error('The migration failed.', error);
  process.exitCode = 1;
}
