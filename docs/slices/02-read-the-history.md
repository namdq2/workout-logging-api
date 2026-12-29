# Slice 2. Read the history

**A caller reads the logged entries of one client, newest training day first, page by page.**

Read first: "Read the history" in [api.md](../api.md), [ADR 0007](../adr/0007-history-pages-use-a-cursor.md), [ADR 0006](../adr/0006-exercise-names-and-muscle-groups.md), and flow 2 in [architecture.md](../architecture.md#62-flow-2-read-the-history). If this file and an ADR differ, the ADR wins.

## Behaviour

`GET /workout-entries` with `userId`, `exerciseName`, `from`, `to`, `muscleGroup`, `limit`, `cursor` and `unit`, as in api.md.

## Acceptance criteria

Tests send real requests to the API with a real PostgreSQL, except H1.

| Id | Criterion |
| --- | --- |
| H1 | Unit tests: a cursor keeps its values, and a damaged, cut, empty or foreign cursor is refused. |
| H2 | The example in api.md gives exactly the answer shown there, apart from the ids. |
| H3 | Order: newest training day first, then the highest id. Sets are in the order sent. |
| H4 | `exerciseName` finds any part of the name, in any case. It is normalised like a stored name. |
| H5 | `%`, `_` and `\` in `exerciseName` are ordinary characters. |
| H6 | `from` and `to` include their days, work alone, and may be in the future. |
| H7 | `muscleGroup` finds every exercise of the group. A group that is not in the file gets 400 with the valid groups. An exercise without a group shows `[]`, and is not found by any group. |
| H8 | All filters together must match. |
| H9 | Weights are in the asked unit, rounded to 2 decimals. The original weight and unit are always shown. |
| H10 | Reading every page gives each entry exactly once, with several entries on one day at the border of a page. `nextCursor` is null on the last page, also when that page is full. |
| H11 | Entries logged between two pages, with older and newer days, never cause a repeated or missed older entry. |
| H12 | A cursor with another client or filter gets 400 with a message to start again. A filter that is equal after normalising, another `unit` and another `limit` are allowed. |
| H13 | 400 for: `limit` of 0, 101, 1.5 or text, `to` before `from`, a wrong day, a missing `userId`, an unknown parameter and a repeated parameter. All errors are listed at once. |
| H14 | Nothing found: 200, empty `entries`, `nextCursor` null and a `message`. |
| H15 | A read over 1.5 seconds gets 503 without `Retry-After`. The logs hold no `userId`, name or cursor. |
| H16 | One client never sees an entry of another client. |
| H17 | The page query uses the history index: with 20,000 entries, `EXPLAIN` of the real query shows no sequential scan of `entries`. |

## Files

This slice may change `src/workouts/` and add its own test files. It does not change `src/records/`, the shared modules, migrations, `package.json`, the lockfile, or test helpers of slice 1.

## Out of scope

Bulk logging, comparison, a total count, and any change to stored data.
