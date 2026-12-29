import type { OracleEntry, OracleSet, Period, Unit } from './oracle.ts';

export interface RandomHistory {
  entries: Omit<OracleEntry, 'id'>[];
  exerciseName: string;
  periods: (Period | null)[];
}

class Random {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  // mulberry32
  private next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  // A whole number from min to max, both included.
  between(min: number, max: number): number {
    return min + (this.next() % (max - min + 1));
  }

  percent(chance: number): boolean {
    return this.between(1, 100) <= chance;
  }

  pick<T>(items: readonly T[]): T {
    return items[this.between(0, items.length - 1)] as T;
  }
}

// Every spelling in `same` is one exercise. Those in `others` are different exercises.
const EXERCISES = [
  {
    same: ['Bench Press', 'bench press', 'BENCH PRESS', '  Bench   Press ', 'Bench\tPress',
      'bench\u00a0press', '\u3000Bench\u2003Press\u2003', 'Bench\u0085Press'],
    others: ['Bench', 'BenchPress', 'Bench-Press', 'Incline Bench Press', 'BB Bench'],
  },
  {
    same: ['D\u00e9velopp\u00e9 couch\u00e9', 'De\u0301veloppe\u0301 couche\u0301',
      'D\u00c9VELOPP\u00c9  COUCH\u00c9', ' DE\u0301VELOPPE\u0301\u00a0COUCHE\u0301'],
    others: ['Developpe couche', 'D\u00e9velopp\u00e9', 'D\u00e9velopp\u00e9 couche'],
  },
  {
    same: ['K\u00e9o x\u00e0', 'Ke\u0301o xa\u0300', 'K\u00c9O X\u00c0', 'KE\u0301O\u2009 XA\u0300 '],
    others: ['Keo xa', 'K\u00e9o x\u00e1', 'K\u00e9o x\u00e0 1'],
  },
  {
    same: ['\u0110\u1ea9y ng\u1ef1c', '\u0110a\u0302\u0309y ngu\u031b\u0323c',
      '\u0111\u1ea8Y NG\u1ef0C', '\u0111\u00e2\u0309y  ng\u01b0\u0323c'],
    others: ['Day nguc', '\u0110\u1ea9y ng\u1ef1c 100%', '\u0110\u1ea9y_ng\u1ef1c'],
  },
];

