# API

`GET /health` needs no `userId`. It returns 200 when the API can use the database, and 503 when it cannot.

## Rules for every endpoint

- The caller sends `userId` in the body when logging, and in the query when reading. Every successful answer repeats it. A `userId` that is missing or not text gets 400, and so does any URL parameter sent twice.
- `userId` and `exerciseName` have 1 to 100 characters, and no NUL character or broken Unicode. A name with only spaces, of any kind, gets 400.
- Values in a URL must be percent-encoded. An unencoded `+` is read as a space, so `a+b` must be sent as `a%2Bb`.
- Every date is a day written `YYYY-MM-DD`. It is the day the client trained, where the client was ([ADR 0001](adr/0001-date-is-the-training-day.md)). A day before 1900-01-01 gets 400.
- Units are `kg` and `lb`. Answers use kg unless a read asks for another `unit`. Every set also shows its original weight and unit. Converted weights and calculated values are rounded to 2 decimals for display only, and a half goes up ([ADR 0005](adr/0005-exact-decimal-weights.md)).

## Log one exercise: `POST /workout-entries`

The `Idempotency-Key` header is optional and has 1 to 100 characters. A resend with the same key is stored once ([ADR 0003](adr/0003-resend-key-on-entries.md)). Without a key, a request sent twice is stored twice.

| Field | Rule |
| --- | --- |
| `date` | A day in the future is refused. A day stops being in the future once it has started somewhere on Earth. |
| `sets` | It has 1 to 30 sets, and each needs `reps`, `weight` and `unit`. |
| `reps`, `weight` | `reps` is a whole number from 0 to 10,000. `weight` has at most 3 decimals, and it is 0 to 5,000 kg after conversion. |

```http
POST /workout-entries
Idempotency-Key: 5f0c7f5e-2f0b-4f0e-9d4e-0a6c1c3f8b21

{ "userId": "client-7", "date": "2026-01-15", "exerciseName": "Bench Press",
  "sets": [{ "reps": 8, "weight": 225, "unit": "lb" }, { "reps": 3, "weight": 110, "unit": "kg" }] }
```
```json
{ "userId": "client-7", "unit": "kg", "entries": [
  { "id": 1042, "date": "2026-01-15", "exerciseName": "Bench Press", "muscleGroups": ["chest"],
    "sets": [{ "reps": 8, "weight": 102.06, "original": { "weight": 225, "unit": "lb" } },
             { "reps": 3, "weight": 110, "original": { "weight": 110, "unit": "kg" } }] }] }
```

