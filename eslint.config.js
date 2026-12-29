import eslint from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const MODULES = [
  'workouts',
  'records',
  'exercises',
  'units',
  'training-day',
  'requests',
  'database',
  'config',
];

// The only calls allowed between modules: docs/architecture.md, section 5.2.
const ALLOWED_CALLS = {
  workouts: ['exercises', 'units', 'training-day', 'requests', 'database', 'config'],
  records: ['exercises', 'units', 'training-day', 'requests', 'database'],
  exercises: ['config'],
  database: ['config'],
  units: [],
  'training-day': [],
  requests: [],
  config: [],
};

const moduleRules = MODULES.map((module) => ({
  files: [`src/${module}/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: MODULES.filter(
          (other) => other !== module && !ALLOWED_CALLS[module].includes(other),
        ).map((other) => ({
          group: [`../${other}/**`],
          message: `${module} may not call ${other}.`,
        })),
      },
    ],
  },
}));

export default defineConfig(
  globalIgnores(['dist', 'coverage', 'drizzle']),
  eslint.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
  },
  ...moduleRules,
);
