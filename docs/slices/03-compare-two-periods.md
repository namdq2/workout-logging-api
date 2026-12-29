# Slice 3. Compare two periods

**A caller gets the records of two periods in one answer, taken at the same moment.**

Read first: "Compare two periods" in [api.md](../api.md), [ADR 0001](../adr/0001-date-is-the-training-day.md), [ADR 0002](../adr/0002-postgresql-records-computed-on-read.md), and flow 3 in [architecture.md](../architecture.md#63-flow-3-compare-the-records-of-two-periods). If this file and an ADR differ, the ADR wins.

## Behaviour

`GET /personal-records/comparison` with `userId`, `exerciseName`, `from`, `to`, `compareFrom`, `compareTo` and `unit`, as in api.md.

## Acceptance criteria

Tests send real requests to the API with a real PostgreSQL.

| Id | Criterion |
| --- | --- |
| C1 | The example in api.md gives the same structure and values, apart from the ids and `unfinished`, which depends on the day of the test. |
| C2 | Each period has the same dates, records, source sets and message as `GET /personal-records` for that period. |
| C3 | One statement finds the records of both periods, so both come from the same moment. |
| C4 | One period, or both, may be empty: 200, `records` null and a message in each empty period. |
| C5 | The periods may overlap, be equal, have different lengths, and come in any order. |
| C6 | `unfinished` is decided for each period on its own, at 12:00 UTC on the day after its last day. |
| C7 | 400 for: each missing day, each period that ends before it starts, a wrong day or unit, a missing `userId` or `exerciseName`, an unknown parameter and a repeated parameter. All errors are listed at once, with the name of the parameter. |
| C8 | The 1,000 random histories of slice 1 match the separate calculation in `test/oracle/` for two periods, with 0 differences. |
| C9 | The answers are the same when the server process runs in `UTC`, `Asia/Ho_Chi_Minh` and `America/Los_Angeles`. |
| C10 | The plan test of ADR 0002 runs the real comparison query 12 times under a statement name, with `custom_plans = 12` and `generic_plans = 0`. |
| C11 | A read over 1.5 seconds gets 503 without `Retry-After`. The logs hold no `userId` or name. |

## Files

This slice may change `src/records/` and add its own test files. It does not change `src/workouts/`, the shared modules, migrations, `package.json`, the lockfile, or test helpers of slice 1.

## Out of scope

Calculating the difference between periods, and more than two periods.
