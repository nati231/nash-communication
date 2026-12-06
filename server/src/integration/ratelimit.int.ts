import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  api,
  createTestUser,
  startTestServer,
  testPrisma,
  uniqueSuffix,
  type TestServer,
  type TestUser,
} from "../test/harness.js";

const BAD_LOGIN = "Invalid email or password";
const NEEDS_TOKEN = "Authorization token is required";
const BLOCKED_LOGIN =
  "Too many failed sign-in attempts. Please wait 15 minutes and try again.";
const BLOCKED_REGISTER =
  "Too many accounts were created from this address. Try again later.";
const BLOCKED_UPLOAD =
  "You're uploading too quickly. Wait a minute and try again.";

let server: TestServer;
let alice: TestUser;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function wrongLogin() {
  return api(server, "/api/auth/login", {
    body: { email: alice.email, password: "wrong-password" },
  });
}

function rightLogin() {
  return api(server, "/api/auth/login", {
    body: { email: alice.email, password: alice.password },
  });
}

before(async () => {
  server = await startTestServer();
  alice = await createTestUser("alice");
});

after(async () => {
  await server.close();
});

// The counters are kept in the server's memory and every request in these
// tests comes from the same address, so the tests in each group depend on the
// ones before them. Do not reorder them.

describe("the login limit: 10 failed attempts per 15 minutes", () => {
  it("never counts successful logins", async () => {
    for (let attempt = 1; attempt <= 15; attempt += 1) {
      const result = await rightLogin();

      assert.equal(result.status, 200, `successful login ${attempt}`);
    }

    // The limiter takes a successful login back off the count a moment after
    // it answers, so let that settle before the next test starts counting.
    await sleep(150);
  });

  it("blocks the 11th failed attempt, and a success in between does not count", async () => {
    for (let attempt = 1; attempt <= 9; attempt += 1) {
      const result = await wrongLogin();

      assert.equal(result.status, 401, `failed attempt ${attempt}`);
      assert.equal(result.body["message"], BAD_LOGIN);
    }

    // A right password between failures must not use up an attempt.
    const success = await rightLogin();

    assert.equal(success.status, 200);

    await sleep(150);

    const tenth = await wrongLogin();

    assert.equal(tenth.status, 401, "the 10th failed attempt is still allowed");
    assert.equal(tenth.body["message"], BAD_LOGIN);

    const eleventh = await wrongLogin();

    assert.equal(eleventh.status, 429, "the 11th failed attempt is blocked");
    assert.equal(eleventh.body["message"], BLOCKED_LOGIN);
  });

  it("keeps refusing, even with the right password, once blocked", async () => {
    const result = await rightLogin();

    assert.equal(result.status, 429);
    assert.equal(result.body["message"], BLOCKED_LOGIN);
    assert.equal("token" in result.body, false);
  });
});

describe("the sign-up limit: 10 attempts per hour", () => {
  it("blocks the 11th attempt before it can create an account", async () => {
    // Every attempt counts, including ones that are refused for bad input.
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const result = await api(server, "/api/auth/register", { body: {} });

      assert.equal(result.status, 400, `attempt ${attempt}`);
      assert.equal(
        result.body["message"],
        "Name, email and password are required",
      );
    }

    // This one would have worked if it had not been blocked.
    const email = `blocked-${uniqueSuffix()}@nash-test.example`;

    const blocked = await api(server, "/api/auth/register", {
      body: { name: "Blocked", email, password: "a-good-password" },
    });

    assert.equal(blocked.status, 429);
    assert.equal(blocked.body["message"], BLOCKED_REGISTER);

    const prisma = await testPrisma();

    assert.equal(
      await prisma.orm.public.User.first({ email }),
      null,
      "no account should have been created",
    );
  });
});

describe("the upload limit: 30 uploads per minute", () => {
  const uploadPath = "/api/meetings/not-a-real-meeting/files";

  it("blocks the 31st upload, and only uploads", async () => {
    // These have no login, so each is refused after the limiter counts it.
    for (let attempt = 1; attempt <= 30; attempt += 1) {
      const result = await api(server, uploadPath, { method: "POST" });

      assert.equal(result.status, 401, `upload ${attempt}`);
      assert.equal(result.body["message"], NEEDS_TOKEN);
    }

    const blocked = await api(server, uploadPath, { method: "POST" });

    assert.equal(blocked.status, 429);
    assert.equal(blocked.body["message"], BLOCKED_UPLOAD);

    // Looking at the file list is not an upload, so it is never limited.
    const listing = await api(server, uploadPath);

    assert.equal(listing.status, 401);
    assert.equal(listing.body["message"], NEEDS_TOKEN);
  });
});