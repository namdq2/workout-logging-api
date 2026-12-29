// The load test of goal 3: `npm run test:perf`. A number over 200 ms is marked and does not make
// the command fail. A wrong answer does.
import { cpus } from 'node:os';
import pg from 'pg';
import { logCase, readCases } from './cases.ts';
import { checkData, fillDatabase } from './data.ts';
import {
  dockerResources,
  otherContainers,
  removeEnvironment,
  startEnvironment,
} from './environment.ts';
import { measure, printResults, type Result } from './load.ts';
import { writeDuringStuckReads } from './stuck-reads.ts';

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    removeEnvironment();
    process.exit(1);
  });
}

async function run(): Promise<void> {
  console.log('Starting a separate copy of the API and the database...');
  const { apiUrl, databaseUrl } = startEnvironment();
  const database = new pg.Client({ connectionString: databaseUrl });
  // Without a listener, stopping the database on Ctrl-C would end the process before the clean-up.
  database.on('error', () => undefined);
  await database.connect();
  try {
    console.log('Filling the database...');
    await fillDatabase(database);
    console.log(await checkData(database));
    console.log(`Computer: ${cpus()[0]?.model}, ${cpus().length} cores, Node ${process.version}`);
    console.log(`Docker: ${dockerResources()}`);
    console.log(`Other running containers: ${otherContainers().join(', ') || 'none'}`);

    const results: Result[] = [];
    // Logging comes last, because it changes what the reads must return.
    for (const testCase of [...(await readCases(apiUrl, database)), logCase(apiUrl)]) {
      results.push(await measure(testCase));
    }
    printResults(results);

    console.log('\nWrites while reads are stuck. At most 10 reads hold a connection at a time.');
    console.log('The others wait for one, and the writes wait behind them.\n');
    // The read limit was chosen for 10 stuck reads (ADR 0003). With 30, writes wait behind reads.
    for (const reads of [10, 30]) await writeDuringStuckReads(apiUrl, databaseUrl, reads);

    if (results.some(({ errors }) => errors > 0)) throw new Error('Some answers were wrong.');
  } finally {
    await database.end();
  }
}

try {
  await run();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  removeEnvironment();
}
