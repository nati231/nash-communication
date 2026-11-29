import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  checkLoginInput,
  checkRegisterInput,
  type LoginCheck,
  type RegisterCheck,
} from "./auth.js";

const REQUIRED = "Name, email and password are required";
const BAD_AVATAR =
  "Profile picture must be a web link starting with http:// or https://";

function register(overrides: Record<string, unknown> = {}) {
  return checkRegisterInput({
    name: "Test User",
    email: "test@example.com",
    password: "12345678",
    ...overrides,
  });
}

function login(overrides: Record<string, unknown> = {}) {
  return checkLoginInput({
    email: "test@example.com",
    password: "any-password",
    ...overrides,
  });
}

function expectFailure(
  result: RegisterCheck | LoginCheck,
  message: string,
  status = 400,
) {
  assert.equal(result.ok, false, "expected the input to be refused");

  if (result.ok) return;

  assert.equal(result.message, message);
  assert.equal(result.status, status);
}

describe("sign-up checks", () => {
  it("accepts a valid sign-up and cleans it up", () => {
    const result = register({
      name: "  Test User  ",
      email: "  Test@Example.COM  ",
    });

    assert.equal(result.ok, true);

    if (!result.ok) return;

    assert.equal(result.value.name, "Test User");
    assert.equal(result.value.email, "test@example.com");
    assert.equal(result.value.password, "12345678");
    assert.equal(result.value.avatarUrl, undefined);
  });

  it("refuses a body that is not an object", () => {
    for (const body of [undefined, null, "text", 42, []]) {
      expectFailure(checkRegisterInput(body), REQUIRED);
    }
  });

  it("refuses missing fields", () => {
    expectFailure(register({ name: undefined }), REQUIRED);
    expectFailure(register({ name: "" }), REQUIRED);
    expectFailure(register({ email: undefined }), REQUIRED);
    expectFailure(register({ password: undefined }), REQUIRED);
  });

  it("refuses fields that are not text", () => {
    expectFailure(register({ name: 123 }), "Name and email must be strings");
    expectFailure(register({ email: 123 }), "Name and email must be strings");
    expectFailure(register({ password: 12345678 }), "Password must be a string");
  });

  it("refuses a name that is only spaces", () => {
    expectFailure(register({ name: "     " }), "Name is required");
  });

  it("limits the name to 100 characters", () => {
    assert.equal(register({ name: "a".repeat(100) }).ok, true);

    expectFailure(
      register({ name: "a".repeat(101) }),
      "Name cannot be longer than 100 characters",
    );
  });

  it("replaces control characters in the name", () => {
    const result = register({ name: "Te\u0000st" });

    assert.equal(result.ok, true);

    if (!result.ok) return;

    assert.equal(result.value.name, "Te st");
  });

  it("refuses emails that are not valid", () => {
    const bad = [
      "not-an-email",
      "a@b",
      "a b@example.com",
      "@example.com",
      "a@",
      "a".repeat(250) + "@example.com",
    ];

    for (const email of bad) {
      expectFailure(register({ email }), "Enter a valid email address");
    }
  });

  it("requires a password of at least 8 characters", () => {
    expectFailure(
      register({ password: "1234567" }),
      "Password must be at least 8 characters",
    );

    assert.equal(register({ password: "12345678" }).ok, true);
  });

  it("limits the password to 72 bytes, the most bcrypt reads", () => {
    const tooLong =
      "Password is too long (maximum 72 bytes; characters outside English letters count as more than one)";

    assert.equal(register({ password: "a".repeat(72) }).ok, true);
    expectFailure(register({ password: "a".repeat(73) }), tooLong);

    // "é" is two bytes, so 36 of them fit and 37 do not.
    assert.equal(register({ password: "é".repeat(36) }).ok, true);
    expectFailure(register({ password: "é".repeat(37) }), tooLong);
  });

  it("accepts web links for the profile picture", () => {
    for (const avatarUrl of [
      "https://example.com/me.png",
      "http://example.com/me.png",
    ]) {
      const result = register({ avatarUrl });

      assert.equal(result.ok, true);

      if (!result.ok) return;

      assert.equal(result.value.avatarUrl, avatarUrl);
    }
  });

  it("treats a missing profile picture as none", () => {
    for (const avatarUrl of [undefined, null, "", "   "]) {
      const result = register({ avatarUrl });

      assert.equal(result.ok, true);

      if (!result.ok) return;

      assert.equal(result.value.avatarUrl, undefined);
    }
  });

  it("refuses profile pictures that are not safe web links", () => {
    const bad: unknown[] = [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "ftp://example.com/me.png",
      "not a url",
      123,
      "https://example.com/" + "a".repeat(500),
    ];

    for (const avatarUrl of bad) {
      expectFailure(register({ avatarUrl }), BAD_AVATAR);
    }
  });
});

describe("login checks", () => {
  it("accepts a valid login and tidies the email", () => {
    const result = login({ email: "  Test@Example.COM " });

    assert.equal(result.ok, true);

    if (!result.ok) return;

    assert.equal(result.value.email, "test@example.com");
    assert.equal(result.value.password, "any-password");
  });

  it("refuses a body that is not an object", () => {
    for (const body of [undefined, null, "text", 42, []]) {
      expectFailure(checkLoginInput(body), "Email and password are required");
    }
  });

  it("refuses missing fields", () => {
    expectFailure(login({ email: undefined }), "Email and password are required");
    expectFailure(login({ password: undefined }), "Email and password are required");
    expectFailure(login({ email: "" }), "Email and password are required");
  });

  it("refuses fields that are not text", () => {
    expectFailure(login({ email: 123 }), "Email and password must be strings");
    expectFailure(login({ password: 123 }), "Email and password must be strings");
  });

  it("answers with the usual wrong-login message when the input is huge", () => {
    expectFailure(
      login({ email: "a".repeat(255) }),
      "Invalid email or password",
      401,
    );

    expectFailure(
      login({ password: "a".repeat(1001) }),
      "Invalid email or password",
      401,
    );

    assert.equal(login({ password: "a".repeat(1000) }).ok, true);
  });
});