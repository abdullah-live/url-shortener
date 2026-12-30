import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';

/**
 * Sits between our code and PostgreSQL or Redis. Switching it off cuts all connections and
 * refuses new ones, which looks the same to our code as a server that has stopped.
 */
export class Switch {
  readonly url: string;
  private readonly sockets = new Set<Socket>();

  private constructor(
    private readonly server: Server,
    private readonly port: number,
    target: URL,
  ) {
    const url = new URL(target);
    url.host = `127.0.0.1:${port}`;
    this.url = url.href;
  }

  static async start(targetUrl: string): Promise<Switch> {
    const target = new URL(targetUrl);
    const server = createServer((incoming) => {
      const outgoing = connect(Number(target.port), target.hostname);
      for (const [socket, other] of [
        [incoming, outgoing],
        [outgoing, incoming],
      ] as const) {
        created.sockets.add(socket);
        socket.on('error', () => {});
        socket.on('close', () => {
          created.sockets.delete(socket);
          other.destroy();
        });
        socket.pipe(other);
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const created = new Switch(server, (server.address() as AddressInfo).port, target);
    return created;
  }

  async off(): Promise<void> {
    const closed = new Promise((resolve) => this.server.close(resolve));
    for (const socket of this.sockets) socket.destroy();
    await closed;
  }

  async on(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(this.port, '127.0.0.1', resolve));
  }
}
