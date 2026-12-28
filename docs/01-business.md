# Business

No technology here. Every claim is tagged:
- **[BRIEF]**: quoted from the assignment.
- **[DECIDED]**: chosen by the project owner.
- **[ASSUMPTION]**: not in the brief, with the risk if it is wrong.

## The problem

Coaches write workout programs for clients. Clients train, and every set is logged. The history shows what a client did. A record shows their best set for an exercise, and comparing two periods shows how those bests changed.

- [BRIEF] "allows coaches to track client workout metrics over time"
- [ASSUMPTION] The coach uses records to decide whether to raise, hold or lower the load. Risk: if coaches mainly check that a program was followed, complete history matters more than records.
- A record is evidence. The coach draws the conclusion.

## What matters most

> **Every personal record is true.** It is the client's real best set, for that exercise, in that period, and it can be traced back to the set behind it.

[DECIDED] The owner's reasons:

- Coaches rely on records to decide the load, so a wrong record means the client trains wrongly.
- A comparison between periods is right only if the records are right.
- A complete history is a necessary condition. If a set is lost or duplicated, the records are wrong too.
- Every record must trace back to its source set, and an estimate must be clearly labelled as an estimate.

"True" means correctly calculated and traceable. It does not mean proof that the client got stronger.

**If it is wrong**

| | Record too high | Record too low |
| --- | --- | --- |
| Client | Gets loads they cannot handle | Trains too lightly, and real progress goes unseen |
| Coach | Reads normal training as decline | Changes a program that was working |

A wrong record looks exactly like a right one. A record is a maximum, so one bad set is enough to win.

**Considered and not chosen**

| Candidate | Why it is not first |
| --- | --- |
| Comparisons between periods are right | They are built from records, so they depend on the choice above |
| The history is complete and intact | It is required for true records, but does not make them true by itself |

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
| Period best | The best set within a period |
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
| 9 | No real set is lost, and none is counted twice | [DECIDED] |
| 10 | Invalid input is refused, never repaired or guessed, including a missing unit | [ASSUMPTION] The brief lists the cases but only asks to handle them "gracefully". Risk: more rejected entries. |
| 11 | The display unit never changes which set wins | [ASSUMPTION] Risk: two readers see different records. |
| 12 | A workout belongs to the client's training day | [ASSUMPTION] Risk: if "date" means a moment, sets can fall in the wrong month. |
| 13 | A period best is not called an all-time record | [ASSUMPTION] Risk: wrong if "PR this month" means newly set records. |
| 14 | A set with zero reps never holds a record | [ASSUMPTION] Risk: failed attempts need another way to be logged. |
| 15 | A set with zero weight can be logged | [ASSUMPTION] Risk: progress in bodyweight exercises shows as zero. |

## Core and supporting

- **Core:** logging sets faithfully, identifying the exercise, finding records, comparing periods.
- **Supporting:** browsing and filtering history, logging several exercises at once, choosing the display unit, muscle groups.

## Known limits

- A correct record can still mislead. 40 kg × 30 gives an estimated 1RM of 80 kg, above the 77.5 kg from a real 75 kg single. Showing the source set lets the coach judge.
- Different rep ranges are hard to compare. Going from 100 kg × 3 to 80 kg × 10 lowers the estimate from 110 kg to 106.7 kg, which may only reflect a change of program.
- A plausible typing mistake, such as 100 lb entered as 100 kg, cannot be detected with certainty.

## Open questions

1. What does a coach do next after opening the data?
2. Who logs, and how is a coach linked to a client?
3. Is "date" a day or a moment?
4. Does "PR this month" mean the best of the month or a newly set record?
5. How is an unfinished month compared with a full one?
6. When are two names the same exercise?
7. If a record is equalled on several days, which date counts?
8. If one exercise in a bulk request is invalid, what happens to the rest?
9. How is a wrong entry corrected?
10. Are two identical entries two efforts or one sent twice?
11. How is weight counted for dumbbell pairs, assisted machines and bodyweight exercises?
12. How does an exercise with no muscle group appear in a filtered history?
