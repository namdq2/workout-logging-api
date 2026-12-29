// The expected personal records, worked out from the documents by reading every set once.
// All comparisons use whole numbers (BigInt), so nothing is rounded before a winner is chosen.

export type Unit = 'kg' | 'lb';
export interface OracleSet { reps: number; weight: string; unit: Unit }
export interface OracleEntry { id: number; date: string; exerciseName: string; sets: OracleSet[] }
export interface Period { from: string; to: string }

export interface ExpectedRecord {
  value: number;
  date: string;
  sourceSet: {
    entryId: number;
    setNumber: number;
    reps: number;
    weight: number;
    original: { weight: number; unit: Unit };
  };
}
export interface ExpectedRecords {
  maxWeight: ExpectedRecord;
  maxVolume: ExpectedRecord;
  estimated1RM: ExpectedRecord;
}

// One thousandth of each unit, counted in steps of 0.00000000001 kg. 1 lb is 0.45359237 kg.
const STEPS_PER_THOUSANDTH: Record<Unit, bigint> = { kg: 100_000_000n, lb: 45_359_237n };

export function toThousandths(weight: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(weight);
  if (match === null) throw new Error(`Not a weight with at most 3 decimals: ${weight}`);
  return BigInt((match[1] ?? '') + (match[2] ?? '').padEnd(3, '0'));
}

export function toSteps(set: OracleSet): bigint {
  return toThousandths(set.weight) * STEPS_PER_THOUSANDTH[set.unit];
}

// What each record compares. The estimate is weight × (30 + reps) / 30, and the division by 30
// changes no comparison, so it waits until the value is shown.
export const SCORES = {
  maxWeight: (set: OracleSet): bigint => toSteps(set),
  maxVolume: (set: OracleSet): bigint => toSteps(set) * BigInt(set.reps),
  estimated1RM: (set: OracleSet): bigint => toSteps(set) * BigInt(30 + set.reps),
};

export function normaliseName(name: string): string {
  return name
    .normalize('NFC')
    .toLowerCase()
    .replace(/\p{White_Space}+/gu, ' ')
    .replace(/^ | $/g, '');
}

// numerator / denominator with 2 decimals. A half goes up.
export function roundTo2(numerator: bigint, denominator: bigint): number {
  const hundredths = (numerator * 200n + denominator) / (denominator * 2n);
  return Number(hundredths) / 100;
}

function showSteps(steps: bigint, unit: Unit, divisor = 1n): number {
  return roundTo2(steps, STEPS_PER_THOUSANDTH[unit] * 1000n * divisor);
}

function showWeight(set: OracleSet, unit: Unit): number {
  return set.unit === unit ? Number(set.weight) : showSteps(toSteps(set), unit);
}

export interface Candidate { entryId: number; date: string; setNumber: number; set: OracleSet }

export function findCandidates(
  entries: OracleEntry[], exerciseName: string, period: Period | null,
): Candidate[] {
  const candidates: Candidate[] = [];
  for (const entry of entries) {
    if (normaliseName(entry.exerciseName) !== normaliseName(exerciseName)) continue;
    if (period !== null && (entry.date < period.from || entry.date > period.to)) continue;
    entry.sets.forEach((set, index) => {
      if (set.reps === 0) return;
      candidates.push({ entryId: entry.id, date: entry.date, setNumber: index + 1, set });
    });
  }
  return candidates;
}

// Higher score, then earlier day, then lower entry id, then lower set number.
function beats(a: Candidate, b: Candidate, score: (set: OracleSet) => bigint): boolean {
  const scoreA = score(a.set);
  const scoreB = score(b.set);
  if (scoreA !== scoreB) return scoreA > scoreB;
  if (a.date !== b.date) return a.date < b.date;
  if (a.entryId !== b.entryId) return a.entryId < b.entryId;
  return a.setNumber < b.setNumber;
}

export function findBest(
  candidates: Candidate[], score: (set: OracleSet) => bigint,
): Candidate | null {
  let best: Candidate | null = null;
  for (const candidate of candidates) {
    if (best === null || beats(candidate, best, score)) best = candidate;
  }
  return best;
}

function toRecord(best: Candidate, value: number, unit: Unit): ExpectedRecord {
  const { set } = best;
  return {
    value,
    date: best.date,
    sourceSet: {
      entryId: best.entryId,
      setNumber: best.setNumber,
      reps: set.reps,
      weight: showWeight(set, unit),
      original: { weight: Number(set.weight), unit: set.unit },
    },
  };
}

// `entries` are those of one client. The result equals `records` in the answer, or null.
export function expectedRecords(
  entries: OracleEntry[], exerciseName: string, period: Period | null, unit: Unit,
): ExpectedRecords | null {
  const candidates = findCandidates(entries, exerciseName, period);
  const heaviest = findBest(candidates, SCORES.maxWeight);
  const largest = findBest(candidates, SCORES.maxVolume);
  const strongest = findBest(candidates, SCORES.estimated1RM);
  if (heaviest === null || largest === null || strongest === null) return null;
  return {
    maxWeight: toRecord(heaviest, showWeight(heaviest.set, unit), unit),
    maxVolume: toRecord(largest, showSteps(SCORES.maxVolume(largest.set), unit), unit),
    estimated1RM: toRecord(
      strongest, showSteps(SCORES.estimated1RM(strongest.set), unit, 30n), unit),
  };
}
