import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The output of a passed test is shown too, because it holds the seed of the random histories.
    silent: false,
    projects: [
      { test: { name: 'unit', include: ['src/**/*.test.ts'] } },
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
