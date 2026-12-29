# Architecture

This document follows the [arc42](https://arc42.org/overview) template and uses C4 diagrams. The [ADRs](adr/) give the reasons for the design, and [api.md](api.md) gives the requests and answers. [01-business.md](01-business.md) explains the tags, such as [BRIEF].

## 1. Introduction and Goals

### 1.1 Requirements Overview

**The API logs the workouts of a coach's clients, returns their history, and finds their personal records.** The [rules](01-business.md#rules) are in a separate document. A **workout** is what one request sends. It holds one or more **entries**, one for each exercise.

| Requirement | What the system does | Endpoint |
| --- | --- | --- |
| Log a workout | It saves one or more exercises, in kg or lb. | `POST /workout-entries`, `POST /workout-entries/bulk` |
| Read the history | It filters by exercise, days and muscle group, and returns pages. | `GET /workout-entries` |
| Read personal records | It finds the heaviest set, the highest volume and the best estimated one-repetition maximum. | `GET /personal-records` |
| Compare two periods | It returns the records of both periods. | `GET /personal-records/comparison` |

### 1.2 Quality Goals

**Every personal record must be true.** A record comes from the best set logged for one client, exercise and period, and it always shows that set. When two goals conflict, the higher one wins. [Section 10](#10-quality-requirements) says how each goal is measured.

| Rank | Goal | Why it matters |
| --- | --- | --- |
| 1 | Records are right. | A wrong record can lead the coach to a wrong decision. |
| 2 | No set is lost or stored twice. | If sets can be lost, records cannot be trusted. |
| 3 | A long history stays fast. | [BRIEF] "endpoints must perform well with 50,000+ workout entries per user" |

### 1.3 Stakeholders

| Role | What they expect |
| --- | --- |
| Coach | Records that are right, with the set behind each one. |
| Client | Every logged set is kept, on the day it was trained. |
| Developer of the calling app | A clear contract, every error at once, and a safe way to send again. |
| Owner | A system that one person can build, explain and extend. |
| Reviewer of the assignment | A reason for each decision, and a project that starts easily. |

## 2. Architecture Constraints

**The brief fixes the platform, the data that must be stored, and the size of the history.** [02-constraints.md](02-constraints.md) has the full list with its effect on records.

| Technical constraint | Source |
| --- | --- |
| The API runs on NodeJS, and the database is MongoDB or PostgreSQL. | [BRIEF] "MongoDB or PostgreSQL (justify your choice, explain schema design and indexing strategy)" |
| The original weight and the kg value are both stored. | [BRIEF] "store a normalized value (kg) alongside the original" |
| There is no login. Anyone who can reach the API can read and add data for any client. | [BRIEF] "No authentication required — pass userId as a parameter" |
| One client may have 50,000 entries or more. | [BRIEF] "50,000+ workout entries per user" |

| Organisational constraint or convention | Source |
| --- | --- |
| One person does the work, and must be able to defend all of it. | [DECIDED], [BRIEF] "well enough to explain and extend it" |
| Everything starts with one command. | [DECIDED] The brief also accepts clear steps: [BRIEF] "must work with docker compose up" |
| Entries are never edited or deleted. | [DECIDED] The brief does not ask for it. |

## 3. Context and Scope

### 3.1 Business Context

**People never call the API themselves.** They use an app, and the app sends the requests. [ASSUMPTION]

![C4 level 1: the coach and the client use a calling app, which sends requests to the Workout Logging API](diagrams/c4-level-1-context.png)

| Element | What it does | Why it is there |
| --- | --- | --- |
| Coach | The coach reads the history and the records, and decides the next training weight. | [BRIEF] "allows coaches to track client workout metrics over time". [ASSUMPTION] The coach uses records for this decision, and may also log workouts. |
| Client | The client trains and logs the sets. | [BRIEF] "Create an entry with: userId, date, exerciseName, sets". [ASSUMPTION] `userId` is the client. |
| Calling app | It sends the client's training day, and a key that marks a resend. | Only the caller knows the day ([ADR 0001](adr/0001-date-is-the-training-day.md)) and whether a request is a resend ([ADR 0003](adr/0003-resend-key-on-entries.md)). |
| Workout Logging API | It keeps every logged set and finds the records. | [BRIEF] "Build a Workout Logging API" |

| The calling app sends | The calling app gets |
| --- | --- |
| A workout: the client, the training day, exercises and sets, and an optional key | The saved entries with their ids |
| History filters | One page of entries, newest training day first |
| An exercise, and one or two periods | The records of each period, with the source sets |

### 3.2 Technical Context

**There is one way in: HTTP.** The API calls no other system.

Logging sends JSON, with the key in the `Idempotency-Key` header. Reading puts its values in the URL. Results are JSON, and errors have one format ([ADR 0004](adr/0004-invalid-input-is-refused.md)).

## 4. Solution Strategy

**We store every set with its exact kg value, and find records only when they are asked for.** A record can then never be out of date.

| Goal | How the design reaches it | Details |
| --- | --- | --- |
| Records are right. | Records are never stored. Weights are exact decimals. The training day is never converted. | [ADR 0002](adr/0002-postgresql-records-computed-on-read.md), [ADR 0005](adr/0005-exact-decimal-weights.md), [ADR 0001](adr/0001-date-is-the-training-day.md) |
| No set is lost or stored twice. | A workout is saved whole or not at all, and an optional key marks a resend. | [ADR 0003](adr/0003-resend-key-on-entries.md) |
| A long history stays fast. | One index for each record type finds the best sets. History pages use a cursor. | [ADR 0002](adr/0002-postgresql-records-computed-on-read.md), [ADR 0007](adr/0007-history-pages-use-a-cursor.md) |

- **Technology:** PostgreSQL calculates decimals exactly. NestJS follows the brief, and Drizzle lets the owner read the SQL ([ADR 0008](adr/0008-nestjs-and-drizzle.md)).
- **Structure:** the code has one module for workouts and one for records. Both use small shared modules ([section 5.2](#52-level-2-api-service)).
- **One data model:** reads and writes use the same tables. A separate read model would be a second copy that could be wrong.

## 5. Building Block View

### 5.1 Whitebox Overall System

**The database stores entries and sets, but never records.** A record therefore cannot be out of date.

![C4 level 2: the API service, the migration service, the database and the muscle group file](diagrams/c4-level-2-containers.png)

| Element | What it does | Why it is there |
| --- | --- | --- |
| Calling app | It sends HTTP requests to the API service. | It is outside our scope. |
| API service | It checks input, saves workouts, and finds records when they are asked for. | It uses NestJS, and the Drizzle library for data access ([ADR 0008](adr/0008-nestjs-and-drizzle.md)). |
| Database | PostgreSQL keeps one row for each entry and one row for each set. | It calculates decimals exactly and saves several exercises in one transaction ([ADR 0002](adr/0002-postgresql-records-computed-on-read.md)). |
| Migration service | It updates the tables once, then stops. | The API needs the right tables before it starts ([section 7](#7-deployment-view)). |
| Muscle group file | `config/muscle-groups.json` lists the muscle groups of each exercise. | [BRIEF] "mapping should be configurable (not hardcoded in business logic)" |

### 5.2 Level 2: API service

**Three components do the main work: Workout logging writes, while Workout history and Personal records only read.**

![C4 level 3: two controllers, three main components and four shared components](diagrams/c4-level-3-api-components.png)

The diagram shows how a request reaches the database. The table under [section 5.1](#51-whitebox-overall-system) describes Calling app, Muscle group file and Database.

| Element | What it does | Why it is there |
| --- | --- | --- |
| Workouts controller | It takes a workout or the history filters, and it sends the answer. | [api.md](api.md) |
| Workout logging | It checks the whole workout and saves it in one transaction. It reads the stored entries only to compare a resend. | [ADR 0003](adr/0003-resend-key-on-entries.md) |
| Workout history | It filters the history and returns it in pages. | [ADR 0007](adr/0007-history-pages-use-a-cursor.md) |
| Records controller | It takes one or two periods, and it sends the answer. | [api.md](api.md) |
| Personal records | It finds the three records and compares two periods. | [ADR 0002](adr/0002-postgresql-records-computed-on-read.md) |
| Unit converter | It holds the only list of units, and it converts weights. | [ADR 0005](adr/0005-exact-decimal-weights.md) |
| Training day rules | It checks days, and it decides whether a period is unfinished. | [ADR 0001](adr/0001-date-is-the-training-day.md) |
| Exercise catalogue | It normalises names, which means lower case, no extra spaces and one encoding for accents. It also finds muscle groups. | [ADR 0006](adr/0006-exercise-names-and-muscle-groups.md) |
| Settings | It reads and checks all settings and the muscle group file once, at start. | [BRIEF] "configuration management" |

The shared components are in the modules `units`, `training-day`, `exercises` and `config`. Two more modules are not drawn. `requests` checks `userId`, writes the logs and gives every error the same format. `database` holds the table definitions and the connections.

Only these calls are allowed between modules:
- `workouts` and `records` call `exercises`, `units`, `training-day`, `requests` and `database`. No module calls `workouts` or `records`.
- `workouts` calls `config` for the limits of 30 exercises in a request and 30 sets in an exercise.
- `exercises` and `database` call `config`. Shared modules make no other calls to each other.

The start-up code sets the body size limit from `config`. It also uses `requests` for the logs, unknown paths and unexpected failures, and `database` for `GET /health`.

## 6. Runtime View

**Every expected answer to a write says whether the workout was saved, refused or not confirmed.** The app keeps the key of a workout until it gets 200 or 201.

### 6.1 Flow 1: log a workout

![Flow 1: the workout is checked, and the first insert shows whether it is new or a resend](diagrams/flow-1-log-a-workout.png)

| Step | What happens | What the caller sees if it fails |
| --- | --- | --- |
| 1. Send the workout | The app sends one or more exercises. It may add a key in the `Idempotency-Key` header. | If no answer arrives, a resend with the same key is safe. Without a key, the caller checks the history first. |
| 2. Pass the input on | Workout logging gets the unchecked input. It runs every check, with the help of the shared components. Settings gives the limits. | A body that is too large gets 413 before this step. |
| 3. Check the training day | The day must be valid, not in the future, and not before 1900. | The error is added to the 400. |
| 4. Normalise names, find muscle groups | The normalised name decides which exercise the sets belong to. The answer shows the muscle groups. | The error is added to the 400. |
| 5. Check the units and convert to kg | The exact kg is kept next to the original weight. | The error is added to the 400. |
| 6. Answer 400 | The answer lists every error. If one of three exercises is wrong, none of the three is stored. | The corrected request may use the same key. |
| 7. Insert the first entry, unless the key is taken | The database accepts one first entry for each client and key. A copy waits here while another copy is running. | The caller gets 503 after 1 second behind another copy, or after 2 seconds without a free connection. It gets 503 at once if no connection can be opened. |
| 8. Insert the sets and the other entries, then commit | The whole workout becomes visible at once. | The caller gets 503 or 500. It sends again with the same key, or checks the history first if it sent no key. |
| 9. Answer 201 | The caller gets the saved entries with their ids. | If this answer is lost, a resend gets 200. |
| 10. Read the stored entries, to compare | A second statement on the same connection reads the entries. | The caller gets 503 or 500, and may send again with the same key. |
| 11. Same: answer 200 | The caller gets the stored entries. | A resend gets 200 again. |
| 12. Other: answer 422 | The content differs, for example 105 kg instead of 100 kg. The stored 100 kg does not change. | A resend gets 422 again. A new key adds a second workout, and corrects nothing. |
| 13. Answer 503 | It is not confirmed whether the workout was saved. The server is busy, the write took over 5 seconds, or the database cannot be reached. | The caller waits 1 second. Then it sends again with the same key, or checks the history first if it sent no key. |

**Several requests at the same moment** ([ADR 0003](adr/0003-resend-key-on-entries.md)):
- Different workouts only add rows, so all of them are kept.
- Of 10 identical copies with one key, the copy that inserts its entry first is stored. Normally it gets 201 and the other nine get 200.
- If that first copy fails, one waiting copy takes its place. Without a key, each copy is stored as another workout.
- A workout logged late takes the same path with an older date. Every read after the 201 counts it.

### 6.2 Flow 2: read the history

![Flow 2: the filters and the cursor are checked, and one page is read](diagrams/flow-2-read-history.png)

| Step | What happens | What the caller sees if it fails |
| --- | --- | --- |
| 1. Ask for the history | The app sends the client, and any filters or cursor. | The app may ask again. |
| 2. Pass the filters on | Workout history gets the unchecked filters, and runs every check. | This step has no expected failure. |
| 3. Check the days | The last day may not come before the first. | The error is added to the 400. |
| 4. Normalise the name, check the group | Part of a name is enough. The muscle group must be in the file. | The error is added to the 400, with the valid groups. |
| 5. Check the unit | The unit only changes how weights are shown. | The error is added to the 400. |
| 6. Check the cursor | The cursor must belong to the same client and filters. | The error is added to the 400. |
| 7. Answer 400 | The answer lists every error in the request. | The caller corrects the request. |
| 8. Read one page of entries and their sets | The page starts after the last entry read. | The caller gets 500 if something unexpected fails. |
| 9. Convert and round the weights | Each set also keeps its original weight and unit. | This step has no expected failure. |
| 10. Find the muscle groups | They come from the file, not from a table. An exercise without a group gets an empty list. | This step has no expected failure. |
| 11. Answer 200 | The caller gets the entries and `nextCursor`, which is null on the last page. If nothing matches, there is a message. | The app may ask again. |
| 12. Answer 503 | No connection was free within 2 seconds, the read took over 1.5 seconds, or the database cannot be reached. | The app may ask again after 1 second, unless the read took too long. |

### 6.3 Flow 3: compare the records of two periods

![Flow 3: one statement finds the best sets of both periods](diagrams/flow-3-compare-periods.png)

The diagram shows that one statement finds all records. A request for one period takes the same path.

| Step | What happens | What the caller sees if it fails |
| --- | --- | --- |
| 1. Ask for two periods | The app sends the client, the exercise and both periods. | The app may ask again. |
| 2. Pass the request on | Personal records gets the unchecked request, and runs every check. | This step has no expected failure. |
| 3. Check both periods | Every day is needed, and no period may end before it starts. | The error is added to the 400. |
| 4. Normalise the exercise name | The name is compared in the same form as the stored names. | The error is added to the 400. |
| 5. Check the unit | The unit only changes how weights are shown. | The error is added to the 400. |
| 6. Answer 400 | The answer lists every error in the request. | The caller corrects the request. |
| 7. Find the best sets of both periods | One statement finds the heaviest set, the highest volume (reps times weight) and the best estimated one-repetition maximum. If sets are equal, the set with the earliest training day wins. | The caller gets 500 if something unexpected fails. |
| 8. Convert and round the values | Rounding comes after the winner is chosen, so it never changes the winner. | This step has no expected failure. |
| 9. Find unfinished periods | A period is `unfinished` until its last day has ended everywhere on Earth. | This is not a failure. |
| 10. Answer 200 | The caller gets both periods with their dates, records and source sets. A period without records gets `records: null` and a message. | The app may ask again. |
| 11. Answer 503 | No connection was free within 2 seconds, the read took over 1.5 seconds, or the database cannot be reached. | The app may ask again after 1 second, unless the read took too long. |

### 6.4 Start-up and shutdown

The order is the one in [section 7](#7-deployment-view):
1. The database starts, and Docker checks that it accepts connections.
2. The migration service updates the tables, then stops.
3. The API service reads its settings and the muscle group file. If one is wrong, it does not start. If the database cannot be reached, it still starts, answers 503, and recovers when the database does.

`GET /health` answers 200 when the API can use the database, and 503 when it cannot. To stop, the API takes no new requests, finishes the running ones, and then closes its connections.

## 7. Deployment View

### 7.1 Infrastructure Level 1

**`docker compose up` starts everything on one computer, and only that computer can reach the API.** This is the only environment. The brief does not ask for a production one.

![Deployment diagram: Docker Compose runs the API, the migration and the database on one computer](diagrams/deployment-docker-compose.png)

| Element | Where it runs | Why it is there |
| --- | --- | --- |
| Calling app | It runs on the same computer outside Docker, and calls port 3000. | There is no login, so the port is closed to other computers. A setting can change its number. [DECIDED] |
| API service | It runs in its own Docker container, with 10 database connections. | It starts only if the migration service succeeded. |
| Migration service | It runs in its own Docker container, from the same image as the API. | It needs only the database settings. It waits until the database accepts connections. [DECIDED] |
| Database | It runs in a Docker container from `postgres:18.6-alpine`. | Its port is closed to the computer, so only the other two containers reach it. [DECIDED] |
| Database volume | It is a named volume that Docker keeps on the computer. | The data stays when the containers are replaced. [DECIDED] |
| Muscle group file | It stays in the project folder, and is mounted into the API container. | It can change without building a new image ([ADR 0006](adr/0006-exercise-names-and-muscle-groups.md)). |

[DECIDED] The owner's reason for a separate migration service: "`docker compose up` is still enough, and running several servers needs no change." Without Docker, the API needs its own PostgreSQL server, and `npm run migrate` updates the tables.

## 8. Crosscutting Concepts

### 8.1 Data model

**Two tables hold everything.**

| Table | One row is | Important columns |
| --- | --- | --- |
| `entries` | One exercise of one client on one day | Id in the order logged, client, exercise name as typed and normalised, training day, time received in UTC, key and position in the request |
| `sets` | One set of an entry | Entry id and set number, reps, weight and unit as entered, exact kg |

- `sets` repeats the client, exercise and training day, because an index covers only one table. A foreign key makes sure they match the entry.
- `sets` has one index for periods, and one for each of the three record types. `entries` has one for history pages, and a unique constraint that the foreign key needs.
- The database refuses a weight outside 0 to 5,000 kg, reps outside 0 to 10,000, and `NaN`. This limits the harm of a mistake in the input checks.
- Client, key and position are unique together, so the database itself refuses a second copy.

### 8.2 Input checks and errors

**A request with any error is refused as a whole, and the answer lists every error at once, up to 100.** All errors have the format of RFC 9457. Unknown fields are errors too, so a misspelled filter is noticed ([ADR 0004](adr/0004-invalid-input-is-refused.md)).

### 8.3 Days and time zones

**A training day is a day, not a moment, so it is never converted.** The caller sends the day the client trained, where the client was. Only the time a request is received is stored in UTC ([ADR 0001](adr/0001-date-is-the-training-day.md)).

### 8.4 Weights and units

**Every comparison uses the exact weight in kg, and rounding happens only for display.** The unit asked for never changes which set wins ([ADR 0005](adr/0005-exact-decimal-weights.md)).

**To add stone,** add one line to `src/units/units.ts`. Input checks, error messages and the `unit` parameter take the list from there, and the database has no list of units. The documentation changes too.

### 8.5 Transactions and time limits

**Each write uses one transaction on one connection.** It waits at most 1 second for another copy, 2 seconds for a free connection, and 5 seconds in total. A read may take 1.5 seconds. Over a limit, the caller gets 503. If the database stops answering, the API waits 1 second longer than these limits, then closes that connection. A failure in one request never stops the API ([ADR 0003](adr/0003-resend-key-on-entries.md)).

### 8.6 Logging

**The `requests` module writes one JSON line for each request, with the logger built into NestJS and no extra library.** The line holds a request id, the method, the path of the endpoint, the status and the duration. The path is null if the request matches no endpoint, because a wrong path may hold a `userId`. A 503 also logs its cause, such as no free connection. An unexpected error also logs its stack trace with the same request id. The logs must never contain the workout, the `userId` or the key, and [section 11](#11-risks-and-technical-debt) names a risk for this. [DECIDED] The owner's reason: "This is enough to trace an error without copying client data into the logs."

### 8.7 Configuration

**Settings are read and checked once, at start.** They include the database connection, port, size limits and muscle group file. A changed file needs a restart. The compose file has a default database password for a personal computer only, and an environment variable can change it. The password is never written to the logs. [DECIDED] The owner's reason: "The database port is closed to the outside, and a new person must be able to run the project straight away."

## 9. Architecture Decisions

**Each important decision has one ADR, and all eight are accepted.** The goals are those of [section 1.2](#12-quality-goals).

| ADR | Conclusion | Goal |
| --- | --- | --- |
| [0001](adr/0001-date-is-the-training-day.md) | `date` is the day the client trained, and it is never converted. | 1 |
| [0002](adr/0002-postgresql-records-computed-on-read.md) | PostgreSQL keeps one row for each set, and records are found when they are read. | 1, 3 |
| [0003](adr/0003-resend-key-on-entries.md) | An optional key marks a resend, and it is stored on the entries. | 2 |
| [0004](adr/0004-invalid-input-is-refused.md) | A wrong request is refused as a whole, with every error at once. | 1 |
| [0005](adr/0005-exact-decimal-weights.md) | Weights are exact decimals, and they are rounded only for display. | 1 |
| [0006](adr/0006-exercise-names-and-muscle-groups.md) | An exercise is its normalised name, and muscle groups are in a file. | 1 |
| [0007](adr/0007-history-pages-use-a-cursor.md) | A history page starts after the last entry read. This stays fast, and never repeats or skips an existing entry. | 3 |
| [0008](adr/0008-nestjs-and-drizzle.md) | The API uses NestJS, and Drizzle for data access. | 1 |

## 10. Quality Requirements

### 10.1 Quality Requirements Overview

**The three quality goals come first, and three more requirements are checked.** The names in the first column come from the standard ISO 25010.

| Quality | Requirement | Scenario |
| --- | --- | --- |
| Functional suitability | Records are right (goal 1). | Q1, Q2 |
| Reliability | No set is lost or stored twice (goal 2), also when the database fails. | Q3, Q4, Q9 |
| Performance efficiency | A long history stays fast (goal 3). | Q5 |
| Security | No invalid set is stored. | Q6 |
| Maintainability | New units and muscle groups are cheap to add. | Q7 |
| Flexibility | The project is easy to start. | Q8 |

### 10.2 Quality Scenarios

**Every scenario was checked, and Q5 is measured by `npm run test:perf`.** Q8 was tried with the base images already downloaded. The slowest kind of request took 154 ms, and the others at most 50 ms (95th percentile). The [README](../README.md#speed) has all numbers. The goals come from [02-constraints.md](02-constraints.md#quality-goals).

| Id | What happens | What must be true |
| --- | --- | --- |
| Q1 | Records are read from 1,000 random histories with mixed units, ties, late entries, zero reps and days close to the end of a month. | No value, date or source set differs from a separate calculation. |
| Q2 | The server runs in another time zone. | The records are the same. |
| Q3 | 100 entries for one client and exercise arrive at the same time. | Exactly 100 are kept. |
| Q4 | One entry is sent 10 times with the same key, sometimes at the same moment. | Exactly 1 is kept. |
| Q5 | One client has 50,000 entries of 4 sets, half for one exercise. 10 requests run at a time on the owner's machine with Docker Compose. | 95% finish within 200 ms, measured separately for logging, history, records and comparison. Two months of very light weights are included. |
| Q6 | A request has any of the errors named in the brief, or no unit. | It is refused in the one error format, and nothing is stored. |
| Q7 | The unit stone is added, or a muscle group changes. | Stone changes at most 1 code file and no record logic. A muscle group changes no code. |
| Q8 | Someone starts from a fresh clone. | A request succeeds after at most 3 commands and 10 minutes. |
| Q9 | The database stops or hangs while requests run. | The caller gets 503. The API recovers when the database does. A resend with the same key is kept once. |

## 11. Risks and Technical Debt

**The greatest risk is input that looks valid but is wrong, because entries cannot be corrected or deleted.** Both tables put the most serious first.

| Risk | Effect | What reduces it |
| --- | --- | --- |
| 100 lb entered as 100 kg cannot be detected. | The misleading record stays. | Each record shows its source set, so a coach can notice it ([01-business.md](01-business.md#known-limits)). |
| A wrong but valid day cannot be detected. | The set counts in the wrong period. | A timestamp is refused, with a message that explains the day to send ([ADR 0001](adr/0001-date-is-the-training-day.md)). |
| Two spellings of one name make two exercises. | The records are split, and each may miss the real best. | Case, spaces and accent encoding are ignored ([ADR 0006](adr/0006-exercise-names-and-muscle-groups.md)). |
| There is no login. | Anyone who can reach the API can read and add data for any client. | Only the computer that runs the project can reach it. The brief asks for no login. |
| All data is on one computer, and there is no backup. | If the volume is lost, every workout is lost. | Nothing in this version. |
| A request sent twice without a key is stored twice. | The history shows it twice, but records stay right. | The README recommends a key ([ADR 0003](adr/0003-resend-key-on-entries.md)). |
| A database error may contain the values of the query. | The workout and the `userId` could reach the logs. | The values are removed before logging, and tests check it. |
| A late entry can belong to a page already read. | It appears only after a reload. | Existing entries are never repeated or skipped ([ADR 0007](adr/0007-history-pages-use-a-cursor.md)). |

| Technical debt | Effect | When to pay it |
| --- | --- | --- |
| Two months of very light weights are slow to compare. | They took 154 ms through HTTP. The goal is 200 ms, so little is left for a slower computer. | Choose the index by the size of the period first ([ADR 0002](adr/0002-postgresql-records-computed-on-read.md)). |
| Reads and writes share 10 connections. | With 10 stuck reads, no write got 503. With 30, 22 of 100 writes did. | Give reads and writes separate connections ([ADR 0003](adr/0003-resend-key-on-entries.md)). |
| 500,000 entries for one client were too slow. | Two very light months took 946 ms in a trial without HTTP. | The same change comes first. |
| The largest allowed request took 219 to 351 ms to save. | This is over 200 ms, but goal 3 is measured with entries of 4 sets. | Lower the limits if it matters ([ADR 0004](adr/0004-invalid-input-is-refused.md)). |
| Drizzle has not reached version 1.0. | An upgrade changes the setup call and the migration folders. | Exact versions make it a choice ([ADR 0008](adr/0008-nestjs-and-drizzle.md)). |
| Changing a muscle group needs a restart. | A coach cannot do it, and two servers may differ. | Use a table if coaches must edit them ([ADR 0006](adr/0006-exercise-names-and-muscle-groups.md)). |

## 12. Glossary

| Term | Meaning |
| --- | --- |
| Cursor | A mark of the last entry read. The next page starts after it. |
| Entry | The sets of one exercise, by one client, on one day. A **workout** is the entries of one request. |
| Estimated 1RM | The estimated one-repetition maximum: the result of weight × (1 + reps/30). Nobody lifted it. |
| Key | A value the app creates for one workout. It marks a resend, which is the same workout sent again. |
| Normalised name | The exercise name in lower case, with no extra spaces and one encoding for accents. |
| Record | The best set of one client and exercise, in a period or in all history. Its **source set** is the set behind it. |
| Transaction | A group of changes that the database saves together or not at all. |
