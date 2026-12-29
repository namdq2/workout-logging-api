# 0002. PostgreSQL, one row per set, records determined on read

Status: accepted, 2026-12-29. Tags and rules: [01-business.md](../01-business.md). Goals: [02-constraints.md](../02-constraints.md).

## Context

- [BRIEF] "MongoDB or PostgreSQL (justify your choice, explain schema design and indexing strategy)"
- [BRIEF] "endpoints must perform well with 50,000+ workout entries per user"
- Records must always match the history (rule 19). Being right ranks above being fast.
- [ADR 0001](0001-date-is-the-training-day.md) needs a logging order that is unique and never changes.

## Options

1. **PostgreSQL, one row per set.** Records are found when they are read. Nothing about a record is stored.
2. **PostgreSQL, bests stored on each entry.** Each entry keeps its own best set for each record type.
3. **MongoDB, one document per entry.** Sets are inside the entry, with bests stored as in option 2.

## Decision

Option 1.

- **`entries`**: `id` from a database sequence, client, exercise, training day, time received (UTC).
- **`sets`**: entry `id` and set number as the key, reps, weight and unit as entered, weight in kg as an exact decimal. Client, exercise and training day are copied from the entry, because an index covers only one table.
- **Indexes on `sets`**: client and exercise, then the training day; and one more per record type, on client, exercise, value, training day, entry `id` and set number. Sets with zero reps are left out (rule 14).
- **Reading a record**: take the first set in the order value, training day, entry `id`, set number. This is rule 18, and that row is the source set. One statement answers a whole request, so all records come from the same moment.
- **Comparing estimated 1RM**: use `kg × (30 + reps)`. 30 × 50 and 37.5 × 40 are both exactly 1500. Divide by 30 only for display.
- **Writing**: one transaction for the whole request. Entry ids follow the order sent. No record is read or updated.

[ADR 0005](0005-exact-decimal-weights.md) covers weights, and [ADR 0006](0006-exercise-names-and-muscle-groups.md) covers how an exercise is identified.

**The copied columns cannot drift.** A foreign key from `sets` covers entry `id`, client, exercise and training day together, and all four are NOT NULL. `entries` needs a unique constraint on the same four columns for this. We tested it on PostgreSQL 18.6:
- a set that differs from its entry, or has no day, is refused
- changing the day on the set only, or on the entry only, is refused
- if editing is allowed later, the key gets `ON UPDATE CASCADE`. Changing the entry then changed its sets in the same statement.

**The database also refuses wrong values.** The kg must be 0 to 5,000 and the reps 0 to 10,000. This also stops `NaN`, which PostgreSQL sorts above every number, so it would hold a record for good. The input checks of [ADR 0004](0004-invalid-input-is-refused.md) come first, and this protects against a mistake in them. Added on 2026-12-29, after a design review.

## Reason

The owner's reason:

> Records that are not stored cannot be out of date, and being right ranks above being fast. Option 2 is faster, but option 1 is already under 200 ms. PostgreSQL calculates decimals exactly, provides sequence numbers, and writes several exercises in one transaction with nothing extra to set up.

## Measurements

95th percentile, 10 requests at a time. Every answer matched a separate calculation.

| | Option 1 | Option 2 | Option 3 |
| --- | --- | --- | --- |
| Three all-time records | 4 ms | 3 ms | 11 ms |
| This month and last month | 15 ms | 10 ms | 29 ms |
| Two months of very light training | **92 ms** | 34 ms | 60 ms |
| Two halves of the whole history | 15 ms | 12 ms | 52 ms |
| Log one entry of 4 sets | 6 ms | 7 ms | 8 ms |

