import type pg from 'pg';

// The data of goal 3: 100,000 entries of 4 sets over five years. One client has 50,000 of them,
// half for one exercise. The other 50,000 belong to 500 other clients.
export const CLIENT = 'long-history';
export const EXERCISE = 'Bench Press';
export const CLIENT_ENTRIES = 50_000;
export const FIRST_DAY = '2021-01-01';
export const LAST_DAY = '2025-12-31';

// In these two months every set of the client is far lighter than in all others. This is the
// slowest case of ADR 0002: reading from the heaviest set down, they come last.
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

  // Half of the entries are in lb. Heavy sets have 60 to 160 kg or 135 to 355 lb, and light ones
  // 5 to 20 kg or 10 to 45 lb. 1 of 13 sets has 0 reps, and never holds a record.
  await client.query(
    `insert into sets
       (entry_id, set_number, user_id, exercise, training_day, reps, weight, unit, weight_kg)
     select id, set_number, user_id, exercise, training_day, floor(random() * 13), weight, unit,
       case unit when 'lb' then weight * 0.45359237 else weight end
     from (
       select e.*, set_number, case id % 4 / 2 when 0 then 'kg' else 'lb' end as unit,
         user_id = $1 and training_day between $2 and $3 as light
       from entries e cross join generate_series(1, 4) set_number
     ) planned
     cross join lateral (
       select case
         when unit = 'kg' and light then 5 + 0.5 * floor(random() * 31)
         when unit = 'kg' then 60 + 2.5 * floor(random() * 41)
         when light then 10 + 5 * floor(random() * 8)
         else 135 + 5 * floor(random() * 45)
       end::numeric as weight
     ) loaded
     order by id, set_number`,
    [CLIENT, LIGHT_MONTHS[0].from, LIGHT_MONTHS[1].to],
  );

  // PostgreSQL does this by itself a little later. Doing it now keeps it out of the measurement.
  await client.query('vacuum (analyze) entries, sets');
  await client.query('checkpoint');
}

/** Counts what was stored, so that the output shows what was measured. */
export async function describeData(client: pg.Client): Promise<string> {
  const { rows } = await client.query<{ line: string }>(
    `select format('%s entries and %s sets. One client: %s entries, %s of them %s.',
       (select count(*) from entries), (select count(*) from sets),
       count(*), count(*) filter (where exercise = lower($2)), $2) as line
     from entries where user_id = $1`,
    [CLIENT, EXERCISE],
  );
  return rows[0]!.line;
}