| Status | When it is returned |
| --- | --- |
| 201 | The workout was saved now. |
| 200 | The same key and content were already saved. The same entries are returned. |
| 400, 413, 415 | The input is invalid, the body is over 100 KB, or it is not sent as JSON. Nothing was stored. |
| 422 | The key was already used for other content. Nothing was changed, and `entryIds` lists the stored entries. |
| 503 | The write is not confirmed. See [Errors](#errors). |

## Log several exercises: `POST /workout-entries/bulk`

`entries` holds 1 to 30 exercises for one client and one day. Everything else is the same as above. If one exercise is invalid, none is stored. An exercise may appear twice, and gives two entries.

```http
POST /workout-entries/bulk

{ "userId": "client-7", "date": "2026-01-16", "entries": [
  { "exerciseName": "Squat", "sets": [{ "reps": 5, "weight": 120, "unit": "kg" }] },
  { "exerciseName": "Face Pull", "sets": [{ "reps": 15, "weight": 20, "unit": "kg" }] }] }
```
```jsonc
{ "userId": "client-7", "unit": "kg", "entries": [
  { "id": 1043, "date": "2026-01-16", "exerciseName": "Squat", "muscleGroups": ["legs"], "sets": [/* 1 set */] },
  { "id": 1044, "date": "2026-01-16", "exerciseName": "Face Pull", "muscleGroups": [], "sets": [/* 1 set */] }] }
```

## Read the history: `GET /workout-entries`

The newest training day comes first. Only `userId` is required, and every filter sent must match. A read normally returns 200, 400 or 503.

| Parameter | Rule |
| --- | --- |
| `exerciseName` | It matches any part of the name, in upper or lower case. |
| `from`, `to` | The first and last day, both included. Either may be sent alone, and may be in the future. If `to` is before `from`, the answer is 400. |
| `muscleGroup` | It must be in the configuration. Otherwise the 400 lists the valid groups. |
| `limit`, `cursor` | A page has 1 to 100 entries, and 20 by default. `cursor` is the `nextCursor` of the previous page. A damaged cursor gets 400, and so does changing `userId` or a filter. |

```http
GET /workout-entries?userId=client-7&exerciseName=bench&unit=lb
```
```json
{ "userId": "client-7", "unit": "lb", "nextCursor": null, "entries": [
  { "id": 1042, "date": "2026-01-15", "exerciseName": "Bench Press", "muscleGroups": ["chest"],
    "sets": [{ "reps": 8, "weight": 225, "original": { "weight": 225, "unit": "lb" } },
             { "reps": 3, "weight": 242.51, "original": { "weight": 110, "unit": "kg" } }] }] }
```

`nextCursor` is null on the last page. If nothing matches, `entries` is empty and there is a `message`.

## Read records: `GET /personal-records`

`userId` and the full `exerciseName` are required. `from` and `to` are sent together, or both left out for the whole history. If a period ends before it starts, the answer is 400.

```http
GET /personal-records?userId=client-7&exerciseName=bench%20press&from=2026-01-01&to=2026-01-31
```
```jsonc
{ "userId": "client-7", "exerciseName": "bench press", "unit": "kg",
  "period": { "from": "2026-01-01", "to": "2026-01-31", "unfinished": false, "records": {
    "maxWeight": { "value": 110, "date": "2026-01-15", "sourceSet": {
      "entryId": 1042, "setNumber": 2, "reps": 3, "weight": 110, "original": { "weight": 110, "unit": "kg" } } },
    "maxVolume": { "value": 816.47, "date": "2026-01-15", "sourceSet": { /* set 1 of entry 1042 */ } },
    "estimated1RM": { "value": 129.27, "date": "2026-01-15", "sourceSet": { /* set 1 of entry 1042 */ } } } } }
```

`setNumber` counts from 1, in the order the sets were sent. The history shows them in the same order. A set with 0 reps never holds a record. If the period has no other set, `records` is null and the period has a `message`. For the whole history, `from`, `to` and `unfinished` are null. A period is `unfinished` until 12:00 UTC on the day after its last day, when that day has ended everywhere on Earth.

## Compare two periods: `GET /personal-records/comparison`

This adds `compareFrom` and `compareTo`, and all four days are required. The API does not calculate the difference. The example was sent on 10 February 2026.

```http
GET /personal-records/comparison?userId=client-7&exerciseName=bench%20press&from=2026-02-01&to=2026-02-28&compareFrom=2026-01-01&compareTo=2026-01-31
```
```jsonc
{ "userId": "client-7", "exerciseName": "bench press", "unit": "kg",
  "period": { "from": "2026-02-01", "to": "2026-02-28", "unfinished": true, "records": null,
    "message": "No set with at least one rep was logged for this exercise in this period." },
  "compareWith": { "from": "2026-01-01", "to": "2026-01-31", "unfinished": false, "records": { /* as above */ } } }
```

## Errors

Every error uses the format of [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html). An unknown path gets 404, an unknown field or parameter gets 400, and an unexpected failure gets 500 without internal details. A 400 lists every error at once, up to 100, and `detail` says if there are more. A list that is too long gives one error, and its items are not checked. A body that is not a JSON object gets 400 without `errors` ([ADR 0004](adr/0004-invalid-input-is-refused.md)). The exception is a request that Node.js refuses before the API sees it, for example because the URL and the headers together are over 16 KB, or because it is not valid HTTP. That answer has no body.

```json
{ "type": "about:blank", "title": "Bad Request", "status": 400, "detail": "2 errors were found.",
  "errors": [{ "field": "entries[1].sets[0].unit", "message": "`unit` must be kg or lb." },
             { "field": "entries[1].sets[0].reps", "message": "`reps` must be a whole number from 0 to 10,000." }] }
```

A 503 means that the server is busy, the request took too long, or the database cannot be reached. It has the header `Retry-After: 1`, except when a read took too long. A write gets "Not confirmed. Send again with the same key." or, without a key, "Not confirmed. Check the history before sending again." A read gets "The server is busy. Try again." or "The read took too long." After a 500 or no answer, a write is not confirmed either, so do the same. Keep the key until the answer is 200 or 201.
