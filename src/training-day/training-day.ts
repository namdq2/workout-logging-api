const FIRST_DAY = '1900-01-01';
const HOUR = 60 * 60 * 1000;

// The example is fixed. Building it from the value received would cut the day from a UTC time,
// and that is the mistake the message warns about.
const WHAT_TO_SEND =
  '`date` must be the day the client trained, as YYYY-MM-DD, for example "2026-01-15". ' +
  'Use the date where the client was. Do not cut it from a UTC timestamp.';

/** Returns what is wrong with the `date` of a workout, or null. */
export function checkTrainingDay(value: unknown, now: Date): string | null {
  if (!hasDayFormat(value)) return WHAT_TO_SEND;
  return (
    checkCalendar('date', value) ??
    (value > latestDayOnEarth(now) ? '`date` must not be in the future.' : null)
  );
}

/** Returns what is wrong with a day in a filter or a period, or null. It may be in the future. */
export function checkDay(name: string, value: unknown): string | null {
  if (!hasDayFormat(value)) {
    return `\`${name}\` must be a day written as YYYY-MM-DD, for example "2026-01-15".`;
  }
  return checkCalendar(name, value);
}

/** A period is unfinished until its last day has ended everywhere on Earth, at UTC-12. */
export function isUnfinished(lastDay: string, now: Date): boolean {
  return now.getTime() < Date.parse(`${lastDay}T00:00:00Z`) + 36 * HOUR;
}

function hasDayFormat(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function checkCalendar(name: string, day: string): string | null {
  const parsed = new Date(`${day}T00:00:00Z`);
  // JavaScript reads 2026-02-30 as 2 March, so the day must survive the way back.
  if (Number.isNaN(parsed.getTime()) || toDay(parsed) !== day) {
    return `\`${name}\` must be a day that exists in the calendar.`;
  }
  return day < FIRST_DAY ? `\`${name}\` must not be before ${FIRST_DAY}.` : null;
}

// A day starts first at UTC+14.
function latestDayOnEarth(now: Date): string {
  return toDay(new Date(now.getTime() + 14 * HOUR));
}

function toDay(moment: Date): string {
  return moment.toISOString().slice(0, 10);
}
