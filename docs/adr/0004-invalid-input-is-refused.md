# 0004. Invalid input is refused with every error at once; zero reps are stored

Status: accepted, 2026-12-29. Tags and rules: [01-business.md](../01-business.md). Goals: [02-constraints.md](../02-constraints.md).

## Context

- [BRIEF] "Missing or malformed request fields (null date, negative weight/reps, empty sets array)"
- [BRIEF] "consistent error responses"
- [ADR 0003](0003-resend-key-on-entries.md) already refuses the whole request when any part is wrong.

## Options

1. **Strict, but a set with zero reps is stored.**
2. **Strict, and zero reps are refused.**
3. **Lenient:** zero reps are stored and unknown fields are ignored.

## Decision

Option 1.

- **Zero reps or zero weight:** stored and shown in the history. A set with zero reps never holds a record (rule 14).
- **400, with every error in one list:** a missing or unknown unit, a negative number, an empty list, a name or `userId` that is empty, longer than 100 characters, or contains a NUL character or broken Unicode. An exercise name with only spaces is empty. Each error gives its place, such as `entries[1].sets[0].unit`.
- **The list of errors has a limit.** A list that is too long gives one error, and its items are not checked. An answer holds at most 100 errors, and `detail` says if there are more. In a design review, a 99 KB body of empty sets gave an 8.1 MB answer without this limit. Added on 2026-12-29.
- **Reps are whole numbers**, else 400. [ASSUMPTION] The brief does not say so. Risk: a half rep cannot be logged.
- **Unknown fields are refused**, in the body and in filters. If a misspelled filter were ignored, the caller would get the whole history and not notice.
- **Size:** at most 30 exercises per request and 30 sets per exercise, else 400. A body over 100 KB gets 413. All three limits are configuration.
- **No data:** 200, an empty result and a message. A range that ends before it starts is an error.
- **One error format** for every status, from [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html): `type`, `title`, `status`, `detail`. A 400 also has `errors` when the error is in a field. A body that is not a JSON object gets 400 without `errors`, and a body with another `Content-Type` gets 415. The 422 of ADR 0003 also has `entryIds`.

## Reason

The owner's reason:

> The brief only calls negative numbers wrong, and a wrong request must report all its errors in one go.

## Consequences

- **Main objection:** zero reps may be an empty box that an app filled in. It then enters the history unnoticed, but it cannot create a record.
- A request at the size limit took 219 to 351 ms in a trial (95th percentile, 10 at a time, no HTTP). Goal 3 is measured with entries of 4 sets. Lower the limits if this matters.
- The decimal check is our own. In our trial, `IsNumber` of class-validator 0.15.1 crashed on `1e-7` and the server answered 500.
