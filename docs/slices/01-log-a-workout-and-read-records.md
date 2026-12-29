# Slice 1. Log a workout and read its records

**A caller logs one exercise, and then reads the three personal records that it changed.** This slice also builds everything that later slices share.

Read first: [api.md](../api.md) and [architecture.md](../architecture.md) sections 5 to 8. All eight [ADRs](../adr/) apply. If this file and an ADR differ, the ADR wins.

## Behaviour

| Endpoint | Scope in this slice |
| --- | --- |
| `POST /workout-entries` | Everything in api.md, with and without `Idempotency-Key` |
| `GET /personal-records` | Everything in api.md: one period or the whole history, `unit`, and no data |
| `GET /health` | 200 or 503 |
| Any other path | 404 in the common error format |

## Shared parts built here

- **NestJS project** with the modules of architecture section 5.2: `workouts`, `records`, `exercises`, `units`, `training-day`, `database`, `config`, `requests`. Only the calls listed there are allowed between modules.
- **All libraries of the project.** Later slices do not change the lockfile. Versions are exact, and those of ADR 0008 are used.
- **All migrations of the project**, as SQL files made by drizzle-kit: both tables, every constraint and every index of ADR 0002, 0003 and 0007, including the history index.
- **Commands:** `npm run build`, `lint`, `test:unit`, `test:integration`, `migrate`, `start`. All exit with 0.
- **Database for integration tests:** `postgres:18.6-alpine` in Docker. Two checkouts can run their tests at the same time, so no port or name is fixed.
- **Settings** come from environment variables with working defaults, except that a wrong value stops the start. They cover the port, the database connection, the pool size, every time limit of ADR 0003, the limits of 30 exercises, 30 sets and 100 KB, and the path of the muscle group file.
- **`config/muscle-groups.json`** with common exercises, including Bench Press (chest) and Squat (legs). Face Pull is left out, so api.md stays true.
- **`.gitignore`** gets `node_modules`, `dist`, `coverage` and `.env`.

## Acceptance criteria

Every criterion has at least one automated test. "HTTP" means a test that sends real requests to the API with a real PostgreSQL.

**Unit**

| Id | Criterion |
| --- | --- |
| U1 | kg and lb convert exactly: 225 lb is 102.05828325 kg. Display rounds a half up: 22.125 gives 22.13. If the unit asked for is the original one, the original number returns. |
| U2 | Estimates compare without error: 30 kg × 20 reps equals 37.5 kg × 10 reps, and 225 lb × 8 equals 150 lb × 12 in volume. |
| U3 | Names: Unicode NFC, lower case, trimmed, single spaces, for any Unicode whitespace. Accents still separate two names. |
| U4 | Training day: the exact format, real calendar days, not before 1900-01-01, "today" at UTC+14. A period is unfinished until 12:00 UTC on the day after its last day. Both sides of each border are tested. |
| U5 | Input checks: every rule of api.md and ADR 0004, with the place of each error. |
| U6 | Settings: a wrong value or a wrong muscle group file stops the start with a clear message. |

**Logging, HTTP**

| Id | Criterion |
| --- | --- |
| L1 | The request example in api.md gives 201 and exactly the answer shown there, apart from the id. |
| L2 | Both the original weight and unit and the exact kg are stored. Zero reps and zero weight are stored. |
| L3 | Each of these gives 400 and stores nothing: missing, null or wrongly typed fields, a null date, a timestamp, 2026-02-30, a day in the future, a day before 1900, an empty `sets`, 31 sets, negative or fractional reps, negative weight, more than 3 decimals such as `1e-7`, over 5,000 kg after conversion, over 10,000 reps, a missing or unknown unit, an unknown field at any level, an empty or too long name or `userId`, a name of only Unicode spaces, NUL, and broken Unicode. |
| L4 | One 400 lists every error with its place. It holds at most 100 errors, and `detail` says that there are more. A list that is too long gives one error, and its items are not checked. |
| L5 | A timestamp as `date` gives the fixed message of ADR 0001. |
| L6 | Broken JSON, and JSON that is not an object, give 400 without `errors`. A body over 100 KB gives 413. Another `Content-Type`, or none, gives 415. |
| L7 | A key that is empty or over 100 characters gives 400. |
| L8 | Same key and same content: 200 and the same ids. The same content after conversion and normalising is still the same. Another client may use the same key. |
| L9 | Same key, other content: 422 with `entryIds`. Nothing changes. A changed weight, rep, date, name, set order and number of sets are each noticed. |
| L10 | A key used in a refused request can be used again after the correction. |
| L11 | 100 entries at the same time for one client and exercise: exactly 100 are kept, with 100 different ids. |
| L12 | 10 copies with one key at the same time: exactly 1 is kept, and every 200 and 201 has the same ids. |
| L13 | A failure after the first insert stores nothing. |

