# Architecture

The [ADRs](adr/) give the reasons for this design, and [api.md](api.md) gives the requests and answers. [01-business.md](01-business.md) explains the tags, such as [BRIEF]. Section numbers follow the arc42 template.

## 1. Introduction and goals

**Every personal record must be true.** A record comes from the best set logged for one client, exercise and period, and it always shows that set.

The API logs the workouts of a coach's clients, returns their history and records, and compares the records of two periods. A **workout** is what one request sends. It holds one or more **entries**, and an entry holds the sets of one exercise on one day.

| Rank | Goal | How it is checked |
| --- | --- | --- |
| 1 | Records are right. | 1,000 random histories are compared with a separate calculation, and no result may differ. |
| 2 | No set is lost or stored twice. | 100 entries sent together are all kept. One entry sent 10 times with the same key is kept once. |
| 3 | A long history stays fast. | With 10 requests at a time, 95% finish within 200 ms for a client with 50,000 entries. |

When two goals conflict, the higher one wins.

## 3. Context and scope

**People never call the API themselves.** They use an app, and the app sends the requests.

![C4 level 1: the coach and the client use a calling app, which sends requests to the Workout Logging API](diagrams/c4-level-1-context.png)

The diagram shows who uses the system and what is outside our scope.

| Element | What it does | Why it is there |
| --- | --- | --- |
| Coach | The coach reads the history and the records, and decides the next training weight. | [BRIEF] "allows coaches to track client workout metrics over time". [ASSUMPTION] The coach uses records for this decision, and may also log workouts. |
| Client | The client trains and logs the sets. | [BRIEF] "Create an entry with: userId, date, exerciseName, sets". [ASSUMPTION] `userId` is the client. |
| Calling app | It sends the client's training day, and a key that marks a resend. | Only the caller knows the day ([ADR 0001](adr/0001-date-is-the-training-day.md)) and whether a request is a resend ([ADR 0003](adr/0003-resend-key-on-entries.md)). |
| Workout Logging API | It keeps every logged set and finds the records. | [BRIEF] "Build a Workout Logging API" |

There is no login. [BRIEF] "No authentication required — pass userId as a parameter"

## 5. Building blocks

### Containers

**The database stores entries and sets, but never records.** A record therefore cannot be out of date.

![C4 level 2: the API service, the migration service, the database and the muscle group file](diagrams/c4-level-2-containers.png)

The diagram shows what runs, and what must happen before the API starts.

