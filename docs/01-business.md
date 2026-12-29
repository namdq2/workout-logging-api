# Business

No technology here. Every claim is tagged:
- **[BRIEF]**: quoted from the assignment.
- **[DECIDED]**: chosen by the project owner.
- **[ASSUMPTION]**: not in the brief, with the risk if it is wrong.

## The problem

Coaches write workout programs for clients. Clients train, and their sets are logged. The history shows what was logged. A record shows the best logged set for an exercise, and comparing two periods shows how those bests changed.

- [BRIEF] "allows coaches to track client workout metrics over time"
- [ASSUMPTION] The coach uses records to decide whether to raise, hold or lower the load. Risk: if coaches mainly check that a program was followed, complete history matters more than records.
- A record is evidence. The coach draws the conclusion.

## What matters most

> **Every personal record is true.** It is the best set logged for the client, for that exercise, in that period, and it can be traced back to that set.

[DECIDED] The owner's reasons:

- Coaches rely on records to decide the load, so a wrong record can make the client train wrongly.
- A comparison between periods is right only if the records are right.
- No set may be lost. If the best set is missing, the record is wrong, and nobody knows in advance which set will be the best of some period. A duplicated set does not change a record, but it makes the history wrong.
- Every record must trace back to its source set, and an estimate must be clearly labelled as an estimate.

"True" means correctly calculated from what was logged, and traceable. It does not mean that every entry was typed correctly, or that the client got stronger.

**If it is wrong**

[ASSUMPTION] These are possible effects. Risk: overstated if coaches check the history first.

| | Record too high | Record too low |
| --- | --- | --- |
| Client | May get loads they cannot handle | May train too lightly, and real progress goes unseen |
| Coach | May read normal training as decline | May change a program that was working |

A wrong record can look exactly like a right one. A record is a maximum, so one set entered too high is enough to win. One entered too low cannot win, but it can hide the real best.

**Considered and not chosen**

| Candidate | Why it is not first |
| --- | --- |
| Comparisons between periods are right | They are built from records, so they depend on the choice above |
| The history is complete and intact | Losing a set can make a record wrong, but a complete history does not make records right by itself |

## Terms

| Term | Meaning |
| --- | --- |
| Client | The person who performed the set. [ASSUMPTION] This is who `userId` refers to. Risk: records mix people. |
| Set | One continuous effort: reps, weight and unit |
| Entry | The sets of one exercise, by one client, on one date |
| Training day | The day the client trained, where the client was |
| Set volume | Reps × weight of one set, never of a whole session |
| Estimated 1RM | The result of the formula, not a weight that was lifted |
| Period | A range of dates used for comparison |
| Period best | The best set within a period. This is what "PR this month" means. |
| All-time record | The best set in the whole history |
| Source set | The real set behind a record |

## Rules

