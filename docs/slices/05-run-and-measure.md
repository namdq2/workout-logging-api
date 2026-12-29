# Slice 5. Run with Docker Compose and measure the speed

**One command starts everything on one computer, and one command measures goal 3.**

Read first: [architecture.md](../architecture.md) sections 6.4, 7, 8.7 and 10.2, goal 3 in [02-constraints.md](../02-constraints.md#quality-goals), the conditions in [ADR 0002](../adr/0002-postgresql-records-computed-on-read.md#conditions), and the time limits in [ADR 0003](../adr/0003-resend-key-on-entries.md). If this file and an ADR differ, the ADR wins.

## Behaviour

- `docker compose up` starts the database, then runs the migration once, then starts the API on port 3000.
- `npm run test:perf` starts its own copy of the same setup, fills it, measures through HTTP and prints a table.

## Acceptance criteria

| Id | Criterion |
| --- | --- |
| D1 | From a fresh clone without `.env`, `docker compose up --build` leads to a successful `POST /workout-entries`. |
| D2 | The API is reachable only from the same computer. The database has no published port. |
| D3 | The migration waits for a database that accepts TCP connections. If the migration fails, the API does not start. |
| D4 | Data stays after the containers are replaced. The volume matches the data folder of PostgreSQL 18. |
| D5 | The API and the migration use one image, run without root rights, and install from the lockfile without development libraries. |
| D6 | The API port and the database password can be changed with environment variables, and `.env.example` lists the settings. |
| D7 | Changing `config/muscle-groups.json` needs a restart and no new image. |
| D8 | `docker compose stop` ends the API with code 0. |
| P1 | The data is that of goal 3: one client with 50,000 entries of 4 sets, half of them for one exercise, over five years, and 50,000 entries of other clients. |
| P2 | 10 requests run at a time. p50, p95 and the number of errors are printed separately for: logging, history (first page, a page near the end, part of a name, a muscle group), records (all time, one month), and comparison (two months, two months of very light weights, two halves of the history). |
| P3 | Another run sends steady writes while 30 slow reads are stuck. It prints how many writes got 503. |
| P4 | A number over 200 ms is marked as over the goal. It does not make the command fail. An unexpected answer does. |
| P5 | It never touches the containers, volume or port of `docker compose up`, and removes what it created. |

## Files

This slice may add `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.env.example` and `test/perf/`, and may add scripts to `package.json`. It changes no file in `src/`, no migration and not the lockfile.

## Out of scope

README.md, a production environment, and changes that make a slow read faster.