| Element | What it does | Why it is there |
| --- | --- | --- |
| Calling app | It sends HTTP requests to the API service. | It is outside our scope. |
| API service | It checks input, saves workouts, and finds records when they are asked for. | It uses NestJS, and the Drizzle library for data access ([ADR 0008](adr/0008-nestjs-and-drizzle.md)). |
| Database | PostgreSQL keeps one row for each entry and one row for each set. | It calculates decimals exactly and saves several exercises in one transaction ([ADR 0002](adr/0002-postgresql-records-computed-on-read.md)). |
| Migration service | It updates the tables once, then stops. | The API needs the right tables before it starts ([section 7](#7-deployment)). |
| Muscle group file | `config/muscle-groups.json` lists the muscle groups of each exercise. | [BRIEF] "mapping should be configurable (not hardcoded in business logic)" |

### Modules of the API service

**No module calls `workouts` or `records`, the two feature modules.**

![C4 level 3: two feature modules, four modules with shared rules, and the config and database modules](diagrams/c4-level-3-api-modules.png)

The diagram shows which module may call which. The table under [Containers](#containers) describes Calling app, Muscle group file and Database.

| Element | What it does | Why it is there |
| --- | --- | --- |
| `workouts` | It logs workouts, recognises a resend and reads the history. | [ADR 0003](adr/0003-resend-key-on-entries.md), [ADR 0007](adr/0007-history-pages-use-a-cursor.md) |
| `records` | It finds the three records and compares two periods. | [ADR 0002](adr/0002-postgresql-records-computed-on-read.md) |
| `exercises` | It normalises names, which means lower case and no extra spaces. It also finds muscle groups. | [ADR 0006](adr/0006-exercise-names-and-muscle-groups.md) |
| `units` | It holds the only list of units, and it converts weights. | [ADR 0005](adr/0005-exact-decimal-weights.md) |
| `training-day` | It checks days, and it decides whether a period is unfinished. | [ADR 0001](adr/0001-date-is-the-training-day.md) |
| `requests` | It checks `userId`, writes the logs, and gives every error the same format. | [ADR 0004](adr/0004-invalid-input-is-refused.md), [section 8](#8-logging) |
| `config` | It reads and checks all settings and the muscle group file once, at start. | [BRIEF] "configuration management" |
| `database` | It holds the table definitions and the connections. | [ADR 0008](adr/0008-nestjs-and-drizzle.md) |

Only these calls are allowed between modules:
- Both feature modules call `exercises`, `units`, `training-day`, `requests` and `database`.
- `workouts` calls `config` for the limits of 30 exercises in a request and 30 sets in an exercise.
- `exercises` and `database` call `config`. Shared modules make no other calls to each other.

The start-up code sets the body size limit from `config`. It also uses `requests` for the logs, unknown paths and unexpected failures.

**To add stone,** add one line to `src/units/units.ts`. Input checks, error messages and the `unit` parameter take the list from there, and the database has no list of units. The documentation changes too.

**To change a muscle group,** edit `config/muscle-groups.json` and restart the API. No code changes.

## 6. Main flows

**Every expected answer to a write says whether the workout was saved, refused or not confirmed.** The app keeps the key of a workout until it gets 200 or 201.

### Flow 1: log a workout

![Flow 1: the request is checked, then saved in one transaction, or refused](diagrams/flow-1-log-a-workout.png)

The diagram shows that a request is stored completely or not at all.

| Step | What happens | What the caller sees if it fails |
| --- | --- | --- |
| 1. Send the workout | The app sends one or more exercises. It may add a key in the `Idempotency-Key` header. | If no answer arrives, only a resend with the same key is safe. |
| 2. Check and convert the input | The API checks every field, calculates the exact kg and normalises the names. | The caller gets 400 or 413. |
| 3. Answer 400 or 413 | A 400 lists every error. If one of three exercises is wrong, none of the three is stored. A 413 means that the body is too large. | The corrected request may use the same key. |
| 4. Insert the first entry | The API takes a connection, opens a transaction and inserts one entry. | If the key is already used, flow 2 decides the answer. |
| 5. Insert the sets and the other entries | The API keeps the order in which they were sent. | Nothing is stored, and the caller gets 503 or 500. |
| 6. Commit | The whole workout becomes visible at once. | The caller gets 503 or 500. Only a resend with the same key is safe. |
| 7. Answer 201 | The caller gets the saved entries with their ids. | If this answer is lost, a resend with the same key gets 200. |
| 8. Answer 503 | It is not confirmed whether the workout was saved, because the connection may be lost during the commit. | The caller waits 1 second, then does what the message says. |

### Flow 2: resend with the same key

![Flow 2: a resend gets 201, 200, 422 or 503](diagrams/flow-2-resend.png)

The diagram shows that copies with one key store one workout. The "first copy" is the one that inserts its entry first, not the one that was sent first. If it was saved earlier, step 4 is already done. The checks of flow 1 apply to every copy.

| Step | What happens | What the caller sees if it fails |
| --- | --- | --- |
| 1. The app sends copies with the same key | The app creates one key for the workout. The copies may arrive together or much later. | Without a key, each copy is stored as another workout. |
| 2. The first copy inserts its first entry | The database accepts one first entry for each client and key, so only this copy is stored. | If this copy fails, one waiting copy takes its place. |
| 3. The other copies try the same and wait | They wait while the first copy is running. | The caller gets 503, as in step 8. |
| 4. The first copy is saved and gets 201 | The API saves the rest and commits. The caller gets the new entries. | The write is not confirmed. Only a resend with the same key is safe. |
| 5. The other copies read and compare | The API reads the stored entries and compares them with each copy. | The caller gets 503 or 500, and may send again with the same key. |
| 6. The same content gets 200 | The caller gets the stored entries. Of 10 copies sent together, one normally gets 201 and nine get 200. | A resend gets 200 again. |
| 7. Other content gets 422 | The content differs, for example 105 kg instead of 100 kg. The stored 100 kg does not change. | A resend gets 422 again. |
| 8. A wait over 1 second gets 503 | A copy does not wait longer for a first copy that is slow or hangs. Its write is not confirmed. | The caller sends again after 1 second with the same key. |
| 9. A first copy over 5 seconds gets 503 | The database stops it, and its write is not confirmed. A slow copy that finishes earlier gets 201. | The caller sends again with the same key. |
| 10. A resend gets 201 once the key is free | The resend repeats steps 2 and 4, so the workout is stored once. | It gets 503 if the key is still held, or 200 if a copy was saved after all. |

### Flow 3: compare the records of two periods

![Flow 3: one statement finds the best sets of both periods](diagrams/flow-3-compare-periods.png)

The diagram shows that an empty or unfinished period is a normal answer, not an error.

| Step | What happens | What the caller sees if it fails |
| --- | --- | --- |
| 1. Ask for two periods | The app sends the client, the exercise name, and the first and last day of each period. | The app may ask again. |
| 2. Check the request | Every day is needed, and no period may end before it starts. | The caller gets 400. |
| 3. Answer 400 | The answer lists every error in the request. | The caller corrects the request. |
| 4. Find the best sets of both periods | One statement finds the heaviest set, the highest volume (reps times weight) and the best estimated one-repetition maximum. If sets are equal, the earliest wins. | The caller gets 503 if no connection is free, and 500 if something unexpected fails. |
| 5. Convert and round the values | Rounding comes after the winner is chosen, so it never changes the winner. | This step has no expected failure. |
| 6. Add a message to a period without records | The period gets `records: null` if it has no set of at least one rep. | This is not a failure. |
| 7. Mark an unfinished period | A period is `unfinished` until its last day has ended everywhere on Earth. | This is not a failure. |
| 8. Answer 200 | The caller gets both periods with their dates, records and source sets. | The app may ask again. |
| 9. Answer 503 | The server is busy. | The app may ask again after 1 second. |

Two other cases have no diagram:
- **Reading the history** needs only one check and one query ([ADR 0007](adr/0007-history-pages-use-a-cursor.md)).
- **Logging a workout late** is flow 1 with an older date. Records are found when they are read, so every read after the 201 counts the late workout.

## 7. Deployment

**`docker compose up` is the only command needed to start everything.** It starts three services in this order:

1. The database runs `postgres:18.6-alpine`.
2. The migration service uses the same image as the API. It needs only the database settings.
3. The API service starts only if the migration service succeeded. `config/muscle-groups.json` is mounted into it.

[DECIDED] The owner's reason: "`docker compose up` is still enough, and running several servers needs no change."

Without Docker, `npm run migrate` updates the tables.

## 8. Logging

**The `requests` module writes one JSON line for each request, with the logger built into NestJS and no extra library.** The line holds a request id, the method, the path without its query, the status and the duration. An unexpected error also logs its stack trace with the same request id. The logs never contain the workout, the `userId` or the key. [DECIDED] The owner's reason: "This is enough to trace an error without copying client data into the logs."

## 9. Decisions

**Each important decision has one ADR.**

| ADR | Conclusion |
| --- | --- |
| [0001](adr/0001-date-is-the-training-day.md) | `date` is the day the client trained, and it is never converted. |
| [0002](adr/0002-postgresql-records-computed-on-read.md) | PostgreSQL keeps one row for each set, and records are found when they are read. |
| [0003](adr/0003-resend-key-on-entries.md) | An optional key marks a resend, and it is stored on the entries. |
| [0004](adr/0004-invalid-input-is-refused.md) | A wrong request is refused as a whole, with every error at once. |
| [0005](adr/0005-exact-decimal-weights.md) | Weights are exact decimals, and they are rounded only for display. |
| [0006](adr/0006-exercise-names-and-muscle-groups.md) | An exercise is its normalised name, and muscle groups are in a file. |
| [0007](adr/0007-history-pages-use-a-cursor.md) | A history page starts after the last entry read, so existing entries are never repeated or skipped. |
| [0008](adr/0008-nestjs-and-drizzle.md) | The API uses NestJS, and Drizzle for data access. |

## 11. Known limits

**Some wrong input looks valid, and entries cannot be corrected or deleted.**

| Limit | Effect | Source |
| --- | --- | --- |
| A wrong but valid day cannot be detected. | The set counts in the wrong period. | [ADR 0001](adr/0001-date-is-the-training-day.md) |
| A typing mistake such as 100 lb entered as 100 kg cannot be detected. | The misleading record stays, but its source set is shown. | [01-business.md](01-business.md#known-limits) |
| Two names for one exercise, or a typing mistake in a name, make two exercises. | The records are split, and each may miss the real best. | [Rule 17](01-business.md#rules) |
| The time of training is not kept. | Two sessions on one day cannot be put in order. | [ADR 0001](adr/0001-date-is-the-training-day.md) |
| A request sent twice without a key is stored twice. | The history shows it twice. Records stay right, because an equal set does not beat the first. | [ADR 0003](adr/0003-resend-key-on-entries.md) |
| Speed was measured without HTTP or application code. | Comparing two months of very light weights took 92 ms, and 111 ms in a harder case. A load test will replace these. | [ADR 0002](adr/0002-postgresql-records-computed-on-read.md) |
| The largest allowed request took 219 to 351 ms to save. | This is over 200 ms, but goal 3 is measured with entries of 4 sets. | [ADR 0004](adr/0004-invalid-input-is-refused.md) |
| Changing a muscle group needs a restart. | A coach cannot do it, and two servers may differ. | [ADR 0006](adr/0006-exercise-names-and-muscle-groups.md) |
| A late entry can belong to a history page that was already read. | It appears only after a reload. | [ADR 0007](adr/0007-history-pages-use-a-cursor.md) |