| # | Rule | Basis |
| --- | --- | --- |
| 1 | The entered weight and unit are kept as entered | [BRIEF] "store a normalized value (kg) alongside the original" |
| 2 | There are three independent records, and different sets may hold them | [BRIEF] "Heaviest single set", "Highest volume set", "Best estimated 1RM" |
| 3 | Estimated 1RM follows the given formula | [BRIEF] "weight × (1 + reps/30)" |
| 4 | A record belongs to one client and one exercise | [BRIEF] "For a given user and exercise" |
| 5 | A record carries the date it was achieved | [BRIEF] "Include the date each PR was achieved" |
| 6 | No data is an answer, not an error | [BRIEF] "return empty result with appropriate message, not an error" |
| 7 | A record shows its source set | [DECIDED] |
| 8 | An estimated 1RM is always labelled as an estimate | [DECIDED] |
| 9 | No real set is lost. Two identical entries are two efforts, and both are kept. The same entry sent again by mistake is kept once. The content alone cannot tell them apart, so the sender must say it is a resend. | [DECIDED] The brief names the case without saying what to do: [BRIEF] "Concurrent writes: same user logging same exercise at same time" |
| 10 | Invalid input is refused, never repaired or guessed, including a missing unit or an unknown field. If one part of a request is invalid, nothing in it is stored, and all errors are returned together, within the limits of [ADR 0004](adr/0004-invalid-input-is-refused.md). | [DECIDED] [ADR 0003](adr/0003-resend-key-on-entries.md), [ADR 0004](adr/0004-invalid-input-is-refused.md). The brief lists the cases but only asks to handle them "gracefully". Risk: more rejected entries. |
| 11 | The display unit never changes which set wins. Weights are rounded only for display. | [DECIDED] [ADR 0005](adr/0005-exact-decimal-weights.md). Otherwise two readers could see different records. |
| 12 | A workout belongs to the client's training day. The day is recorded as given and never converted to another timezone. A day that has not started anywhere on Earth is refused. | [DECIDED] [ADR 0001](adr/0001-date-is-the-training-day.md). Risk: a caller who sends the wrong day puts the set in the wrong period, and this cannot be detected. |
| 13 | "PR this month" is the best set within the month. It is not called an all-time record unless it is also the best of the whole history. | [DECIDED] The brief compares two months: "PR this month vs last month". A month may have no newly set record, so those cannot be compared. |
| 14 | A set with zero reps is stored but never holds a record | [DECIDED] [ADR 0004](adr/0004-invalid-input-is-refused.md). Otherwise 120 kg × 0 would give an estimated 1RM of 120 kg. Risk: an empty box sent as zero enters the history unnoticed. |
| 15 | A set with zero weight can be logged | [DECIDED] [ADR 0004](adr/0004-invalid-input-is-refused.md). Risk: progress in bodyweight exercises shows as zero. |
| 16 | An unfinished period can be compared with a full one. Each period always shows its dates, and an unfinished one is marked as unfinished. A period is unfinished until its last day has ended everywhere on Earth. | [DECIDED] [ADR 0001](adr/0001-date-is-the-training-day.md) |
| 17 | Two names are the same exercise only if they differ in upper or lower case, in extra spaces, or in how the computer encodes the same accented letter. Synonyms are never guessed. | [DECIDED] Merging two exercises by mistake creates a false record. [ADR 0006](adr/0006-exercise-names-and-muscle-groups.md) |
| 18 | If a best is equalled, the earliest date within the period counts. On the same day, the set logged first counts. Within one request, the order sent counts. | [DECIDED] The earliest date is the day the client first achieved it. The order within one day is a convention, and does not say which set was performed first. [ADR 0001](adr/0001-date-is-the-training-day.md) |
| 19 | Records always match the history as it is now. A workout logged late, or an entry corrected in the future, updates every record it affects. | [DECIDED] |
| 20 | An exercise with no muscle group appears in the history, marked as having none. It does not appear when the history is filtered by muscle group. | [DECIDED] [ADR 0006](adr/0006-exercise-names-and-muscle-groups.md). Risk: a filtered history can miss exercises that nobody has assigned yet. |

## Core and supporting

- **Core:** logging sets faithfully, identifying the exercise, finding records, comparing periods.
- **Supporting:** browsing and filtering history, logging several exercises at once, choosing the display unit, muscle groups.

## Known limits

- A correct record can still mislead. 40 kg × 30 gives an estimated 1RM of 80 kg, above the 77.5 kg from a real 75 kg single. Showing the source set lets the coach judge.
- For a set of one rep, the brief's formula gives more than the weight really lifted: 75 kg × 1 gives 77.5 kg. We follow the formula exactly and label the result as an estimate.
- Different rep ranges are hard to compare. Going from 100 kg × 3 to 80 kg × 10 lowers the estimate from 110 kg to 106.7 kg, which may only reflect a change of program.
- A plausible typing mistake, such as 100 lb entered as 100 kg, cannot be detected with certainty. The brief does not ask for editing or deleting, so a misleading record stays. It is still true by the definition above, because it matches what was logged. The source set lets a coach spot it, not remove it.
- "Bench Press" and "BB Bench" keep separate records, and each may be lower than the client's real best.
- When a best is equalled, the first set is shown even if a later one was better in another way. 100 kg × 1 in January stays the heaviest set after 100 kg × 5 in March. The estimated 1RM record shows that progress.

## Kept as assumptions

- [ASSUMPTION] After opening the data, the coach decides the load. Risk: see "The problem".
- [ASSUMPTION] Either the client or the coach may log. Who coaches whom is handled elsewhere. Risk: nobody is defined as the authority when they disagree about a set.
- [ASSUMPTION] Weight is taken exactly as entered, with no adjustment for dumbbell pairs, assisted machines or bodyweight. Risk: logging one dumbbell and later the pair doubles a record, and on an assisted machine a higher number can mean an easier set.