**Records, HTTP**

| Id | Criterion |
| --- | --- |
| R1 | The records example in api.md gives exactly the answer shown there, apart from the ids. |
| R2 | The three records can come from three different sets. Each shows its value, date and source set. |
| R3 | A set with zero reps never holds a record. If the period has no other set, `records` is null, with a message and status 200. |
| R4 | Ties: the earliest day wins, then the entry logged first, then the order in the request. A late entry with an earlier day takes the tie. |
| R5 | Both borders of a period count. The asked unit never changes the source set. |
| R6 | 400 for: a missing `userId` or `exerciseName`, only one of `from` and `to`, `to` before `from`, a wrong day or unit, an unknown parameter, and a repeated parameter. |
| R7 | 1,000 random histories, logged through the API, match the separate calculation below with 0 differences in value, date and source set. The data mixes kg and lb, ties, late entries, zero reps and days close to the end of a month. The seed is printed. |
| R8 | The records and `unfinished` are the same when the server process runs in `UTC`, `Asia/Ho_Chi_Minh` and `America/Los_Angeles`. |
| R9 | The two plan tests of ADR 0002: the real record query runs 12 times under a statement name, with `custom_plans = 12` and `generic_plans = 0`. |

**Failures.** The API runs as its own process, and the test checks that this process stays alive.

| Id | Criterion |
| --- | --- |
| F1 | A write that waits over 1 second for a running copy gets 503 with `Retry-After: 1`. |
| F2 | A write over 5 seconds gets 503 with `Retry-After: 1`, and nothing is stored. |
| F3 | A connection lost in the middle of a write gets 503, although the error of the rollback has no code. A resend with the same key is kept once. |
| F4 | A database that hangs at `begin`, more often than the pool has connections, and then runs again: the requests get 503, and later requests work. |
| F5 | A read over 1.5 seconds gets 503 without `Retry-After`. |
| F6 | No free connection within 2 seconds gets 503 with `Retry-After: 1`, for a read and for a write. |
| F7 | A database that cannot be reached: the API starts, `GET /health` and other requests get 503, and all recover when the database does. |
| F8 | The messages of a 503 are those of ADR 0003, for a write with a key, a write without a key, and a read. |
| F9 | An unexpected failure gives 500 without internal details. |
| F10 | On SIGTERM the API finishes a running request, then stops with code 0. |

**Logs**

| Id | Criterion |
| --- | --- |
| G1 | One JSON line for each request: request id, method, path without the query, status and duration. A 503 also has its cause. |
| G2 | After requests that succeed, are refused, get 422, get 503 and fail in the database, the logs hold no `userId`, key, exercise name or weight that was sent. |

**Extension:** a test shows that a unit added to the list of units works in input checks, conversion and the `unit` parameter, with no other change.

## Separate calculation

It lives in `test/oracle/`, uses neither the code in `src/` nor its libraries, and is written only from the documents.

```ts
export interface OracleSet { reps: number; weight: string; unit: 'kg' | 'lb' }
export interface OracleEntry { id: number; date: string; exerciseName: string; sets: OracleSet[] }
// `entries` are those of one client. The result equals `records` in the answer, or null.
export function expectedRecords(entries: OracleEntry[], exerciseName: string,
  period: { from: string; to: string } | null, unit: 'kg' | 'lb'): ExpectedRecords | null
// The same seed always gives the same histories. Entries are in the order they are logged.
export function randomHistory(seed: number): { entries: Omit<OracleEntry, 'id'>[]; exerciseName: string;
  periods: ({ from: string; to: string } | null)[] }
```

## Out of scope

`POST /workout-entries/bulk`, `GET /workout-entries`, `GET /personal-records/comparison`, the image of the API, the load test and README.md. The code for saving takes a list of entries, so slice 4 adds no second way to save.
