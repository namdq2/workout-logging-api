# 0003. The caller marks a resend with a key, stored on the entries

Status: accepted, 2026-12-29. Tags and rules: [01-business.md](../01-business.md). Goals: [02-constraints.md](../02-constraints.md).

## Context

- [BRIEF] "Concurrent writes: same user logging same exercise at same time"
- Two identical entries are two efforts, and a resend is kept once. Content alone cannot tell them apart, so the sender must say it (rule 9). No field in the brief does this.
- Different writes at the same time are already safe: each one only adds rows ([ADR 0002](0002-postgresql-records-computed-on-read.md)).

## Options

1. **One key per request, stored on its entries.**
2. **One key per request, in its own table** with a copy of the content.
3. **One key per entry**, inside the body.

## Decision

Option 1. The key is optional.

- **Key:** the `Idempotency-Key` header, 1 to 100 characters, compared exactly as sent. An empty or longer key gets 400. It belongs to one client, so two clients may use the same key. It never expires.
- **Stored:** each entry has the key, or nothing, and its position in the request. Client, key and position are unique together. Entries without a key never conflict.
- **A request is accepted or refused as a whole.** If any part is invalid, nothing is stored and all errors are returned together, within the limits of [ADR 0004](0004-invalid-input-is-refused.md).

**One write**
1. Validate. If anything is wrong, answer 400. The key stays unused, so the corrected request may use it.
2. In one transaction, insert the first entry **alone**, doing nothing if the key is taken.
3. Inserted: add its sets and the other entries, and commit.
4. Not inserted: read the stored entries **in a separate statement** and compare them with the request.

| Outcome | Answer |
| --- | --- |
| Saved now | 201 and the entries |
| Resend with the same content | 200 and the same entries, with the same ids |
| Same key, different content | 422. The message says the key was already used for a workout with other content, that nothing was changed, and that a new key adds another workout and does not correct the first. It lists the stored entry ids. |
| The first copy is still running, or no connection is free | 503 with `Retry-After: 1`: "Not confirmed. Send again with the same key." |
| The first copy itself goes over the 5 s limit below, or the database cannot be reached | The same 503. It is not confirmed whether the workout was saved, because the connection may be lost during the commit. |
| A write without a key meets one of these limits | 503 with `Retry-After: 1`: "Not confirmed. Check the history before sending again." |
| A write fails unexpectedly | 500. It is also not confirmed, so the caller does the same as after a 503. |
| A read finds no free connection, or the database cannot be reached | 503 with `Retry-After: 1`: "The server is busy. Try again." |
| A read goes over its limit below | 503 without `Retry-After`: "The read took too long." The same read would probably be slow again, and more copies of it would only add load. |

**The database cannot be reached** when a connection cannot be opened, is lost, or gets no answer. A failure in one request must never stop the API.

**How the API survives a lost connection.** `pool.on('error')` covers only connections that nobody is using. An error on a connection in use stops the whole Node process.
- Each connection gets its own error listener, added in `pool.on('connect')`.
- After a lost connection, Drizzle also tries a rollback, which fails too. The caller then sees the error of the rollback, which has no database error code. This must still give 503, not 500.
- The API takes the connection from the pool itself and runs the Drizzle transaction on it. It always gives the connection back, or closes it after an error. If Drizzle takes the connection and `begin` fails, version 0.45.4 never gives it back. Ten such failures would leave the API without connections until a restart.
- Three tests are required: a transaction that goes over `transaction_timeout`, a connection lost in the middle of a transaction, and a database that hangs at `begin` and then runs again. In each, the request gets 503. The next request is answered, in the third test once the database runs again.

The last five rows were added on 2026-12-29, when the API contract was written. The first version covered only a resend. The lost connection was added later the same day, when the architecture was reviewed. The limit for reads, the 500, and the database that does not answer, came from a design review on the same day. The numbers for reads and for the API's own wait were chosen after it.

**Time limits**

