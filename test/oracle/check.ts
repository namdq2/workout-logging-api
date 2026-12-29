import {
  expectedRecords, findBest, findCandidates, normaliseName, roundTo2, SCORES, toSteps,
} from './oracle.ts';
import type { OracleEntry, OracleSet, Unit } from './oracle.ts';
import { randomHistory } from './random-history.ts';

let failures = 0;

function check(name: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(ok ? `ok    ${name}` : `FAIL  ${name}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
}

function set(weight: string, unit: Unit, reps: number): OracleSet {
  return { reps, weight, unit };
}

function entry(id: number, date: string, sets: OracleSet[], exerciseName = 'Squat'): OracleEntry {
  return { id, date, exerciseName, sets };
}

function sources(entries: OracleEntry[], unit: Unit = 'kg'): string[] | null {
  const records = expectedRecords(entries, 'squat', null, unit);
  if (records === null) return null;
  return [records.maxWeight, records.maxVolume, records.estimated1RM]
    .map((record) => `${record.sourceSet.entryId}/${record.sourceSet.setNumber}`);
}

const example = [entry(1042, '2026-01-15', [set('225', 'lb', 8), set('110', 'kg', 3)], 'Bench Press')];
const january = { from: '2026-01-01', to: '2026-01-31' };
const set1 = { entryId: 1042, setNumber: 1, reps: 8, weight: 102.06, original: { weight: 225, unit: 'lb' } };
const set2 = { entryId: 1042, setNumber: 2, reps: 3, weight: 110, original: { weight: 110, unit: 'kg' } };

check('example of api.md in kg', expectedRecords(example, 'bench press', january, 'kg'), {
  maxWeight: { value: 110, date: '2026-01-15', sourceSet: set2 },
  maxVolume: { value: 816.47, date: '2026-01-15', sourceSet: set1 },
  estimated1RM: { value: 129.27, date: '2026-01-15', sourceSet: set1 },
});
// 225 × 8 = 1800 and 225 × 38 / 30 = 285.
check('example of api.md in lb', expectedRecords(example, 'bench press', january, 'lb'), {
  maxWeight: { value: 242.51, date: '2026-01-15', sourceSet: { ...set2, weight: 242.51 } },
  maxVolume: { value: 1800, date: '2026-01-15', sourceSet: { ...set1, weight: 225 } },
  estimated1RM: { value: 285, date: '2026-01-15', sourceSet: { ...set1, weight: 225 } },
});
check('the next month is empty',
  expectedRecords(example, 'bench press', { from: '2026-02-01', to: '2026-02-28' }, 'kg'), null);
check('both borders count', ['2026-01-14', '2026-01-15', '2026-01-16'].map((day) =>
  expectedRecords(example, 'bench press', { from: day, to: day }, 'kg') !== null), [false, true, false]);

check('225 lb is 102.05828325 kg', String(toSteps(set('225', 'lb', 1))), '10205828325000');
check('22.125 is shown as 22.13', roundTo2(22_125n, 1000n), 22.13);
check('22.1249 is shown as 22.12', roundTo2(221_249n, 10_000n), 22.12);
const half = expectedRecords([entry(1, '2026-01-01', [set('22.125', 'kg', 1)])], 'Squat', null, 'kg');
check('an original weight is not rounded, a volume is',
  [half?.maxWeight.value, half?.maxVolume.value], [22.125, 22.13]);

check('30 kg × 20 and 37.5 kg × 10 have equal estimates',
  SCORES.estimated1RM(set('30', 'kg', 20)) === SCORES.estimated1RM(set('37.5', 'kg', 10)), true);
check('225 lb × 8 and 150 lb × 12 have equal volumes',
  SCORES.maxVolume(set('225', 'lb', 8)) === SCORES.maxVolume(set('150', 'lb', 12)), true);
check('1000 lb × 100 and 589.081 kg × 77 have equal volumes',
  SCORES.maxVolume(set('1000', 'lb', 100)) === SCORES.maxVolume(set('589.081', 'kg', 77)), true);
const estimate = (weight: string, reps: number): number | undefined =>
  expectedRecords([entry(1, '2026-01-01', [set(weight, 'kg', reps)])], 'Squat', null, 'kg')?.estimated1RM.value;
check('estimates of 01-business.md',
  [estimate('40', 30), estimate('75', 1), estimate('100', 3), estimate('80', 10)], [80, 77.5, 110, 106.67]);

const bench = set('100', 'kg', 5);
check('a late entry with an earlier day takes the tie',
  sources([entry(1, '2026-01-02', [bench]), entry(2, '2026-01-01', [bench])]), ['2/1', '2/1', '2/1']);
check('on one day the entry logged first wins, in any order of reading',
  sources([entry(10, '2026-01-01', [bench]), entry(9, '2026-01-01', [bench])]), ['9/1', '9/1', '9/1']);
check('in one entry the first set wins', sources([entry(1, '2026-01-01', [bench, bench])]), ['1/1', '1/1', '1/1']);
check('three records from three sets', sources([
  entry(1, '2026-01-01', [set('120', 'kg', 1), set('60', 'kg', 20), set('110', 'kg', 5)]),
], 'lb'), ['1/1', '1/2', '1/3']);

check('only zero reps gives null', sources([entry(1, '2026-01-01', [set('120', 'kg', 0)])]), null);
check('zero reps is passed over, and the set number still counts it',
  sources([entry(1, '2026-01-01', [set('120', 'kg', 0), set('0', 'kg', 3)])]), ['1/2', '1/2', '1/2']);
check('one name in several forms',
  [normaliseName('\u3000BENCH\u00a0\t Press\u0085'), normaliseName('De\u0301veloppe\u0301'), normaliseName('Developpe')],
  ['bench press', 'd\u00e9velopp\u00e9', 'developpe']);

const HISTORIES = 1000;
const counts = new Map<string, number>();
const invalid: string[] = [];
let entryCount = 0;

function isValid(history: ReturnType<typeof randomHistory>): boolean {
  const names = [history.exerciseName, ...history.entries.map((item) => item.exerciseName)];
  const days = [
    ...history.entries.map((item) => item.date),
    ...history.periods.flatMap((period) => (period === null ? [] : [period.from, period.to])),
  ];
  return names.every((name) => name.length <= 100 && normaliseName(name) !== '')
    && days.every((day) => day >= '1900-01-01' && day < '2026-12-01'
      && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day))
    && history.periods.every((period) => period === null || period.from <= period.to)
    && history.entries.length >= 3 && history.entries.length <= 12
    && history.entries.every((item) => item.sets.length >= 1 && item.sets.length <= 5
      && item.sets.every((one) => Number.isInteger(one.reps) && one.reps >= 0 && one.reps <= 10_000
        && toSteps(one) <= toSteps(set('5000', 'kg', 1))));
}

for (let seed = 1; seed <= HISTORIES; seed += 1) {
  const history = randomHistory(seed);
  const entries = history.entries.map((item, index) => ({ id: index + 1, ...item }));
  entryCount += entries.length;
  if (!isValid(history) || JSON.stringify(history) !== JSON.stringify(randomHistory(seed))) {
    invalid.push(String(seed));
  }

  const found = new Set<string>();
  for (const period of history.periods) {
    const candidates = findCandidates(entries, history.exerciseName, period);
    if (candidates.length === 0) found.add('a null result');
    if (candidates.length === 0 && period === null) found.add('a null result for the whole history');
    for (const score of Object.values(SCORES)) {
      const best = findBest(candidates, score);
      if (best === null) continue;
      for (const other of candidates) {
        if (other === best || score(other.set) !== score(best.set)) continue;
        if (other.date !== best.date) found.add('a tie decided by day');
        if (other.date !== best.date && other.entryId < best.entryId) found.add('a tie won by a late entry');
        if (other.date === best.date && other.entryId !== best.entryId) found.add('a tie decided by entry order');
        if (other.entryId === best.entryId) found.add('a tie decided by set order');
        if (other.set.weight !== best.set.weight) found.add('a tie between different weights');
        if (other.set.unit !== best.set.unit) {
          found.add('a mixed-unit tie');
          if (score(best.set) > 0n) found.add('a mixed-unit tie above zero');
        }
      }
    }
  }
  for (const name of found) counts.set(name, (counts.get(name) ?? 0) + 1);
}

check('every history is valid and repeatable', invalid, []);
console.log(`\n${HISTORIES} histories, ${entryCount} entries. Histories that contain:`);
for (const [name, count] of [...counts].sort()) console.log(`${String(count).padStart(5)}  ${name}`);
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
