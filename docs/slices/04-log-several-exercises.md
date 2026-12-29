# Slice 4. Log several exercises at once

**A caller logs a whole workout of 1 to 30 exercises in one request, and it is saved whole or not at all.**

Read first: "Log several exercises" in [api.md](../api.md), [ADR 0003](../adr/0003-resend-key-on-entries.md), [ADR 0004](../adr/0004-invalid-input-is-refused.md), and flow 1 in [architecture.md](../architecture.md#61-flow-1-log-a-workout). If this file and an ADR differ, the ADR wins.

## Behaviour

`POST /workout-entries/bulk`, as in api.md. It uses the same checks and the same code for saving as `POST /workout-entries`.

## Acceptance criteria

Tests send real requests to the API with a real PostgreSQL.

| Id | Criterion |
| --- | --- |
| B1 | The example in api.md gives 201 and the answer shown there, apart from the ids. Ids follow the order sent. |
| B2 | One wrong exercise among three: 400, and none is stored. |
| B3 | Errors in several exercises are listed at once, each with its place, such as `entries[1].sets[0].unit`. |
| B4 | An empty `entries` and 31 exercises each give 400. For 31, there is one error and the items are not checked. 30 exercises of 30 sets are saved. |
| B5 | The same exercise twice gives two entries. |
| B6 | Same key, same content: 200 and the same ids, in the same order. |
| B7 | Same key with one exercise more, one fewer, another order, or a changed set in the last exercise: 422 with the ids of all stored entries. Nothing changes. |
| B8 | A key used for a bulk request and then for a single one, or the reverse, is compared by content: equal content gives 200, and other content gives 422. |
| B9 | 10 copies with one key at the same time: exactly one workout is kept. |
| B10 | A database failure while a later exercise is saved stores nothing, and a resend then saves everything. |
| B11 | Two requests with different keys and the same exercises in opposite order, sent together many times, never block each other and are all kept. |
| B12 | Records and history show the entries of a bulk request like any others. |
| B13 | Unknown fields, `sets` at the top level, and a day inside an exercise get 400. |
| B14 | The logs hold no `userId`, key, name or weight. |

## Files

This slice may change `src/workouts/` and add its own test files. It does not change `src/records/`, the shared modules, migrations, `package.json`, the lockfile, or existing test helpers.

## Out of scope

Storing the valid part of a wrong request, and several days or clients in one request.