| Limit | Value | Why |
| --- | --- | --- |
| Waiting for the first copy (`lock_timeout`) | 1 s | A write normally takes a few milliseconds |
| Whole transaction (`transaction_timeout`) | 5 s | A copy that hangs cannot hold the key longer |
| Waiting for a free connection, pool of 10 | 2 s | Fail clearly instead of queueing without end |
| One read (`statement_timeout`) | 1.5 s | Shorter than the 2 s wait for a connection. A stopped read loses nothing. |
| The API's own wait for an answer | 2.5 s for a read, 6 s for a whole write | 1 s longer than the database limits. A database that hangs cannot apply its own limits. The API closes that connection and does not use it again. |

The owner's reason for the read limit:

> 1.5 seconds is shorter than the 2 second wait for a connection, so 10 stuck reads do not make a waiting write get 503.

This holds for 10 stuck reads. If more reads wait in front of the write, it may wait for a second round, about 3 seconds, and still get 503. The load test checks both numbers with 30 stuck reads, and shows whether reads and writes need separate pools.

A waiting copy holds a connection, so the 1 s limit also protects the pool. Each write uses one connection only. If it needed a second one, waiting copies could block the copy they wait for.

We use 503 where the [draft standard for this header](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) suggests 409. [ASSUMPTION] Some apps treat every 4xx as final and would drop the workout. Risk: monitoring counts these as server errors.

## Reason

The owner's reason:

> Only the caller knows whether this is a resend or another workout, so the caller must say so. A key on the entries is saved or lost together with the sets, and there is no second copy to drift. It is optional, because a request with only the brief's fields must work.

## Trial

PostgreSQL 18.6, 3 exercises of 4 sets per request, a pool of 10. No HTTP. The two cases with a slow or hanging first copy used a smaller request, two entries without sets. The scripts were temporary, so these cases become tests in the repo.

| Case | Result |
| --- | --- |
| 10 copies at once | One 201, nine 200, one workout |
| 10 copies, the first fails | Exactly one waiting copy saves it |
| 100 kg becomes 105 kg, or one exercise more or fewer | 422, nothing changed |
| Client or database killed before commit | Nothing left behind, the resend gets 201 |
| First copy hangs, resend every second | Refused twice, saved after 5.0 s |
| First copy takes 3 s, nine copies wait | All nine get the time limit after 1 s. 100 other writes are all kept, the slowest in 1.1 s |
| 100 different requests at once | All 100 kept, in 68 ms |

**Lost connections**, tried on 2026-12-29 with drizzle-orm 0.45.4, pg 8.23.1 and Node 22. Each case ran in its own process, once while a statement ran and once between two statements.

| Case | Only `pool.on('error')` | With a listener on each connection |
| --- | --- | --- |
| The transaction goes over `transaction_timeout` | The process stops | Error of the rollback without a code. The next query works. |
| The server ends the connection | The process stops | The same |
| The database is killed, then started again | The process stops | The same |

**The database hangs at `begin`**, with a pool of 2, a listener on each connection, and two transactions at once. When Drizzle took the connections, both were lost, and all 4 later queries failed although the database ran again. When our code took them and closed them after the error, all 4 worked.

**Why a separate statement:** a PostgreSQL statement sees only data committed before it started. A copy that claims the key and reads the entries in one statement started before the first copy committed. In the trial it found 0 rows. A second statement sees them. This needs the isolation level READ COMMITTED, the PostgreSQL default. At REPEATABLE READ, the insert of a waiting copy fails with an error instead.

## Consequences

- **Known limit: without a key, a request sent twice is stored twice.** Records stay right, but the history does not. The README's curl examples create a new key each time.
- **The README recommends a UUID, created when the form opens, not when Save is pressed.** Otherwise a double tap makes two keys and two workouts. The app keeps the key until it gets 200 or 201.
- **[ADR 0005](0005-exact-decimal-weights.md) and [ADR 0006](0006-exercise-names-and-muscle-groups.md) must not cause false refusals.** The request and the stored entry go through the same conversion before they are compared, and extra decimals are refused, not rounded.
- **Why not option 3:** in the trial, two requests with the same two entries in opposite order blocked each other, and one failed. It would fit better if valid parts of a bad request were kept.

**Moving to option 2, when editing entries is allowed.** An edited entry no longer matches its original request, so a late resend would get 422. Before the first edit: create the table, fill it from the entries, write to both, then compare with the table. This is cheap only while no entry has been edited. The API does not change.
