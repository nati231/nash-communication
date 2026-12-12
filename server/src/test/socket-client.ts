import assert from "node:assert/strict";
import { io, type Socket } from "socket.io-client";

import type { TestServer } from "./harness.js";

// A real socket connection to a test server, with a record of every event it
// receives, so tests can wait for an event or check that none arrived.

export type SocketEvent = { name: string; data: unknown };

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

export class TestClient {
  readonly socket: Socket;
  readonly events: SocketEvent[] = [];
  private checks: Array<() => void> = [];

  constructor(socket: Socket) {
    this.socket = socket;

    socket.onAny((name: string, ...args: unknown[]) => {
      this.events.push({ name, data: args[0] });

      for (const check of [...this.checks]) check();
    });
  }

  get id(): string {
    return this.socket.id ?? "";
  }

  // The position in the event record, to look only at events after this point.
  mark(): number {
    return this.events.length;
  }

  private find(
    name: string,
    predicate: (data: Record<string, unknown>) => boolean,
    since: number,
  ): Record<string, unknown> | undefined {
    const found = this.events
      .slice(since)
      .find((event) => event.name === name && predicate(asRecord(event.data)));

    return found ? asRecord(found.data) : undefined;
  }

  // Waits for an event (already received or still to come).
  waitFor(
    name: string,
    predicate: (data: Record<string, unknown>) => boolean = () => true,
    since = 0,
    timeoutMs = 3000,
  ): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.checks = this.checks.filter((check) => check !== check_);
      };

      const check_ = () => {
        const found = this.find(name, predicate, since);

        if (found) {
          cleanup();
          resolve(found);
        }
      };

      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Timed out waiting for the "${name}" event`));
      }, timeoutMs);

      this.checks.push(check_);
      check_();
    });
  }

  // Checks that no matching event arrives within a short time.
  async expectNone(
    name: string,
    since: number,
    predicate: (data: Record<string, unknown>) => boolean = () => true,
    waitMs = 300,
  ): Promise<void> {
    await sleep(waitMs);

    assert.equal(
      this.find(name, predicate, since),
      undefined,
      `an unexpected "${name}" event arrived`,
    );
  }

  // Sends an event and waits for the server's answer.
  async ask(event: string, payload: unknown): Promise<Record<string, unknown>> {
    const response: unknown = await this.socket
      .timeout(3000)
      .emitWithAck(event, payload);

    return asRecord(response);
  }

  disconnect(): void {
    this.socket.disconnect();
  }
}

// Connects with a login token (or none). Rejects with the server's reason if
// the connection is refused.
export function connectClient(
  server: TestServer,
  token?: string,
): Promise<TestClient> {
  const socket = io(server.baseUrl, {
    auth: token === undefined ? {} : { token },
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
  });

  const client = new TestClient(socket);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error("Timed out connecting to the test server"));
    }, 3000);

    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(client);
    });

    socket.once("connect_error", (error: Error) => {
      clearTimeout(timer);
      socket.disconnect();
      reject(error);
    });
  });
}