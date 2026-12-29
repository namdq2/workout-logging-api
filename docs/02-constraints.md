# Constraints and quality goals

"Rule n" and the tags come from [01-business.md](01-business.md). A [BRIEF] item is **required** unless marked *expected* ("should"), *recommended*, or *evaluated* (a marking criterion only).

## Quality goals

| Rank | Goal | Check |
| --- | --- | --- |
| 1 | **Records are right** | 1,000 random histories against a separate, independent calculation: **0 differences** in value, date or source set. Data mixes kg and lb, ties, late entries, zero reps, and workouts close to a month boundary. The results are the same whatever timezone the server runs in. |
| 2 | **No set is lost or doubled** | 100 entries at the same time for one client and exercise: **exactly 100** kept. One entry sent 10 times with the same key, some copies at the same time: **exactly 1** kept. |
| 3 | **Fast on a long history** | 95% of requests finish within **200 ms**, 10 at a time. This is measured separately for logging, history, records and comparison. Measured on the owner's machine with docker compose. One client has 50,000 entries of 4 sets, half of them for one exercise. |

[DECIDED] When goals conflict, the higher one wins. The owner's reasons: a wrong record can lead the coach to a wrong decision. If sets can be lost, records cannot be trusted. Fast but wrong is useless. Only the 50,000 comes from the brief. All other numbers, including 200 ms, are our own.

Also checked, but not used to settle conflicts:
- **Bad input:** every case the brief names, plus a missing unit, is refused in one error format. No invalid set is stored.
- **Extension:** adding stone changes at most 1 code file and no record logic. Changing a muscle group changes no code.
- **First run:** at most 3 commands and 10 minutes from a fresh clone to a successful request.

## Technical constraints

| # | Constraint | Source | Effect on records |
| --- | --- | --- | --- |
| 1 | Three dated records, compared across periods | [BRIEF] "max weight", "reps × weight", "weight × (1 + reps/30)", "Include the date each PR was achieved", "Support comparing PRs across a time range" | Defines them |
| 2 | Original and kg values both stored | [BRIEF] "store a normalized value (kg) alongside the original" | The original is the evidence |
| 3 | Calculation error never changes the winner | [DECIDED] from goal 1, [ADR 0005](adr/0005-exact-decimal-weights.md) | JavaScript numbers break the tie of 30 kg × 20 and 37.5 kg × 10 |
| 4 | Names match only by case, spacing and accent encoding | [DECIDED] rule 17, [ADR 0006](adr/0006-exercise-names-and-muscle-groups.md) | A wrong merge creates a false record |
| 5 | Records match the current history | [DECIDED] rule 19 | An outdated record is wrong |
| 6 | Concurrent writes and resends are handled | [BRIEF] "same user logging same exercise at same time"; outcome [DECIDED] rule 9 | The lost set may be the best |
| 7 | A documented timezone strategy | [BRIEF] "document your strategy"; *recommended*: "UTC storage recommended" | Decides the period |
| 8 | Workouts belong to the client's day | [DECIDED] rule 12, [ADR 0001](adr/0001-date-is-the-training-day.md) | Decides the period |
| 9 | Bad input is handled | [BRIEF] "unsupported weight units", "null date, negative weight/reps, empty sets array". Refusing: [DECIDED] rule 10. Risk: more rejections | -100 kg × -10 gives volume 1,000 |
| 10 | Zero reps hold no record | [DECIDED] rule 14 | 120 kg × 0 estimates 120 kg |
| 11 | Bulk logging | [BRIEF] "multiple exercises in a single request" | Sets can go missing unseen |
| 12 | No authentication | [BRIEF] "pass userId as a parameter" | A wrong `userId` spoils others' records |
| 13 | Large histories | [BRIEF] "50,000+ workout entries per user" | Speed must not use old or partial data |
| 14 | Cheap new units and muscle groups | [BRIEF] *expected*: "should require minimal code changes", "should be configurable" | A wrong factor breaks comparison |
| 15 | History: filters, chosen unit, pages | [BRIEF]; muscle group only "if exercise metadata is available" | None |
| 16 | No data is not an error | [BRIEF] "return empty result with appropriate message" | Failure must not look like no data |
| 17 | NodeJS; MongoDB or PostgreSQL | [BRIEF] "justify your choice"; *recommended*: "NestJS recommended". Chosen: [ADR 0002](adr/0002-postgresql-records-computed-on-read.md), [ADR 0008](adr/0008-nestjs-and-drizzle.md) | See 3 |
| 18 | Tests, logging, configuration | [BRIEF] *evaluated*: "We value test design over coverage %" | Tests are the evidence |

## Non-technical constraints

19. One person does the work. [DECIDED]
20. The owner can defend the code. [BRIEF] *evaluated*: "well enough to explain and extend it"
21. AI use is shown with real examples. [BRIEF] "At least 2 examples", "At least 1 example"
22. Commits show step-by-step work. [BRIEF] "not one giant commit"
23. The README covers setup, API, schema and trade-offs. [BRIEF] "must work with docker compose up"
24. Entries are not edited or deleted. [DECIDED] The brief does not ask for it.

## Conflicts

- **Speed (13) and current records (5):** fast reads invite outdated results.
- **UTC (7) and the client's day (8):** a UTC moment does not give the day, and an entry has no timezone.
- **Resends (6) and the brief's fields:** none marks a resend.
- **Bulk (11) and bad input (9):** the brief is silent on the valid part.
- **One person (19) and eight evaluation areas:** the brief gives no weights.

## Decisions for phase 3

Hardest to reverse first. 1 to 3 get full agent rounds, the rest a short comparison table.

1. What does "date" mean, and how are the training day and an unfinished period determined? (rules 12, 13, 16, 18) Decided in [ADR 0001](adr/0001-date-is-the-training-day.md).
2. Which database, how is data organised, and how are records determined so they always match the history? (rule 19) Decided in [ADR 0002](adr/0002-postgresql-records-computed-on-read.md).
3. How is a resend recognised, and how are concurrent writes handled? (rule 9) Decided in [ADR 0003](adr/0003-resend-key-on-entries.md).
4. What does the caller get when part of a request is invalid? Are zero reps invalid? (rules 10, 14) Decided in [ADR 0004](adr/0004-invalid-input-is-refused.md).
5. How is weight represented, converted and compared? (rule 11) Decided in [ADR 0005](adr/0005-exact-decimal-weights.md).
6. How are exercises identified and linked to muscle groups, including those with none? (rules 17, 20) Decided in [ADR 0006](adr/0006-exercise-names-and-muscle-groups.md).
7. How is history split into pages so that nothing is missed or repeated when new entries arrive? Decided in [ADR 0007](adr/0007-history-pages-use-a-cursor.md).
8. Which framework is used, and how does the code access data? Decided in [ADR 0008](adr/0008-nestjs-and-drizzle.md).
