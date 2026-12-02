import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  assertTestDatabaseUrl,
  buildTestDatabaseUrl,
  databaseNameOf,
  isTestDatabaseUrl,
  maskDatabaseUrl,
  requireTestDatabase,
} from "./database-guard.js";

const REAL = "postgresql://postgres:secret@localhost:5432/nash";
const TEST = "postgresql://postgres:secret@localhost:5432/nash_test";

describe("databaseNameOf", () => {
  it("reads the database name", () => {
    assert.equal(databaseNameOf(REAL), "nash");
    assert.equal(databaseNameOf(TEST), "nash_test");
  });

  it("ignores the query string", () => {
    assert.equal(databaseNameOf(`${REAL}?sslmode=require`), "nash");
  });

  it("returns null when there is no name or the address is nonsense", () => {
    assert.equal(databaseNameOf("postgresql://u:p@localhost:5432"), null);
    assert.equal(databaseNameOf("postgresql://u:p@localhost:5432/"), null);
    assert.equal(databaseNameOf("not a url"), null);
    assert.equal(databaseNameOf(""), null);
  });
});

describe("isTestDatabaseUrl", () => {
  it("accepts names where 'test' is a whole word", () => {
    for (const name of ["nash_test", "test", "my-test-db", "TEST", "app_test_2"]) {
      assert.equal(
        isTestDatabaseUrl(`postgresql://u:p@localhost:5432/${name}`),
        true,
        name,
      );
    }

    assert.equal(isTestDatabaseUrl(`${TEST}?sslmode=require`), true);
  });

  it("refuses the real database", () => {
    assert.equal(isTestDatabaseUrl(REAL), false);
  });

  it("refuses names that only contain the letters 'test'", () => {
    for (const name of ["latest", "contest", "testing", "attest", "protester"]) {
      assert.equal(
        isTestDatabaseUrl(`postgresql://u:p@localhost:5432/${name}`),
        false,
        name,
      );
    }
  });

  it("is not fooled by 'test' somewhere else in the address", () => {
    assert.equal(isTestDatabaseUrl("postgresql://test:test@localhost:5432/nash"), false);
    assert.equal(isTestDatabaseUrl("postgresql://u:p@test-host:5432/nash"), false);
    assert.equal(isTestDatabaseUrl("postgresql://u:p@localhost:5432/nash?label=test"), false);
    assert.equal(isTestDatabaseUrl("postgresql://u:p@localhost:5432/nash#test"), false);
  });

  it("refuses missing or unusable addresses", () => {
    for (const url of [undefined, "", "garbage", "postgresql://u:p@localhost:5432"]) {
      assert.equal(isTestDatabaseUrl(url), false);
    }
  });
});

describe("assertTestDatabaseUrl", () => {
  it("lets a test database through and stops everything else", () => {
    assert.doesNotThrow(() => assertTestDatabaseUrl(TEST));
    assert.throws(() => assertTestDatabaseUrl(REAL), /Refusing to run/);
    assert.throws(() => assertTestDatabaseUrl(undefined), /Refusing to run/);
  });
});

describe("buildTestDatabaseUrl", () => {
  it("turns the real address into the test address", () => {
    assert.equal(buildTestDatabaseUrl(REAL), TEST);
  });

  it("keeps the query string", () => {
    assert.equal(
      buildTestDatabaseUrl(`${REAL}?sslmode=require`),
      `${TEST}?sslmode=require`,
    );
  });

  it("never returns the real database", () => {
    assert.notEqual(buildTestDatabaseUrl(REAL), REAL);
    assert.equal(isTestDatabaseUrl(buildTestDatabaseUrl(REAL)), true);
  });

  it("refuses addresses it cannot use", () => {
    assert.throws(() => buildTestDatabaseUrl("postgresql://u:p@localhost:5432"), /no database name/);
    assert.throws(() => buildTestDatabaseUrl("not a url"), /no database name/);
  });

  it("refuses an address that is already a test database", () => {
    assert.throws(() => buildTestDatabaseUrl(TEST), /already points at a test database/);
  });
});

describe("maskDatabaseUrl", () => {
  it("hides the password and keeps the rest", () => {
    const masked = maskDatabaseUrl(REAL);

    assert.equal(masked, "postgresql://postgres:****@localhost:5432/nash");
    assert.equal(masked.includes("secret"), false);
  });
});

describe("requireTestDatabase", () => {
  function withEnvironment(
    values: { NASH_TEST_DB?: string; DATABASE_URL?: string },
    run: () => void,
  ) {
    const before = {
      NASH_TEST_DB: process.env["NASH_TEST_DB"],
      DATABASE_URL: process.env["DATABASE_URL"],
    };

    try {
      for (const [key, value] of Object.entries(values)) {
        process.env[key] = value;
      }

      for (const key of ["NASH_TEST_DB", "DATABASE_URL"] as const) {
        if (!(key in values)) delete process.env[key];
      }

      run();
    } finally {
      for (const [key, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it("refuses to run when the launcher did not start it", () => {
    withEnvironment({ DATABASE_URL: TEST }, () => {
      assert.throws(requireTestDatabase, /npm run test:db/);
    });
  });

  it("refuses the real database even when started by the launcher", () => {
    withEnvironment({ NASH_TEST_DB: "1", DATABASE_URL: REAL }, () => {
      assert.throws(requireTestDatabase, /Refusing to run/);
    });
  });

  it("refuses when there is no database address", () => {
    withEnvironment({ NASH_TEST_DB: "1" }, () => {
      assert.throws(requireTestDatabase, /Refusing to run/);
    });
  });

  it("passes only for the launcher plus a test database", () => {
    withEnvironment({ NASH_TEST_DB: "1", DATABASE_URL: TEST }, () => {
      assert.doesNotThrow(requireTestDatabase);
    });
  });
});