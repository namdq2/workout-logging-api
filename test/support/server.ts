import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { request, type IncomingMessage } from 'node:http';
import { connect } from 'node:net';
import { json } from 'node:stream/consumers';

export interface Answer {
  status: number;
  headers: Headers;
  body: unknown;
}

/** The built API as its own process, on a free port. */
export class Server {
  output = '';

  private constructor(
    readonly process: ChildProcess,
    private port = 0,
  ) {
    for (const stream of [process.stdout, process.stderr]) {
      stream?.setEncoding('utf8').on('data', (text: string) => (this.output += text));
    }
  }

  static async start(
    databaseUrl: string,
    env: Record<string, string> = {},
    folder = '.',
  ): Promise<Server> {
    const server = new Server(
      spawn('node', ['dist/main.js'], {
        cwd: folder,
        env: { ...process.env, PORT: '0', DATABASE_URL: databaseUrl, ...env },
      }),
    );
    await until(() => server.output.includes('Listening on port') || !server.isAlive());
    const port = /Listening on port (\d+)/.exec(server.output)?.[1];
    if (port === undefined) throw new Error(`The API did not start:\n${server.output}`);
    server.port = Number(port);
    return server;
  }

  isAlive(): boolean {
    return this.process.exitCode === null && this.process.signalCode === null;
  }

  async stop(): Promise<number | null> {
    if (this.isAlive()) {
      this.process.kill('SIGTERM');
      await once(this.process, 'exit');
    }
    return this.process.exitCode;
  }

  /** The lines written for requests, as objects. */
  requestLines(): Record<string, unknown>[] {
    return this.output
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => (JSON.parse(line) as { message: unknown }).message)
      .filter((message): message is Record<string, unknown> => typeof message === 'object');
  }

  async send(path: string, init: RequestInit = {}): Promise<Answer> {
    const response = await fetch(`http://127.0.0.1:${this.port}${path}`, init);
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      body: text === '' ? null : (JSON.parse(text) as unknown),
    };
  }

  get(path: string, query: Record<string, string> = {}): Promise<Answer> {
    const search = new URLSearchParams(query).toString();
    return this.send(search === '' ? path : `${path}?${search}`);
  }

  /** Sends a header for each key. `fetch` cannot do this, because it joins them. */
  async logWithKeys(workout: unknown, keys: string[]): Promise<Answer> {
    const sent = request(`http://127.0.0.1:${this.port}/workout-entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': keys },
    });
    sent.end(JSON.stringify(workout));
    const [response] = (await once(sent, 'response')) as [IncomingMessage];
    return { status: response.statusCode!, headers: new Headers(), body: await json(response) };
  }

  /** Sends the first half of a request, and never the rest. */
  async sendHalf(): Promise<void> {
    const socket = connect(this.port, '127.0.0.1');
    socket.on('error', () => undefined);
    await once(socket, 'connect');
    socket.write('POST /workout-entries HTTP/1.1\r\nHost: localhost\r\n');
  }

  log(workout: unknown, key?: string): Promise<Answer> {
    return this.send('/workout-entries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key === undefined ? {} : { 'Idempotency-Key': key }),
      },
      body: typeof workout === 'string' ? workout : JSON.stringify(workout),
    });
  }
}

export async function until(
  condition: () => boolean | Promise<boolean>,
  timeoutMs = 15_000,
): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error('The condition did not become true in time.');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
