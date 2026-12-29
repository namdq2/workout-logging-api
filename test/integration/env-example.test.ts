import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { expect, it } from 'vitest';
import { Settings } from '../../src/config/settings.js';

const example = parseEnv(readFileSync('.env.example', 'utf8')) as Record<string, string>;

/** The names that the settings ask for, whatever they are. */
function namesOfSettings(): string[] {
  const names = new Set<string>();
  new Settings(new Proxy({}, { get: (_, name) => (names.add(String(name)), undefined) }));
  return [...names];
}

it('.env.example lists every setting with its default', () => {
  expect(new Settings(example)).toEqual(new Settings({}));
  expect(Object.keys(example).sort()).toEqual([...namesOfSettings(), 'DATABASE_PASSWORD'].sort());
});

it('Docker Compose passes every setting on to the API', () => {
  const output = execFileSync(
    'docker',
    ['compose', '--env-file', '.env.example', 'config', '--format', 'json'],
    { encoding: 'utf8' },
  );
  const { services } = JSON.parse(output) as {
    services: { api: { environment: Record<string, string> } };
  };
  // This one is mounted, always at the default path.
  const passedOn = namesOfSettings().filter((name) => name !== 'MUSCLE_GROUPS_FILE');
  expect(Object.keys(services.api.environment).sort()).toEqual([...passedOn, 'PGPASSWORD'].sort());
});
