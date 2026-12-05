import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { requireTestDatabase } from "./database-guard.js";

// Helpers for the tests that use the test database. Everything here checks
// that it really is the test database before it loads any server code.

export type TestServer = {
  baseUrl: string;
  close: () => Promise<void>;
};

export type TestUser = {
  id: string;
  name: string;
  email: string;
  password: string;
  token: string;
};

export type ApiResult = {
  status: number;
  body: Record<string, unknown>;
};

// The database client, loaded only after the safety check passes.
export async function testPrisma() {
  requireTestDatabase();

  const { prisma } = await import("../config/prisma.js");

  return prisma;
}

// Starts a copy of the whole server on a spare port.
export async function startTestServer(): Promise<TestServer> {
  requireTestDatabase();

  const { createApp } = await import("../app.js");
  const { httpServer, io } = createApp();

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", () => resolve());
  });

  const { port } = httpServer.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      const closed = new Promise<void>((resolve) => {
        io.close(() => resolve());
      });

      httpServer.closeAllConnections();

      await closed;
    },
  };
}

export function signToken(
  userId: string,
  email: string,
  options: { secret?: string; expiresIn?: number } = {},
): string {
  const secret = options.secret ?? process.env["JWT_SECRET"] ?? "";

  return jwt.sign({ userId, email }, secret, {
    algorithm: "HS256",
    expiresIn: options.expiresIn ?? 3600,
  });
}

// A short random piece, so every test run uses names that cannot collide.
export function uniqueSuffix(): string {
  return randomUUID().replace(/-/g, "").slice(0, 8);
}

// Creates an account straight in the test database and gives it a login token.
// The label must be lowercase letters, because emails are stored in lowercase.
export async function createTestUser(label: string): Promise<TestUser> {
  const prisma = await testPrisma();

  const suffix = uniqueSuffix();
  const email = `${label}-${suffix}@nash-test.example`;
  const password = "test-password-123";
  const name = `Test ${label} ${suffix}`;

  const user = await prisma.orm.public.User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 4),
    avatarUrl: undefined,
  });

  const id = String(user.id);

  return { id, name, email, password, token: signToken(id, email) };
}

// Sends a request to the test server and returns the status and JSON body.
export async function api(
  server: TestServer,
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = { ...options.headers };

  if (options.token) headers["Authorization"] = `Bearer ${options.token}`;

  const hasBody = options.body !== undefined;

  if (hasBody) headers["Content-Type"] = "application/json";

  const response = await fetch(`${server.baseUrl}${path}`, {
    method: options.method ?? (hasBody ? "POST" : "GET"),
    headers,
    body: hasBody ? JSON.stringify(options.body) : undefined,
  });

  const parsed: unknown = await response.json().catch(() => ({}));

  return {
    status: response.status,
    body:
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {},
  };
}