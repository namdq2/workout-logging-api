# 0005. Weights are exact decimals, rounded only for display

Status: accepted, 2026-12-29. Tags and rules: [01-business.md](../01-business.md). Goals: [02-constraints.md](../02-constraints.md).

## Context

- [BRIEF] "Auto-convert and store a normalized value (kg) alongside the original"
- [BRIEF] "Adding a new unit type (e.g., stone) should require minimal code changes"
- Calculation error must never change the winner (goal 1), and [ADR 0002](0002-postgresql-records-computed-on-read.md) stores kg as an exact decimal.

## Options

1. **Exact decimals.** Nothing is rounded when stored or compared.
2. **kg rounded to 3 decimals.** Shown for contrast, because it can pick the wrong winner.
3. **JavaScript numbers.** Shown for contrast, for the same reason.

## Decision

Option 1.

- **Stored:** the weight and unit as entered, and the exact kg. 225 lb is 102.05828325 kg.
- **Accepted:** up to 3 decimals. More are refused, not rounded. At most 5,000 kg after conversion, and 10,000 reps.
- **Converted** in one file, with decimal.js. A unit is one line there: its name and its exact value in kg. The database has no list of units, so adding stone needs no migration. Input checks, their error messages and the `unit` parameter take the list from this file.
- **Compared** in SQL, always in kg, so the display unit never changes the winner (rule 11).
- **Shown:** in the unit asked for, kg by default, as a JSON number. Every set also shows its original weight and unit. If the unit asked for is the original one, the original number is returned. Converted values, volumes and estimates are rounded to 2 decimals, and a half goes up: 22.125 becomes 22.13.

## Reason

The owner's reason:

> Rounding kg can make the wrong set win, which breaks the first goal.

## Consequences

- **Evidence:** 225 lb × 8 and 150 lb × 12 are equal. With kg rounded to 3 decimals they become 816.464 and 816.468, so the second wins, even when it was logged later. In a trial, JavaScript numbers told apart 3,638 of 10,553 pairs of equal estimates.
- 900,000 weights in kg, lb and stone were converted to kg and back with no difference.
- **Main objection:** one more library, and weights are text in the code. Adding two of them as if they were numbers joins the text, so only the conversion file may calculate.
- Two sets can look equal after rounding while one is slightly heavier. The original weights show why.
