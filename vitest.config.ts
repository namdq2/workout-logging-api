import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The output of a passed test is shown too, because it holds the seed of the random histories.
    silent: false,
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          // Far from UTC, so that using the time zone of the server by mistake turns a test red.
          env: { TZ: 'America/Los_Angeles' },
        },
      },
      {
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          globalSetup: ['test/support/global-setup.ts'],
          testTimeout: 30_000,
          hookTimeout: 60_000,
          // Every file has its own database and server, but they share the two CPUs of Docker.
          maxWorkers: 4,
        },
      },
    ],
  },
});
