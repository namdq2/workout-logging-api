export interface Answer {
  status: number;
  body: unknown;
  durationMs: number;
}

/** One line of the table: a request that is repeated, and what must come back. */
export interface Case {
  name: string;
  send: () => Promise<Answer>;
  /** Throws if the answer is wrong. */
  check: (answer: Answer) => void;
}

export interface Result {
  name: string;
  p50: number;
  p95: number;
  errors: number;
  firstError?: string;
}

const GOAL_MS = 200;
const AT_A_TIME = 10;
const WARM_UP_REQUESTS = 100;
const MEASURED_REQUESTS = 1000;

/** Sends a request and measures it until the last byte of the answer. */
export async function send(url: string, init?: RequestInit): Promise<Answer> {
  const start = performance.now();
  const response = await fetch(url, init);
  const text = await response.text();
  const durationMs = performance.now() - start;
  return { status: response.status, body: JSON.parse(text), durationMs };
}

/** Runs one case alone: a warm-up first, then the requests that count. */
export async function measure(testCase: Case): Promise<Result> {
  const warmUp = await repeat(testCase, WARM_UP_REQUESTS);
  const { durations, errors } = await repeat(testCase, MEASURED_REQUESTS);
  // A wrong answer is an error during the warm-up too. Only its time does not count.
  const allErrors = [...warmUp.errors, ...errors];
  return {
    name: testCase.name,
    p50: percentile(durations, 50),
    p95: percentile(durations, 95),
    errors: allErrors.length,
    firstError: allErrors[0],
  };
}

/** 10 senders. Each one sends its next request when it has the answer to the last one. */
async function repeat({ send, check }: Case, requests: number) {
  const durations: number[] = [];
  const errors: string[] = [];
  let started = 0;
  const sender = async () => {
    while (started < requests) {
      started += 1;
      try {
        const answer = await send();
        durations.push(answer.durationMs);
        check(answer);
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_A_TIME }, sender));
  return { durations, errors };
}

/** The smallest measured value that is not below the given part of all values. */
function percentile(values: number[], percent: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.ceil((sorted.length * percent) / 100) - 1] ?? NaN;
}

export function printResults(results: Result[]): void {
  console.log(`\n${MEASURED_REQUESTS} requests for each line, ${AT_A_TIME} at a time.`);
  console.log(
    `Each line repeats the same request after ${WARM_UP_REQUESTS} to warm up. The API has no cache.\n`,
  );
  console.log(`${'Request'.padEnd(48)}${'p50'.padStart(9)}${'p95'.padStart(9)}  errors`);
  for (const { name, p50, p95, errors, firstError } of results) {
    const times = [p50, p95].map((ms) => `${ms.toFixed(1)} ms`.padStart(9)).join('');
    const mark = p95 > GOAL_MS ? `  OVER THE GOAL OF ${GOAL_MS} ms` : '';
    console.log(`${name.padEnd(48)}${times}${String(errors).padStart(8)}${mark}`);
    if (firstError !== undefined) console.log(`  First error: ${firstError}`);
  }
}
