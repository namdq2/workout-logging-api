# 0008. NestJS, with Drizzle for data access

Status: accepted, 2026-12-29. Tags and rules: [01-business.md](../01-business.md). Goals: [02-constraints.md](../02-constraints.md).

## Context

- [BRIEF] "NodeJS (NestJS recommended — justify if you choose otherwise)". We follow it: 12.7.6.
- Criteria for the library, in order: (1) it creates the indexes, foreign key and writes of ADR 0002 and 0003 without a detour; (2) wrong code written by AI is caught early; (3) the code shows the SQL that runs.

## Options

Each one was tried on PostgreSQL 18.6, with 7 deliberate mistakes to see what the compiler catches.

| Library | Caught | Outcome |
| --- | --- | --- |
| **Drizzle 0.45.4** | 7 | **Chosen** |
| Kysely 0.29.10 | 7 | Rejected: table types are written by hand and can differ from the database without the compiler noticing |
| Prisma 8.0.1 | 7 | Rejected: version 8 is a rewrite, released 7 days before this decision |
| TypeORM 1.1.4 | 4 | Rejected: it cannot declare the record indexes, and query conditions are text |
| pg 8.23.1 alone | 1 | Rejected: the clearest SQL, but almost no mistake is caught |

## Decision

NestJS and Drizzle.

- **Versions are exact, without `^`:** drizzle-orm 0.45.4, its migration tool drizzle-kit 0.31.11, and the PostgreSQL driver pg 8.23.1.
- **The owner reads the SQL of every migration before it is merged into main.**
- **The estimated 1RM expression is written in one piece, in one place.** When we built it from two fragments, Drizzle and Kysely dropped the brackets: `weight_kg * 30 + reps`. The compiler does not notice, so the goal 1 test must fail on it.

## Reason

The owner's reason:

> Types and migrations come from one source, mistakes in AI-written code are caught when compiling, and I can read the SQL.

## Consequences

- **Main objection:** version 1.0 is at rc.6, so AI may mix two versions. Only the setup call broke our trial code, and the compiler reported it. The new form, `drizzle({ client })`, also works on 0.45.4, so we use it. [Migration folders change too](https://orm.drizzle.team/docs/v0-v1-changes).
- **The plan test in ADR 0002 must name its statement.** Drizzle sends statements without a name, and `pg_prepared_statements` lists only named ones. The test prepares the real query under a name.
- The `C` collation needs a small column type of our own.