- **Conditions:** PostgreSQL 18.6 and MongoDB 8.0 in Docker on an Apple M1 Pro, with 2 CPUs shared with other idle containers. One client with 50,000 entries of 4 sets, half for one exercise, and 50,000 entries from other clients. Spreading them over five years is our assumption.
- **Limits:** database and driver only, **no HTTP and no application code**. The scripts were temporary and are not in the repo. The load test replaces these numbers.
- **Harder cases for option 1, two light months:** 127 ms on PostgreSQL 17, 111 ms with weights in steps of 0.1.
- **Rejected:** only the training day index, 423 ms for all-time records. Copying a period before choosing, 400 ms for the two halves.
- **Also rejected: storing the best of each day**, per client, exercise and record type.
  - It took 109 ms for the two halves, against 15 ms for option 1. Every write must update one more table. Editing or deleting the best set means scanning that day's sets again.
  - The real reasons not to store records: the brief compares any date range ([BRIEF] "Support comparing PRs across a time range"), so a stored record for each month or for all time cannot answer every request. The best of each day can, but it must still be combined on read, and calculating from the sets is already fast enough.
  - Concurrent writes are not the reason. An update that applies only when the new set is better handles them: 100 entries at the same time were all kept, with the right record.
  - It would fit a screen that shows the records of many clients at once. The brief does not ask for one.
- **100 entries at the same time:** options 1 and 3 kept all 100 and returned the new record. Option 2 was not tested.

## Conditions

1. **Record queries are planned for the real dates of each request.** By default PostgreSQL may reuse one general plan. In our check it did so from the 6th run, and the two halves took 86 ms instead of 0.5 ms for one request. Connections therefore set `plan_cache_mode = force_custom_plan`.
2. **A test detects a reused plan.** It runs the real comparison query 12 times on one connection, **under a statement name**. It then requires that name in `pg_prepared_statements`, with `custom_plans = 12` and `generic_plans = 0`. With the default setting our check showed 7 generic plans.
   - Corrected on 2026-12-29. The first version did not ask for a name. Unnamed statements are not listed in that view, so the test would have passed without checking anything. See [ADR 0008](0008-nestjs-and-drizzle.md).
3. **The load test includes two months of very light training**, the slowest case.
4. **The version is fixed at `postgres:18.6-alpine`**, in Docker and in tests. PostgreSQL 18 [added skip scans](https://www.postgresql.org/docs/18/release-18.html), which these queries use. Before a major upgrade, measure again. Text keys use the `C` collation, so a change of operating system cannot reorder them.

## No cache

Added on 2026-12-29, after a design review.
- **It is not needed.** Without one, the slowest case above took 92 ms and the others at most 15 ms.
- **It could be correct.** Entries are never edited or deleted, so the number of entries of a client and exercise could be part of the cache key. A cache without such a check could return an old record.
- **When to look again:** real traffic repeats the same slow reads between two writes.

## If record reads are too slow

**When:** record reads through HTTP go over 200 ms, and the plans have been checked first.
**First, choose the index by the size of the period.** A short period is read through the training day index, and a long one through the record indexes. This stores nothing new, so it is easy to undo. In the design review, the day index took 30 ms for two light months, against 105 ms for the current query. It is slow for long periods, as measured above. Both ways must pass the goal 1 check with 0 differences.
**Then, if that is not enough, move to option 2.** How: (1) add the best values and set numbers to `entries`; (2) fill them for new entries in the same transaction; (3) fill old entries from their sets; (4) run both methods on the goal 1 histories and require 0 differences; (5) switch reads, then remove the old indexes. The API does not change and no data is lost.
**Price:** the winner is then partly chosen when writing, so a mistake there is stored. Editing must recalculate the entry.

## Why not MongoDB

**The strongest case for it:** an entry with its sets is one natural document. Logging one exercise needs no transaction, no columns are copied, and all three goals can be met. The independent reviewer said it "loses narrowly".
**Why we still did not choose it:** a request with several exercises needs a transaction, and so a replica set. The logging order needs a counter we write ourselves. To rank by index, each entry must store its own bests, which is the price of option 2. Moving there later would be expensive: schema, queries and transactions all change.

## Other consequences

- In the design review, two light months took 946 ms for one client with 500,000 entries (95th percentile, 10 at a time, no HTTP). This is ten times the size in goal 3.
- The four indexes on `sets` take about three times the space of the table.
- If two equal sets are logged at the same moment, the lower `id` may be saved second and become the source set. The value and date do not change.
- The training day must be read as text. Some drivers turn it into a local time, which can move it by a day.
