import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';

/** Stands between the API and the database, to make the database hang or disappear. */
export class DatabaseProxy {
  private readonly sockets = new Set<Socket>();
  private hanging = false;
  private hangingAtBegin = false;
  /** How many transactions got no answer to their `begin`. */
  hungAtBegin = 0;

  private constructor(
    private readonly server: Server,
    private readonly target: URL,
    private port = 0,
  ) {
    server.on('connection', (fromApi) => {
      const toDatabase = connect(Number(target.port), target.hostname);
      let stuck = false;
      for (const [socket, other] of [
        [fromApi, toDatabase],
        [toDatabase, fromApi],
      ] as const) {
        this.sockets.add(socket);
        socket.on('error', () => undefined);
        socket.on('close', () => {
          this.sockets.delete(socket);
          other.destroy();
        });
        // Bytes that arrive while the database hangs are lost, as if nobody read them.
        socket.on('data', (bytes) => {
          if (this.hangingAtBegin && socket === fromApi && bytes.includes('begin')) {
            stuck = true;
            this.hungAtBegin += 1;
          }
          if (!this.hanging && !stuck) other.write(bytes);
        });
      }
    });
  }

  static async start(databaseUrl: string): Promise<DatabaseProxy> {
    const proxy = new DatabaseProxy(createServer(), new URL(databaseUrl));
    await proxy.accept();
    return proxy;
  }

  get url(): string {
    const url = new URL(this.target);
    url.host = `127.0.0.1:${this.port}`;
    return url.href;
  }

  /** The database accepts connections, but answers nothing. */
  hang(): void {
    this.hanging = true;
  }

  /** Connections open normally, but each one hangs when a transaction begins. */
  hangAtBegin(): void {
    this.hangingAtBegin = true;
  }

  run(): void {
    this.hanging = false;
    this.hangingAtBegin = false;
  }

  /** Cuts every connection. New ones are still possible. */
  cut(): void {
    for (const socket of this.sockets) socket.destroy();
  }

  /** The database is gone, and its port is closed. */
  async stop(): Promise<void> {
    const closed = once(this.server, 'close');
    this.server.close();
    this.cut();
    await closed;
  }

  /** The database is back on the same port. */
  async accept(): Promise<void> {
    this.server.listen(this.port, '127.0.0.1');
    await once(this.server, 'listening');
    this.port = (this.server.address() as AddressInfo).port;
  }
}
