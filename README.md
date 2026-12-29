# Workout Logging API

An API for coaches. It logs the workouts of a client, returns the history, and finds personal records (PRs), also for two periods side by side.

**The one thing that matters most is that records are right.** Records are calculated from the saved sets each time they are read, so a record cannot be out of date.

## Run it

You need Git and Docker with Compose. Port 3000 must be free.

```bash
git clone https://github.com/namdq2/workout-logging-api.git workout-logging-api
```
```bash
cd workout-logging-api
```
```bash
docker compose up --build --wait
```

This starts PostgreSQL, updates the tables, and then starts the API on `http://localhost:3000`. No settings are needed.

Log a workout, and read the records:

```bash
curl -s http://localhost:3000/workout-entries \
  -H 'Content-Type: application/json' -H "Idempotency-Key: $(uuidgen)" \
  -d '{ "userId": "client-7", "date": "2026-01-15", "exerciseName": "Bench Press",
        "sets": [{ "reps": 8, "weight": 225, "unit": "lb" }, { "reps": 3, "weight": 110, "unit": "kg" }] }'
```
```bash
curl -s 'http://localhost:3000/personal-records?userId=client-7&exerciseName=bench%20press'
```

`docker compose stop` stops everything, and `docker compose down` also removes the containers. The data stays in a Docker volume, and `docker compose up --wait` starts again. `docker compose down --volumes` deletes the data too. If the API does not start, `docker compose logs api` says why.

**Settings** have defaults, listed in [.env.example](.env.example). To use another port, run `PORT=3001 docker compose up --wait`.

## Architecture

![The API service, the migration service, the database and the muscle group file](docs/diagrams/c4-level-2-containers.png)

The API is one NestJS application. Each part has one job, and the parts are joined with the dependency injection of NestJS.

| Folder | Job |
| --- | --- |
| `src/workouts` | Logs workouts and reads the history |
| `src/records` | Finds records and compares two periods |
| `src/units` | The only list of units, and all conversions |
| `src/training-day` | Checks days, and decides whether a period is unfinished |
| `src/exercises` | Normalises names and finds muscle groups |
| `src/requests` | Input errors, the error format and the logs |
| `src/database`, `src/config` | Tables and connections; settings |

[docs/architecture.md](docs/architecture.md) has the full description, with a diagram of each flow. The decisions and their reasons are in [docs/adr](docs/adr).

**Two changes that are easy to make:**
- **A new unit, such as stone:** add one line to [src/units/units.ts](src/units/units.ts). Input checks, conversion and error messages use that list. Then run `docker compose up --build --wait`.
- **A new muscle group:** change [config/muscle-groups.json](config/muscle-groups.json) and run `docker compose restart api`. The file is read at start, so wait a few seconds before the next request. If the file is wrong, the API does not start, and the logs say why.

## API

| Request | What it does |
| --- | --- |
| `POST /workout-entries` | Logs one exercise |
| `POST /workout-entries/bulk` | Logs up to 30 exercises. All are saved, or none. |
| `GET /workout-entries` | Returns the history. Filters: `exerciseName` (a part is enough), `from`, `to`, `muscleGroup`. Also `unit` (`kg` or `lb`), `limit` and `cursor`. |
| `GET /personal-records` | Returns the heaviest set, the highest volume and the best estimated 1RM, for all time or from `from` to `to` |
| `GET /personal-records/comparison` | Returns the records of two periods: `from`, `to` and `compareFrom`, `compareTo` |
| `GET /health` | Shows whether the API can use the database |

There is no login, so each request names the client with `userId`. The answer to the second request above:

```jsonc
{ "userId": "client-7", "exerciseName": "bench press", "unit": "kg",
  "period": { "from": null, "to": null, "unfinished": null, "records": {
    "maxWeight": { "value": 110, "date": "2026-01-15", "sourceSet": {
      "entryId": 1, "setNumber": 2, "reps": 3, "weight": 110, "original": { "weight": 110, "unit": "kg" } } },
    "maxVolume": { "value": 816.47, "date": "2026-01-15", "sourceSet": { /* set 1 */ } },
    "estimated1RM": { "value": 129.27, "date": "2026-01-15", "sourceSet": { /* set 1 */ } } } } }
```

More requests to try:

```bash
curl -s http://localhost:3000/workout-entries/bulk \
  -H 'Content-Type: application/json' -H "Idempotency-Key: $(uuidgen)" \
  -d '{ "userId": "client-7", "date": "2026-01-16", "entries": [
        { "exerciseName": "Squat", "sets": [{ "reps": 5, "weight": 120, "unit": "kg" }] },
        { "exerciseName": "Face Pull", "sets": [{ "reps": 15, "weight": 20, "unit": "kg" }] }] }'
```
```bash
curl -s 'http://localhost:3000/workout-entries?userId=client-7&muscleGroup=legs&unit=lb&limit=10'
```
```bash
curl -s 'http://localhost:3000/personal-records/comparison?userId=client-7&exerciseName=bench%20press&from=2026-01-01&to=2026-01-31&compareFrom=2025-12-01&compareTo=2025-12-31'
```

