# 0001. "date" is the client's training day

Status: accepted, 2026-12-29

Tags and rule numbers come from [01-business.md](../01-business.md).

## Context

The brief gives an entry a "date" and does not say whether it is a day or a moment. The answer decides which month a record belongs to, and records being right is our first quality goal.

- [BRIEF] "Include the date each PR was achieved"
- [BRIEF] "PR this month vs last month"
- [BRIEF] "Timezone handling: document your strategy (UTC storage recommended, explain trade-offs)"

**Example A.** A client in Vietnam trains at 06:30 on 1 January 2026. In UTC it is 23:30 on 31 December 2025.

## Options

| | 1. Day only | 2. Day, plus an optional time | 3. Day, or a time with an offset |
| --- | --- | --- | --- |
| Caller sends | `2026-01-01` | The same, and may add the time of training | `2026-01-01` or `2026-01-01T06:30:00+07:00` |
| What decides the period | The day | The day. The time only orders equal sets and helps to check a wrong day. | The day as written |
| Main weakness | The time of training is lost | One more field, which the brief does not ask for. A caller that only has UTC times can still send a wrong day. | Example A sent as `2025-12-31T23:30:00+00:00` is accepted and lands in December |

## Decision

Option 1.

**Logging**
- `date` is the day the client trained, where the client was, written `YYYY-MM-DD`. It is stored as sent and never converted.
- Anything else is refused, including a value with a time, with or without a time zone.
- A day that has not started anywhere on Earth is refused. "Today" is judged at UTC+14, the time zone furthest ahead.
- A day before 1900-01-01 is refused. `0026-01-15` is a valid date, and it would win every tie as the earliest.

**Periods**
- A period is a first day and a last day, both included. A set belongs to it if its training day falls between them. No time zone is involved.
- The viewer sends both days. The API does not interpret "this month", so the viewer's app must choose the month on the client's calendar.
- A period is unfinished until its last day has ended everywhere on Earth, which is 12:00 UTC on the following day.

**Equal sets on the same day**
- The set logged first holds the record. Within one request, the order sent decides.

## Reason

The owner's reason:

> The coach needs to know which day the client trained, not what time it was in UTC. The client's day does not change with the time zone of the server or of the viewer, so a record does not move to another month. The brief has no feature that uses the time of training.

## Why the training day is not in UTC

[BRIEF] "UTC storage recommended, explain trade-offs"

We follow the recommendation for moments. The time a request is received is a moment, so it is stored in UTC. It never decides a period.

The training day is not a moment, so there is nothing to convert. Converting it would create the error we want to avoid:

| Example A | Stored | The record belongs to |
| --- | --- | --- |
| UTC moment only | `2025-12-31T23:30:00Z` | December 2025, wrong |
| Training day | `2026-01-01` | January 2026, right |

A UTC moment alone cannot give the day back, because it does not say where the client was.

**What we gain:** the same record for every server and viewer, and no effect from daylight saving changes.
**What we give up:** the time of training, described next.

## Main objection

An independent reviewer objected that the time of training is lost forever. We cannot tell which of two sessions on one day came first, and nothing stored can show that a day was wrong. Adding a time later helps only new entries.

We accept this because the value and the date of every record are the same with or without the time. Only the source set shown for a tie within one day can differ.

**Review this decision if:**
- several sessions on one day must be told apart or put in order
- wrong days are reported and there is no way to investigate them
- a feature needs the time of training

The change would then be an optional time field next to `date`. Existing callers would keep working.

## Consequences

**Risks**
- **Callers used to timestamps are refused.** `2026-01-15T10:00:00Z` gets an error. The message must say what to send instead:

  > `date` must be the day the client trained, as YYYY-MM-DD, for example "2026-01-15". Use the date where the client was. Do not cut it from a UTC timestamp.

  The example in the message is fixed. It is never built from the value received, because cutting the day from a UTC time is the mistake we are warning about.
- **A wrong but valid day is not detected.** Example A sent as `2025-12-31` is accepted and counts in December. We rely on the caller to know the client's day.
- **The wrong month can be requested.** At 10:00 on 1 February in Singapore it is still 31 January in New York. If the coach's app asks for February, it gets an empty period. The response shows the dates used.

**Smaller costs**
- "Unfinished" can last up to 26 hours too long. For a client in Vietnam, January stays unfinished until 19:00 on 1 February. This is safer than calling a month finished while the client can still train.
- A day slightly in the future can pass. At 10:30 UTC on 31 January it is still 30 January in American Samoa, and 1 February is accepted.

**Cost of changing later**
- Adding an optional time: low, but old entries will never have one.
- Turning `date` into a moment: very high. Every caller breaks, and every old entry needs an invented time.

**Follow-up**
- Decisions on storage and concurrent writes must provide a logging order that is unique and never changes.
- The README must explain example A.