// Days on both sides of the end of a month, with the two months they belong to.
const MONTH_ENDS: { days: string[]; first: Period; second: Period }[] = [
  {
    days: ['2024-02-01', '2024-02-28', '2024-02-29', '2024-03-01', '2024-03-31'],
    first: { from: '2024-02-01', to: '2024-02-29' }, second: { from: '2024-03-01', to: '2024-03-31' },
  },
  {
    days: ['2023-02-14', '2023-02-27', '2023-02-28', '2023-03-01', '2023-03-02'],
    first: { from: '2023-02-01', to: '2023-02-28' }, second: { from: '2023-03-01', to: '2023-03-31' },
  },
  {
    days: ['2025-12-01', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02'],
    first: { from: '2025-12-01', to: '2025-12-31' }, second: { from: '2026-01-01', to: '2026-01-31' },
  },
  {
    days: ['2026-04-15', '2026-04-29', '2026-04-30', '2026-05-01', '2026-05-31'],
    first: { from: '2026-04-01', to: '2026-04-30' }, second: { from: '2026-05-01', to: '2026-05-31' },
  },
  {
    days: ['2026-10-01', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-30'],
    first: { from: '2026-10-01', to: '2026-10-31' }, second: { from: '2026-11-01', to: '2026-11-30' },
  },
  {
    days: ['1900-01-01', '1900-01-31', '1900-02-01', '1900-02-28'],
    first: { from: '1900-01-01', to: '1900-01-31' }, second: { from: '1900-02-01', to: '1900-02-28' },
  },
];

function makeSet(thousandths: number, unit: Unit, reps: number): OracleSet {
  const decimals = String(thousandths % 1000).padStart(3, '0').replace(/0+$/, '');
  const whole = String(Math.floor(thousandths / 1000));
  return { reps, weight: decimals === '' ? whole : `${whole}.${decimals}`, unit };
}

function anyUnit(random: Random): Unit {
  return random.pick(['kg', 'lb'] as const);
}

// Sets that share exactly the same volume, such as 225 lb × 8 and 150 lb × 12.
function equalVolumes(random: Random): OracleSet[] {
  const unit = anyUnit(random);
  const step = random.pick([100, 125, 333, 750, 1001, 1875, 2500]);
  return [1, 2, 3, 4, 5, 6, 8, 10, 12].map((reps) => makeSet((step * 120) / reps, unit, reps));
}

// Sets that share exactly the same estimate, such as 30 kg × 20 and 37.5 kg × 10.
function equalEstimates(random: Random): OracleSet[] {
  const unit = anyUnit(random);
  const step = random.pick([100, 125, 208, 333, 501, 625, 1111]);
  return [2, 6, 10, 15, 18, 20, 30].map((reps) => makeSet((step * 7200) / (30 + reps), unit, reps));
}

// 100,000 lb is exactly 589.081 kg × 77, so these are equal although their units differ.
function equalVolumesInBothUnits(): OracleSet[] {
  return [
    makeSet(1_000_000, 'lb', 100), makeSet(500_000, 'lb', 200), makeSet(800_000, 'lb', 125),
    makeSet(589_081, 'kg', 77),
  ];
}

function equalEstimatesInBothUnits(): OracleSet[] {
  return [
    makeSet(1_000_000, 'lb', 70), makeSet(500_000, 'lb', 170), makeSet(800_000, 'lb', 95),
    makeSet(589_081, 'kg', 47),
  ];
}

// Different sets that look equal after rounding.
function almostEqual(random: Random): OracleSet[] {
  const reps = random.between(1, 12);
  return random.pick([
    [makeSet(225_000, 'lb', 8), makeSet(150_000, 'lb', 12), makeSet(102_058, 'kg', 8), makeSet(68_039, 'kg', 12)],
    [makeSet(225_000, 'lb', reps), makeSet(102_058, 'kg', reps), makeSet(102_059, 'kg', reps)],
    [makeSet(100_000, 'kg', reps), makeSet(220_462, 'lb', reps), makeSet(220_463, 'lb', reps)],
    [makeSet(22_125, 'kg', reps), makeSet(22_124, 'kg', reps), makeSet(48_777, 'lb', reps)],
    [makeSet(5_000_000, 'kg', reps), makeSet(11_023_113, 'lb', reps), makeSet(4_999_999, 'kg', reps)],
  ]);
}

function repeatedSet(random: Random): OracleSet[] {
  return [makeSet(random.between(60_000, 200_000), anyUnit(random), random.between(1, 12))];
}

function zeroWeights(): OracleSet[] {
  return [makeSet(0, 'kg', 5), makeSet(0, 'lb', 5), makeSet(0, 'kg', 12), makeSet(0, 'lb', 1)];
}

function unrelatedSets(random: Random): OracleSet[] {
  return Array.from({ length: 8 }, () =>
    makeSet(random.between(20_000, 250_000), anyUnit(random), random.between(1, 20)));
}

function mainSets(random: Random): OracleSet[] {
  const make = random.pick([
    equalVolumes, equalVolumes, equalEstimates, equalEstimates, almostEqual, almostEqual,
    equalVolumesInBothUnits, equalEstimatesInBothUnits, repeatedSet, zeroWeights, unrelatedSets,
  ]);
  return make(random);
}

export function randomHistory(seed: number): RandomHistory {
  const random = new Random(seed);
  const exercise = random.pick(EXERCISES);
  const monthEnd = random.pick(MONTH_ENDS);
  const main = mainSets(random);
  const onlyZeroReps = random.percent(3);
  const lightWeight = main.some((set) => set.weight === '0') ? 0 : 5_000;

  function nextSet(): OracleSet {
    if (onlyZeroReps || random.percent(8)) {
      return makeSet(random.between(300_000, 900_000), anyUnit(random), 0);
    }
    if (random.percent(60)) return { ...random.pick(main) };
    return makeSet(random.between(0, lightWeight), anyUnit(random), random.between(1, 3));
  }

  const entries = Array.from({ length: random.between(3, 12) }, () => {
    const date = random.percent(5) ? '2020-06-15' : random.pick(monthEnd.days);
    if (random.percent(20)) {
      const heavy = makeSet(random.between(4_000_000, 4_900_000), 'kg', random.between(300, 900));
      return { date, exerciseName: random.pick(exercise.others), sets: [heavy] };
    }
    return {
      date,
      exerciseName: random.pick(exercise.same),
      sets: Array.from({ length: random.between(1, 5) }, nextSet),
    };
  });

  const day = random.pick(monthEnd.days);
  const [from, to] = [random.pick(monthEnd.days), random.pick(monthEnd.days)].sort() as [string, string];
  return {
    entries,
    exerciseName: random.pick(exercise.same),
    periods: [
      null,
      monthEnd.first,
      monthEnd.second,
      { from: day, to: day },
      { from, to },
      { from: '1950-06-01', to: '1950-06-30' },
    ],
  };
}
