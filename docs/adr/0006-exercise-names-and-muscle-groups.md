# 0006. An exercise is its normalised name; muscle groups are in a file

Status: accepted, 2026-12-29. Tags and rules: [01-business.md](../01-business.md). Goals: [02-constraints.md](../02-constraints.md).

## Context

- [BRIEF] "Exercise name (partial match supported)"
- [BRIEF] "Muscle group (if exercise metadata is available)"
- [BRIEF] "Exercise → muscle group mapping should be configurable (not hardcoded in business logic)"

## Options

1. **The normalised name is stored on each entry, and muscle groups are in a JSON file.**
2. **A table of exercises and a table of muscle groups.** A new exercise adds a row, and other requests with the same new name must wait for it.
3. **A fixed list.** An exercise that is not on it is refused.

## Decision

Option 1.

- **Same exercise:** names are compared after four steps: Unicode NFC, lower case, no spaces at the ends, single spaces inside. A space is any Unicode whitespace, so a tab or a non-breaking space counts too. This was made clear on 2026-12-29, after a design review. The name as typed is kept and shown.
- **Greek sigma:** its two small forms, `σ` and `ς`, count as one letter. The form depends only on the place in the word, so without this a search for a part of a name could miss it. Added on 2026-12-29, after a review.
- **NFC** makes the two ways to encode an accented letter equal. It extends rule 17, with the owner's approval.
- **Search:** the history finds part of a name. `%`, `_` and `\` are ordinary characters, and a test checks all three. Records need the full name.
- **Muscle groups:** `config/muscle-groups.json` lists the groups of each exercise, one or more. It is mounted into the container and checked at start.
- **No group:** the exercise appears in the history with `muscleGroups: []`, but not when filtering by group. A group that is not in the file gets 400 with the valid ones.

## Reason

The owner's reason:

> A coach can log a new exercise straight away. Muscle groups are changed in a file, without touching the code. NFC is needed for names with accents, and does not merge two different exercises.

## Consequences

- **Main objection:** changing a group needs a restart, a coach cannot do it, and two servers may have different files. Move to option 2 if coaches must edit groups.
- A change applies to the whole history, because groups are not stored on entries.
- When a resend is compared (ADR 0003), the normalised name counts, not the typed one.
- A search with no match took 40 ms and a rare muscle group 36 ms (95th percentile, 50,000 entries, 10 at a time, no HTTP).