| Status | Meaning |
| --- | --- |
| 200, 201 | It worked. 201 means that the workout was saved now, and 200 that it was already saved. A period without data gets 200 with a `message`. |
| 400 | The input is wrong. `errors` lists every problem with its field, and nothing was saved. |
| 404 | The path does not exist. |
| 413, 415 | The body is over 100 KB, or is not sent as JSON. |
| 422 | The `Idempotency-Key` was already used for another workout. |
| 500 | Something unexpected failed. The details are only in the logs. |
| 503 | The server is busy, the request took too long, or the database cannot be reached. A write is then not confirmed, so send it again with the same key. |

Errors have the format of RFC 9457:

```json
{ "type": "about:blank", "title": "Bad Request", "status": 400, "detail": "1 error was found.",
  "errors": [{ "field": "sets[0].unit", "message": "`unit` must be kg or lb." }] }
```

[docs/api.md](docs/api.md) has every rule, limit and answer.

### Sending a workout again

A phone can lose its connection after the workout was saved and before the answer arrives. **Send an `Idempotency-Key` with every workout, so that sending it again never saves it twice.**

- Create a UUID when the form opens, not when Save is pressed. Otherwise a double tap makes two keys, and two workouts.
- Keep the key until the answer is 200 or 201. After a 503, a 500 or no answer, send the same workout with the same key.
- Without a key, a workout sent twice is saved twice. Records stay right, but the history shows it twice.

## Days and time zones

**`date` is the day the client trained, where the client was.** It is a day without a time, and it is never converted.

A client in Vietnam trains at 06:30 on 1 January 2026. In UTC it is still 23:30 on 31 December 2025. If the API saved the UTC time, this workout would count for December, and "PR this month vs last month" would be wrong. The app therefore sends `2026-01-01`, and the workout counts for January wherever the server or the coach is.

- **What this costs:** the time of training is not known. No feature needs it. The API refuses a value with a time, so that a UTC time cannot become a wrong day unnoticed.
- **What is stored in UTC:** the moment the API received the workout.
- **Periods:** the app sends the first and last day, so it decides what "this month" is. `unfinished` is true until the last day has ended everywhere on Earth.

[ADR 0001](docs/adr/0001-date-is-the-training-day.md) compares this with saving a time.

## Database

PostgreSQL has two tables. The SQL is in [drizzle/0000_create_entries_and_sets.sql](drizzle/0000_create_entries_and_sets.sql).

| Table | One row is | Columns |
| --- | --- | --- |
| `entries` | One exercise of one client on one day | `id`, `user_id`, `exercise_name` as typed, `exercise` normalised, `training_day`, `received_at`, `idempotency_key`, `position` in the request |
| `sets` | One set of an entry | `entry_id`, `set_number`, `reps`, `weight` and `unit` as typed, exact `weight_kg`, and copies of `user_id`, `exercise`, `training_day` |

`sets` repeats three columns because an index covers only one table. A foreign key over all of them makes sure that the copies match.

| Index | What it is for |
| --- | --- |
| `entries (user_id, training_day, id)` | One page of the history, the newest day first |
| `sets (user_id, exercise, training_day)` | The records of a short period |
| `sets (user_id, exercise, <value> desc, training_day, …)`, one for each of the three records | Reads from the best set down, and stops at the first one in the period. Sets with 0 reps are not in it. |
| `entries (user_id, idempotency_key, position)`, unique | A workout that is sent again cannot be saved twice, also at the same moment |

**Exact weights.** Weights are stored, converted and compared as exact decimals. 225 lb is stored as 225 lb and as exactly 102.05828325 kg. Records compare the exact values, and only the answer is rounded. For the estimated 1RM, the database compares `weight_kg * (30 + reps)`, which gives the same order as Epley's formula without a division.

**Why PostgreSQL and not MongoDB.** An entry with its sets would fit well in one MongoDB document. PostgreSQL calculates with exact decimals, numbers the entries in order, and saves several exercises in one transaction with nothing extra to set up. In a trial, both were fast enough. [ADR 0002](docs/adr/0002-postgresql-records-computed-on-read.md) has the numbers and the strongest case for MongoDB.

**Many writes at the same time.** Entries are only added, so two writes never overwrite each other. There is no stored record that both would have to change.

## Speed

`npm run test:perf` starts a separate copy of the setup, fills it, and measures through HTTP. One client has 50,000 entries of 4 sets, half of them for one exercise, and 500 other clients have 50,000 more. The goal is 95% of the requests within 200 ms, with 10 requests at a time.

