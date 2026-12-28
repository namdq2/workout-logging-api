# 0007. History pages use a cursor on the training day and entry id

Status: accepted, 2026-12-29. Tags and rules: [01-business.md](../01-business.md). Goals: [02-constraints.md](../02-constraints.md).

## Context

- [BRIEF] "Paginated with cursor-based or offset pagination"
- [BRIEF] "endpoints must perform well with 50,000+ workout entries per user"
- A workout can be logged late (rule 19), so entries can appear in the middle of the history while someone reads it.

## Options

1. **A cursor** holding the last training day and entry id seen.
2. **An offset:** skip the first N entries.
3. **A cursor, with the list frozen at the first page.** New entries stay hidden until a reload.

## Decision

Option 1.

- **Order:** newest training day first, then the highest entry id. No two entries share a position.
- **Page:** 20 entries by default, at most 100. The answer has `nextCursor`, which is null on the last page.
- **Cursor:** the day, the id and a mark of the client and the filters after normalising. It is encoded, and callers must not build it themselves. A damaged cursor gets 400.
- **Changing the client or a filter** halfway gets 400 and a message to start again. Without this, newer matches would be missing and nothing would show it. Changing the unit or the page size is allowed.
- **Index:** one more on `entries`: client, training day, id.
- **No total**, because the brief does not ask for it. Counting took 17 to 36 ms, so it can be added later.

## Reason

The owner's reason:

> The history changes while it is being read, so pages must not repeat or lose rows.

## Consequences

- Entries that existed when reading started are never repeated or skipped. **A new entry that belongs to a part already read appears only after a reload.**
- **Main objection:** a reader cannot jump straight to page 50.
- **Measured:** a page near the end of 50,000 entries took 5 ms, against 36 ms with an offset (95th percentile, 10 at a time, no HTTP). With an offset, a late entry also makes the next page repeat a row.
