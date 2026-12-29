import {
  Injectable,
  ServiceUnavailableException,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { DrizzleQueryError, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { Settings } from '../config/settings.js';

/** What a query runs on: a connection, or a transaction on it. */
export type Queries = PgDatabase<NodePgQueryResultHKT>;

const BUSY = 'The server is busy. Try again.';
const READ_TOO_LONG = 'The read took too long.';

const QUERY_CANCELED = '57014';
const LOCK_NOT_AVAILABLE = '55P03';
const TRANSACTION_TIMEOUT = '25P04';
// Classes of errors that come from the state of the server: lost connection, out of resources,
// and stopped by an operator.
const UNAVAILABLE_CLASSES = ['08', '53', '57'];

/** Runs reads and writes with the time limits of ADR 0003, and turns their failures into a 503. */
@Injectable()
export class Database implements OnApplicationShutdown {
  private readonly pool: pg.Pool;

  constructor(private readonly settings: Settings) {
    this.pool = new pg.Pool({
      connectionString: settings.databaseUrl,
      max: settings.poolSize,
      connectionTimeoutMillis: settings.connectionWaitMs,
      options: [
        // A reused plan does not fit the dates of the next request (ADR 0002).
        '-c plan_cache_mode=force_custom_plan',
        `-c statement_timeout=${settings.readTimeoutMs}`,
        `-c transaction_timeout=${settings.transactionTimeoutMs}`,
      ].join(' '),
    });
    // An error without a listener stops the process. The pool covers only connections that nobody
    // uses, so each connection gets a listener too. The query that runs on it still fails.
    this.pool.on('error', () => undefined);
    this.pool.on('connect', (client) => client.on('error', () => undefined));
  }

  /** Runs one statement that only reads. */
  read<T>(work: (db: Queries) => Promise<T>): Promise<T> {
    return this.withConnection(work, this.settings.readAnswerWaitMs, (error) =>
      sqlState(error) === QUERY_CANCELED
        ? new ServiceUnavailableException(
            { detail: READ_TOO_LONG },
            { cause: 'The read went over its time limit.' },
          )
        : toException(error, BUSY),
    );
  }

  /**
   * Runs one transaction. `notConfirmed` is what the caller is told if nobody knows whether the
   * transaction was saved.
   */
  write<T>(notConfirmed: string, work: (tx: Queries) => Promise<T>): Promise<T> {
    // If the rollback of Drizzle fails too, its error replaces the one that says what happened.
    let firstError: unknown;
    const transaction = (db: NodePgDatabase) =>
      db.transaction(
        async (tx) => {
          // Only the limits for waiting and for the whole transaction apply to a write.
          await tx.execute(
            sql`select set_config('lock_timeout', ${String(this.settings.lockTimeoutMs)}, true),
                       set_config('statement_timeout', '0', true)`,
          );
          return work(tx).catch((error: unknown) => {
            firstError = error;
            throw error;
          });
        },
        // A waiting copy must see what the first copy committed (ADR 0003).
        { isolationLevel: 'read committed' },
      );
    return this.withConnection(transaction, this.settings.writeAnswerWaitMs, (error) =>
      toException(sqlState(firstError) === undefined ? error : firstError, notConfirmed),
    );
  }

  /** Fails if the database cannot be used. */
  async check(): Promise<void> {
    await this.read((db) => db.execute(sql`select 1`));
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }

  // The connection is taken here and not by Drizzle, which never gives it back if `begin` fails.
  private async withConnection<T>(
    work: (db: NodePgDatabase) => Promise<T>,
    waitMs: number,
    translate: (error: unknown) => unknown,
  ): Promise<T> {
    const client = await this.pool.connect().catch((error: unknown) => {
      throw translate(new NoAnswer(`No connection: ${connectionProblem(error)}.`));
    });
    let timer: NodeJS.Timeout | undefined;
    // A database that hangs cannot apply its own limits, so the API also stops waiting.
    const noAnswer = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new NoAnswer('The database did not answer.')), waitMs);
    });
    // Between two statements, only this event says why the server ended the connection.
    let connectionError: unknown;
    const keepError = (error: unknown) => (connectionError ??= error);
    client.on('error', keepError);
    let failed = true;
    try {
      const result = await Promise.race([work(drizzle({ client })), noAnswer]);
      failed = false;
      return result;
    } catch (error) {
      throw translate(sqlState(connectionError) === undefined ? error : connectionError);
    } finally {
      clearTimeout(timer);
      client.off('error', keepError);
      // After an error the state of the connection is not known, so it is closed.
      client.release(failed);
    }
  }
}

/** The database could not be reached, or did not answer. The message is safe to log. */
class NoAnswer extends Error {}

/** The code that the server gave, or undefined if the error does not come from the server. */
function sqlState(error: unknown): string | undefined {
  const original = error instanceof DrizzleQueryError ? error.cause : error;
  return original instanceof pg.DatabaseError ? original.code : undefined;
}

/** An error of Drizzle holds the values of the query, so it never leaves this file. */
function toException(error: unknown, unavailable: string): unknown {
  const busy = (cause: string) =>
    new ServiceUnavailableException({ detail: unavailable, retryAfter: 1 }, { cause });

  if (error instanceof NoAnswer) return busy(error.message);
  const state = sqlState(error);
  if (state === undefined && !(error instanceof DrizzleQueryError)) return error;

  // Only the server gives a code. Without one the connection was lost, and this may be the error
  // of the rollback that Drizzle tried afterwards.
  if (state === undefined) return busy('The connection to the database was lost.');
  if (state === LOCK_NOT_AVAILABLE) return busy('The database did not give a lock in time.');
  if (state === TRANSACTION_TIMEOUT) return busy('The transaction went over its time limit.');
  if (UNAVAILABLE_CLASSES.includes(state.slice(0, 2))) return busy(`Database error ${state}.`);
  return new Error('Unexpected database error', { cause: `Database error ${state}.` });
}

function connectionProblem(error: unknown): string {
  const { code, message } = error as { code?: string; message: string };
  return code ?? message;
}
