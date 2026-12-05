import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

import {
  api,
  createTestUser,
  signToken,
  startTestServer,
  testPrisma,
  uniqueSuffix,
  type TestServer,
  type TestUser,
} from "../test/harness.js";

const BAD_LOGIN = "Invalid email or password";
const NEEDS_TOKEN = "Authorization token is required";
const BAD_TOKEN = "Invalid or expired token";

let server: TestServer;
let alice: TestUser;
let bob: TestUser;

function record(value: unknown): Record<string, unknown> {
  assert.ok(
    typeof value === "object" && value !== null,
    "expected an object in the response",
  );

  return value as Record<string, unknown>;
}

// A token that claims it needs no signature at all.
function unsignedToken(userId: string, email: string): string {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");

  return `${part({ alg: "none", typ: "JWT" })}.${part({ userId, email })}.`;
}

before(async () => {
  server = await startTestServer();
  alice = await createTestUser("alice");
  bob = await createTestUser("bob");
});

after(async () => {
  await server.close();
});

describe("sign-up", () => {
  it("creates an account and never sends the password back", async () => {
    const email = `signup-${uniqueSuffix()}@nash-test.example`;

    const result = await api(server, "/api/auth/register", {
      body: { name: "Sign Up", email, password: "a-good-password" },
    });

    assert.equal(result.status, 201);

    const user = record(result.body["user"]);

    assert.equal(user["email"], email);
    assert.equal(user["name"], "Sign Up");
    assert.equal("passwordHash" in user, false);
    assert.equal("password" in user, false);

    // The saved password is a hash, not the password itself.
    const prisma = await testPrisma();
    const row = await prisma.orm.public.User.first({ email });

    assert.ok(row, "the account should be in the database");

    const stored = String(row.passwordHash);

    assert.notEqual(stored, "a-good-password");
    assert.match(stored, /^\$2[aby]\$/);
  });

  it("refuses an email that is already registered", async () => {
    const result = await api(server, "/api/auth/register", {
      body: { name: "Copy", email: alice.email, password: "a-good-password" },
    });

    assert.equal(result.status, 409);
    assert.equal(result.body["message"], "User with this email already exists");
  });

  it("refuses bad input and creates no account", async () => {
    const shortEmail = `short-${uniqueSuffix()}@nash-test.example`;

    const shortPassword = await api(server, "/api/auth/register", {
      body: { name: "Short", email: shortEmail, password: "short" },
    });

    assert.equal(shortPassword.status, 400);
    assert.equal(
      shortPassword.body["message"],
      "Password must be at least 8 characters",
    );

    const badEmail = await api(server, "/api/auth/register", {
      body: { name: "Bad", email: "not-an-email", password: "a-good-password" },
    });

    assert.equal(badEmail.status, 400);
    assert.equal(badEmail.body["message"], "Enter a valid email address");

    const prisma = await testPrisma();

    assert.equal(
      await prisma.orm.public.User.first({ email: shortEmail }),
      null,
    );
  });
});

describe("login", () => {
  it("signs in with the right password and returns a 7-day token", async () => {
    const result = await api(server, "/api/auth/login", {
      body: { email: alice.email, password: alice.password },
    });

    assert.equal(result.status, 200);

    const user = record(result.body["user"]);

    assert.equal(user["email"], alice.email);
    assert.equal("passwordHash" in user, false);

    const token = String(result.body["token"]);

    assert.equal(token.split(".").length, 3);

    const payload = record(
      jwt.verify(token, process.env["JWT_SECRET"] ?? "", {
        algorithms: ["HS256"],
      }),
    );

    assert.equal(payload["userId"], alice.id);
    assert.equal(payload["email"], alice.email);
    assert.equal(
      Number(payload["exp"]) - Number(payload["iat"]),
      7 * 24 * 60 * 60,
    );
  });

  it("ignores capital letters and spaces in the email", async () => {
    const result = await api(server, "/api/auth/login", {
      body: {
        email: `  ${alice.email.toUpperCase()} `,
        password: alice.password,
      },
    });

    assert.equal(result.status, 200);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrongPassword = await api(server, "/api/auth/login", {
      body: { email: alice.email, password: "not-the-password" },
    });

    const unknownEmail = await api(server, "/api/auth/login", {
      body: {
        email: `nobody-${uniqueSuffix()}@nash-test.example`,
        password: "not-the-password",
      },
    });

    assert.equal(wrongPassword.status, 401);
    assert.equal(wrongPassword.body["message"], BAD_LOGIN);
    assert.equal("token" in wrongPassword.body, false);

    assert.equal(unknownEmail.status, 401);
    assert.equal(unknownEmail.body["message"], BAD_LOGIN);
    assert.equal("token" in unknownEmail.body, false);
  });
});