| Request | p50 | p95 |
| --- | --- | --- |
| History: first page | 10 ms | 16 ms |
| History: a page near the end | 9 ms | 13 ms |
| History: part of a name, 10 matches | 30 ms | 50 ms |
| History: a muscle group, 10 matches | 23 ms | 44 ms |
| Records: all time | 7 ms | 10 ms |
| Records: one month | 6 ms | 10 ms |
| Comparison: two months | 11 ms | 17 ms |
| Comparison: two halves of the history | 10 ms | 14 ms |
| **Comparison: two very light months** | 121 ms | **154 ms** |
| Log one entry of 4 sets | 10 ms | 17 ms |

Measured on 29 December 2026 on an Apple M1 Pro, with 2 CPUs for Docker: 1,000 requests for each line, no errors. Each line repeats one request after a warm-up, and every answer is checked. Logging several exercises was not measured.

**Two very light months are the slowest case.** The record indexes start at the heaviest set, and here the sets of the two months come last. The weights go in steps of 0.1, which makes this case harder.

**Slow reads can make writes wait,** because both use the same 10 connections. With 10 stuck reads, all of 100 writes were saved. With 30, 22 of 100 writes got 503 after about 2 seconds. An app that sends the same workout again with its key loses nothing.

## Trade-offs

| Choice | What it gives | What it costs |
| --- | --- | --- |
| Records are calculated on every read | They are always right, for any period | Four indexes on `sets` take about three times the space of the table, and every read does some work |
| Entries cannot be changed or deleted, because the brief does not ask for it | Writes never conflict | A mistake stays. Each record names its set, so that a coach can notice it. |
| A request with one error is refused as a whole | Nothing is half saved, and a misspelled field is noticed | The app must correct it and send everything again |
| `Idempotency-Key` is optional | A simple caller works without it | Without it, a workout sent twice is saved twice |
| Exercise names are free text | Any exercise can be logged | "Bench" and "Bench Press" are two exercises. Only case, spaces and accent encoding are ignored. |
| Pages use a cursor, not page numbers | A new workout never repeats or skips an entry, and the last page is as fast as the first | One cannot jump to page 7 |
| Muscle groups are in a file | They change without a new version of the code | A change needs a restart |
| Drizzle, and not a larger library | The SQL stays visible | It has not reached version 1.0, so its version is fixed |

## What I would change at scale

This version runs on one computer, and an app calls it directly. At scale, I assume that it would be an internal service behind a gateway, called only by other services. Roughly in this order:

1. **Trust between services.** Today anyone who can reach the API can read and add data for any client. The gateway would handle the login. This service would accept only known services, and it must be agreed which one checks that a coach may see a client.
2. **Backups**, with a restore that is tried regularly. Today all data is in one Docker volume.
3. **Data privacy:** a way to export and delete the data of one client when the platform asks for it, and an agreed time to keep it.
4. **Alerts** on 503 answers, slow requests and free connections. The logs already have a request id, a status and a duration.
5. **Several API servers.** The API keeps nothing in memory that must be shared, so this needs no change in the code. The connections of all servers together must stay under the limit of PostgreSQL. Muscle groups would move to a table, because servers with different files would give different answers.
6. **Separate connections for reads and writes**, so that slow reads cannot make writes wait, as they do in the last measurement above.
7. **A limit for each calling service**, so that one of them cannot use all connections. Limits for each user belong in the gateway.
8. **Migrations without a stop:** add new columns first, change the code, and remove the old ones later. New indexes would be created with `concurrently`.
9. **Clients with ten times more data.** In a trial with 500,000 entries for one client, comparing two very light months took 946 ms. The first step would be to read a short period through the day index. If that is not enough, the best values of each entry would be stored when it is saved ([ADR 0002](docs/adr/0002-postgresql-records-computed-on-read.md#if-record-reads-are-too-slow)).

## Develop

You need Node 22.13 or later, and Docker.

| Command | What it does |
| --- | --- |
| `npm ci` | Installs the libraries |
| `npm run build` and `npm run lint` | Compiles; checks types, code and format |
| `npm run test:unit` | Tests conversions, comparisons, names, days, cursors and input checks |
| `npm run test:integration` | Tests every endpoint through HTTP with a real PostgreSQL, which it starts by itself. This takes about a minute. |
| `npm run test:perf` | Runs the load test |
| `npm run migration:generate` | Writes a migration after a change in `src/database/schema.ts` |

One integration test creates 1,000 random histories and compares every record with a second, separate calculation. Others stop the database in the middle of a write, send the same workout 10 times at once, or run the server in three time zones.

**Without Docker,** you need your own PostgreSQL 18. Stop the copy in Docker first, or set another `PORT`. Create the user and the database once, as an administrator of PostgreSQL:

```bash
psql -h localhost -d postgres -c "create role workout login password 'workout'" -c "create database workout owner workout"
```

`npm start` does not read `.env`, so set the address in the shell:

```bash
export DATABASE_URL=postgres://workout:workout@localhost:5432/workout
```

Then run `npm run build`, `npm run migrate` and `npm start`. Started this way, the API also answers other computers in the network. There is no login, so use it only in a network you trust.

[AI_WORKFLOW.md](AI_WORKFLOW.md) describes how I used AI.
