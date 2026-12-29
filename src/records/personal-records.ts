import { Injectable } from '@nestjs/common';
import { isUnfinished } from '../training-day/training-day.js';
import { showEstimated1RM, showVolume, showWeight, type Unit } from '../units/units.js';
import { readComparisonRequest, readRecordsRequest } from './record-input.js';
import { RecordStore, type BestSets, type Period, type SourceSet } from './record-store.js';

export interface RecordAnswer {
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

export interface PeriodAnswer {
  from: string | null;
  to: string | null;
  unfinished: boolean | null;
  records: Record<keyof BestSets, RecordAnswer> | null;
  message?: string;
}

export interface RecordsAnswer {
  userId: string;
  exerciseName: string;
  unit: Unit;
  period: PeriodAnswer;
}

export interface ComparisonAnswer extends RecordsAnswer {
  compareWith: PeriodAnswer;
}

/** Finds the three records of a client and an exercise. */
@Injectable()
export class PersonalRecords {
  constructor(private readonly store: RecordStore) {}

  async find(query: Record<string, string | string[]>): Promise<RecordsAnswer> {
    const { userId, exerciseName, exercise, unit, period } = readRecordsRequest(query);
    const [best] = await this.store.findBestSets(userId, exercise, [period]);
    return {
      userId,
      exerciseName,
      unit,
      period: toPeriodAnswer(period, best ?? null, unit, new Date()),
    };
  }

  async compare(query: Record<string, string | string[]>): Promise<ComparisonAnswer> {
    const { userId, exerciseName, exercise, unit, period, compareWith } =
      readComparisonRequest(query);
    const [best, otherBest] = await this.store.findBestSets(userId, exercise, [
      period,
      compareWith,
    ]);
    const now = new Date();
    return {
      userId,
      exerciseName,
      unit,
      period: toPeriodAnswer(period, best ?? null, unit, now),
      compareWith: toPeriodAnswer(compareWith, otherBest ?? null, unit, now),
    };
  }
}

function toPeriodAnswer(
  period: Period | null,
  best: BestSets | null,
  unit: Unit,
  now: Date,
): PeriodAnswer {
  const days =
    period === null
      ? { from: null, to: null, unfinished: null }
      : { ...period, unfinished: isUnfinished(period.to, now) };
  if (best === null) {
    const where = period === null ? '' : ' in this period';
    return {
      ...days,
      records: null,
      message: `No set with at least one rep was logged for this exercise${where}.`,
    };
  }
  return {
    ...days,
    records: {
      maxWeight: toRecordAnswer(best.maxWeight, showWeight, unit),
      maxVolume: toRecordAnswer(best.maxVolume, showVolume, unit),
      estimated1RM: toRecordAnswer(best.estimated1RM, showEstimated1RM, unit),
    },
  };
}

function toRecordAnswer(
  set: SourceSet,
  showValue: (set: SourceSet, unit: Unit) => number,
  unit: Unit,
): RecordAnswer {
  return {
    value: showValue(set, unit),
    date: set.trainingDay,
    sourceSet: {
      entryId: set.entryId,
      setNumber: set.setNumber,
      reps: set.reps,
      weight: showWeight(set, unit),
      original: { weight: set.weight, unit: set.unit },
    },
  };
}