describe("who am I (/api/auth/me)", () => {
  it("needs a login", async () => {
    const result = await api(server, "/api/auth/me");

    assert.equal(result.status, 401);
    assert.equal(result.body["message"], NEEDS_TOKEN);
  });

  it("returns the account for a valid token", async () => {
    const result = await api(server, "/api/auth/me", { token: alice.token });

    assert.equal(result.status, 200);
    assert.equal(record(result.body["user"])["email"], alice.email);
    assert.equal("passwordHash" in record(result.body["user"]), false);
  });

  it("refuses a malformed header", async () => {
    const result = await api(server, "/api/auth/me", {
      headers: { Authorization: "Basic abc" },
    });

    assert.equal(result.status, 401);
    assert.equal(result.body["message"], "Invalid authorization format");
  });

  it("refuses tokens that are garbage, forged, expired or from another algorithm", async () => {
    const secret = process.env["JWT_SECRET"] ?? "";

    const tokens: Record<string, string> = {
      garbage: "not.a.token",
      "signed with another secret": signToken(alice.id, alice.email, {
        secret: "some-other-secret-that-is-long-enough-123456",
      }),
      "expired an hour ago": signToken(alice.id, alice.email, {
        expiresIn: -3600,
      }),
      "claims it needs no signature": unsignedToken(alice.id, alice.email),
      "signed with HS384 instead of HS256": jwt.sign(
        { userId: alice.id, email: alice.email },
        secret,
        { algorithm: "HS384", expiresIn: 3600 },
      ),
    };

    for (const [description, token] of Object.entries(tokens)) {
      const result = await api(server, "/api/auth/me", { token });

      assert.equal(result.status, 401, description);
      assert.equal(result.body["message"], BAD_TOKEN, description);
    }
  });

  it("reports a missing account when the token is real but the account is gone", async () => {
    const ghostId = `ghost-${uniqueSuffix()}`;

    const result = await api(server, "/api/auth/me", {
      token: signToken(ghostId, "ghost@nash-test.example"),
    });

    assert.equal(result.status, 404);
    assert.equal(result.body["message"], "User not found");
  });
});

describe("user search", () => {
  it("needs a login", async () => {
    const result = await api(server, "/api/users/search?q=test");

    assert.equal(result.status, 401);
    assert.equal(result.body["message"], NEEDS_TOKEN);
  });

  it("refuses a search that is too short", async () => {
    const result = await api(server, "/api/users/search?q=a", {
      token: alice.token,
    });

    assert.equal(result.status, 400);
    assert.equal(
      result.body["message"],
      "Enter at least 2 characters to search.",
    );
  });

  it("finds a user by email and never reveals password hashes", async () => {
    const result = await api(
      server,
      `/api/users/search?q=${encodeURIComponent(bob.email)}`,
      { token: alice.token },
    );

    assert.equal(result.status, 200);

    const users = result.body["users"];

    assert.ok(Array.isArray(users));

    const found = users.map(record).find((user) => user["id"] === bob.id);

    assert.ok(found, "bob should be in the results");
    assert.equal(found["email"], bob.email);

    for (const user of users.map(record)) {
      assert.equal("passwordHash" in user, false);
      assert.equal("password" in user, false);
    }
  });
});

describe("creating a meeting", () => {
  it("needs a login", async () => {
    const result = await api(server, "/api/meetings", {
      body: { title: "No login" },
    });

    assert.equal(result.status, 401);
    assert.equal(result.body["message"], NEEDS_TOKEN);
  });

  it("makes the logged-in user the host, whatever the request says", async () => {
    const result = await api(server, "/api/meetings", {
      token: alice.token,
      body: { title: "Alice's meeting", hostId: bob.id },
    });

    assert.equal(result.status, 201);

    const meeting = record(result.body["meeting"]);

    assert.equal(meeting["title"], "Alice's meeting");
    assert.equal(String(meeting["hostId"]), alice.id);

    const prisma = await testPrisma();
    const row = await prisma.orm.public.Meeting.first({
      id: String(meeting["id"]),
    });

    assert.ok(row, "the meeting should be in the database");
    assert.equal(String(row.hostId), alice.id);
  });

  it("uses a default title when none is given", async () => {
    const result = await api(server, "/api/meetings", {
      token: alice.token,
      body: {},
    });

    assert.equal(result.status, 201);
    assert.equal(record(result.body["meeting"])["title"], "Nash Meeting");
  });

  it("refuses a title that is not text or is too long", async () => {
    const notText = await api(server, "/api/meetings", {
      token: alice.token,
      body: { title: 42 },
    });

    assert.equal(notText.status, 400);
    assert.equal(notText.body["message"], "title must be text");

    const tooLong = await api(server, "/api/meetings", {
      token: alice.token,
      body: { title: "a".repeat(201) },
    });

    assert.equal(tooLong.status, 400);
    assert.equal(
      tooLong.body["message"],
      "title cannot be longer than 200 characters",
    );
  });

  it("refuses a token whose account no longer exists", async () => {
    const result = await api(server, "/api/meetings", {
      token: signToken(`ghost-${uniqueSuffix()}`, "ghost@nash-test.example"),
      body: { title: "From a ghost" },
    });

    assert.equal(result.status, 401);
    assert.equal(
      result.body["message"],
      "Your account no longer exists. Please sign in again.",
    );
  });
});