import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Its own project name gives it its own containers, volume, network and image. The name is fixed,
// so a new run first removes what a killed run left behind. Two runs at once are not possible.
const PROJECT = 'workout-logging-perf';

const COMPOSE = [
  'compose',
  ...['--project-name', PROJECT],
  ...['--file', 'docker-compose.yml'],
  ...['--file', 'test/perf/docker-compose.perf.yml'],
  // The defaults are measured, not the settings in the personal .env file...
  ...['--env-file', '/dev/null'],
];

// ...and not those in the shell. .env.example lists every setting.
const settings = Object.keys(parseEnv(readFileSync('.env.example', 'utf8')));
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !settings.includes(name))),
  // Port 0 lets Docker choose a free port for the API.
  PORT: '0',
};

export function startEnvironment(): { apiUrl: string; databaseUrl: string } {
  removeEnvironment();
  docker(...COMPOSE, 'up', '--build', '--wait', '--quiet-build');
  return {
    apiUrl: `http://${addressOf('api', 3000)}`,
    databaseUrl: `postgres://workout:workout@${addressOf('database', 5432)}/workout`,
  };
}

/** Removes only what belongs to this project name. */
export function removeEnvironment(): void {
  docker(...COMPOSE, 'down', '--volumes', '--remove-orphans');
  if (read('image', 'ls', '--quiet', `${PROJECT}-app`) !== '') {
    docker('image', 'rm', `${PROJECT}-app`);
  }
}

/** The processors and memory that Docker may use. */
export function dockerResources(): string {
  const [cpus, bytes] = read('info', '--format', '{{.NCPU}} {{.MemTotal}}').split(' ');
  return `${cpus} CPUs, ${(Number(bytes) / 1e9).toFixed(1)} GB`;
}

export function otherContainers(): string[] {
  return read('ps', '--format', '{{.Names}}')
    .split('\n')
    .filter((name) => name !== '' && !name.startsWith(`${PROJECT}-`));
}

function addressOf(service: string, port: number): string {
  return read(...COMPOSE, 'port', service, String(port));
}

function docker(...args: string[]): void {
  execFileSync('docker', args, { env, stdio: ['ignore', 'ignore', 'inherit'] });
}

function read(...args: string[]): string {
  return execFileSync('docker', args, { env, encoding: 'utf8' }).trim();
}
