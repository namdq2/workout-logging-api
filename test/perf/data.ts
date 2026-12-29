import assert from 'node:assert/strict';
import type pg from 'pg';

// The data of goal 3: 100,000 entries of 4 sets over five years. One client has 50,000 of them,
// half for one exercise. The other 50,000 belong to 500 other clients.
export const CLIENT = 'long-history';
export const EXERCISE = 'Bench Press';
export const CLIENT_ENTRIES = 50_000;
export const FIRST_DAY = '2021-01-01';
export const LAST_DAY = '2025-12-31';

// In these two months every set of the client is far lighter than in all others. This is the
// slowest case of ADR 0002: reading from the best set down, they come last in every record type.
export const LIGHT_MONTHS = [
  { from: '2023-06-01', to: '2023-06-30' },
  { from: '2023-07-01', to: '2023-07-31' },
] as const;

// Two exercises that the client did only 10 times. Finding them means reading the whole history.
export const RARE_NAME_PART = 'thrust';
export const RARE_GROUP = 'calves';

/** Fills the empty tables with SQL, because 100,000 requests would take too long. */
export async function fillDatabase(client: pg.Client): Promise<void> {
  // The same random numbers in every run.
  await client.query('select setseed(0.5)');

  // Entry n of both groups falls on the same day, so the clients are mixed in the table, as if
  // everyone logged day by day.
  await client.query(
    `insert into entries (user_id, exercise_name, exercise, training_day, position)
     select user_id, name, lower(name), $1::date + (n - 1) * ($2::date - $1::date + 1) / $3::int, 0
     from generate_series(1, $3::int) n
     cross join lateral (values
       ($4, case
         when n % 2 = 0 then $5
         when n % 5000 = 1 then 'Hip Thrust'
         when n % 5000 = 3 then 'Calf Raise'
         else (array['Squat', 'Deadlift', 'Pull-Up', 'Barbell Row', 'Plank'])[n / 2 % 5 + 1]
       end),
       ('client-' || n % 500, (array['Bench Press', 'Squat', 'Deadlift'])[n / 500 % 3 + 1])
     ) as entry (user_id, name)
     order by n, user_id`,
    [FIRST_DAY, LAST_DAY, CLIENT_ENTRIES, CLIENT, EXERCISE],
  );

  // Sets 2 and 4 of every entry are in lb, so each exercise has half of its sets in each unit.
  // Weights go in steps of 0.1. PostgreSQL can skip from one weight to the next, so many different
  // weights make a search slower: this is the harder case that ADR 0002 names.
  // Heavy sets have 60 to 160 kg or 135 to 355 lb, and light ones 5 to 20 kg or 10 to 45 lb.
  // Sets have 5 to 12 reps. 1 of 20 has 0 reps instead, and never holds a record.
  await client.query(
    `insert into sets
       (entry_id, set_number, user_id, exercise, training_day, reps, weight, unit, weight_kg)
     select id, set_number, user_id, exercise, training_day, reps, weight, unit,
       case unit when 'lb' then weight * 0.45359237 else weight end
     from (
       select e.*, set_number, case set_number % 2 when 0 then 'lb' else 'kg' end as unit,
         user_id = $1 and training_day between $2 and $3 as light
       from entries e cross join generate_series(1, 4) set_number
     ) planned
     cross join lateral (
       -- Counted in tenths, so that the stored decimals are exact.
       select (case
         when unit = 'kg' and light then 50 + floor(random() * 151)
         when unit = 'kg' then 600 + floor(random() * 1001)
         when light then 100 + floor(random() * 351)
         else 1350 + floor(random() * 2201)
       end / 10)::numeric as weight,
       case when random() < 0.05 then 0 else 5 + floor(random() * 8) end as reps
     ) loaded
     order by id, set_number`,
    [CLIENT, LIGHT_MONTHS[0].from, LIGHT_MONTHS[1].to],
  );

  // PostgreSQL does this by itself a little later. Doing it now keeps it out of the measurement.
  await client.query('vacuum (analyze) entries, sets');
  await client.query('checkpoint');
}

/**
 * Throws if the stored data is not that of goal 3, or is easier to search than it should be.
 * Otherwise describes it, so that the output shows what was measured.
 */
export async function checkData(client: pg.Client): Promise<string> {
  const { rows: totals } = await client.query<object>(
    `select count(*) filter (where user_id = $1)::int as of_client,
       count(*) filter (where user_id = $1 and exercise = lower($2))::int as of_exercise,
       count(*) filter (where user_id <> $1)::int as of_others,
       min(training_day) filter (where user_id = $1)::text as first_day,
       max(training_day) filter (where user_id = $1)::text as last_day,
       (select count(*)::int from (
         select from sets group by entry_id having count(*) = 4) entry) as with_4_sets
     from entries`,
    [CLIENT, EXERCISE],
  );
  assert.deepEqual(totals, [
    {
      of_client: CLIENT_ENTRIES,
      of_exercise: CLIENT_ENTRIES / 2,
      of_others: CLIENT_ENTRIES,
      first_day: FIRST_DAY,
      last_day: LAST_DAY,
      with_4_sets: 2 * CLIENT_ENTRIES,
    },
  ]);

  const { rows: exercises } = await client.query<{ exercise: string; lb: number; weights: number }>(
    `select exercise, avg((unit = 'lb')::int)::float as lb,
       count(distinct weight_kg)::int as weights
     from sets where user_id = $1 group by exercise`,
    [CLIENT],
  );
  for (const { exercise, lb } of exercises) {
    assert.ok(lb > 0.45 && lb < 0.55, `${exercise}: ${lb * 100}% of the sets are in lb, not half`);
  }

  const measured = exercises.find(({ exercise }) => exercise === EXERCISE.toLowerCase())!;
  assert.ok(measured.weights > 3000, `only ${measured.weights} different weights`);

  // In every record type, the best light set must come after the worst other set.
  const { rows: light } = await client.query<Record<string, boolean>>(
    `select
       max(weight_kg) filter (where light) < min(weight_kg) filter (where not light) as weight,
       max(volume) filter (where light) < min(volume) filter (where not light) as volume,
       max(one_rm) filter (where light) < min(one_rm) filter (where not light) as one_rm
     from (
       select weight_kg, weight_kg * reps as volume, weight_kg * (30 + reps) as one_rm,
         training_day between $3 and $4 as light
       from sets where user_id = $1 and exercise = lower($2) and reps > 0
     ) counted`,
    [CLIENT, EXERCISE, LIGHT_MONTHS[0].from, LIGHT_MONTHS[1].to],
  );
  assert.deepEqual(light, [{ weight: true, volume: true, one_rm: true }]);

  return (
    `${2 * CLIENT_ENTRIES} entries of 4 sets, from ${FIRST_DAY} to ${LAST_DAY}. ` +
    `One client has ${CLIENT_ENTRIES}, and ${CLIENT_ENTRIES / 2} of them are ${EXERCISE}: ` +
    `${(measured.lb * 100).toFixed(0)}% of the sets in lb, ${measured.weights} different weights.`
  );
}
