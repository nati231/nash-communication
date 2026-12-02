import { before, describe, it } from "node:test";
import assert from "node:assert/strict";

import { prisma } from "../config/prisma.js";
import {
  databaseNameOf,
  requireTestDatabase,
} from "../test/database-guard.js";

describe("the test database", () => {
  before(() => {
    // Stops the whole file before any query if this is not the test database.
    requireTestDatabase();
  });

  it("is the test database, not the real one", () => {
    assert.equal(databaseNameOf(process.env["DATABASE_URL"] ?? ""), "nash_test");
  });

  it("has every table the app needs", async () => {
    assert.ok(Array.isArray(await prisma.orm.public.User.all()));
    assert.ok(Array.isArray(await prisma.orm.public.Meeting.all()));
    assert.ok(Array.isArray(await prisma.orm.public.MeetingParticipant.all()));
    assert.ok(Array.isArray(await prisma.orm.public.File.all()));
    assert.ok(Array.isArray(await prisma.orm.public.Conversation.all()));
    assert.ok(Array.isArray(await prisma.orm.public.Message.all()));
  });
});