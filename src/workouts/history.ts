/** What a page is filtered by, after normalising. Null means that the filter was not sent. */
export interface HistoryFilters {
  userId: string;
  /** A part of the normalised name. */
  exercise: string | null;
  from: string | null;
  to: string | null;
  muscleGroup: string | null;
}

/** The place of an entry in the history. No two entries share one. */
export interface Position {
  trainingDay: string;
  id: number;
}
