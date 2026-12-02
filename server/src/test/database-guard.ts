// Safety rules that keep the tests which use a real database away from your
// real one. These are plain functions, so tests can run them directly.

// A database counts as a test database only if "test" is a whole word in its
// name: nash_test, my-test-db, test. Names like "latest" or "contest" do not.
const TEST_NAME_PATTERN = /(^|[_-])test($|[_-])/i;

// The database name in an address, or null if the address has none.
// Only the part after the host counts: a user, host or query string that
// happens to say "test" proves nothing.
export function databaseNameOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));

    return name || null;
  } catch {
    return null;
  }
}

export function isTestDatabaseUrl(url: string | undefined): boolean {
  if (!url) return false;

  const name = databaseNameOf(url);

  return name !== null && TEST_NAME_PATTERN.test(name);
}

export function assertTestDatabaseUrl(url: string | undefined): void {
  if (!isTestDatabaseUrl(url)) {
    throw new Error(
      "Refusing to run: DATABASE_URL does not point at a test database " +
        "(the database name must contain the word 'test').",
    );
  }
}

// The test address is the real address with the database name changed to
// <name>_test. Throws if the real address cannot be understood, or if it
// already points at a test database.
export function buildTestDatabaseUrl(realUrl: string): string {
  const name = databaseNameOf(realUrl);

  if (!name) {
    throw new Error("DATABASE_URL has no database name.");
  }

  if (TEST_NAME_PATTERN.test(name)) {
    throw new Error(
      "DATABASE_URL in .env already points at a test database. " +
        ".env should hold your real database address.",
    );
  }

  const parsed = new URL(realUrl);
  parsed.pathname = `/${name}_test`;

  const testUrl = parsed.toString();

  assertTestDatabaseUrl(testUrl);

  return testUrl;
}

// The address with the password hidden, safe to print.
export function maskDatabaseUrl(url: string): string {
  return url.replace(/(:\/\/[^:/@]+:)[^@]*@/, "$1****@");
}

// Called by tests that use the database, before any query. The launcher
// (npm run test:db) sets NASH_TEST_DB; without it, nothing runs.
export function requireTestDatabase(): void {
  if (process.env["NASH_TEST_DB"] !== "1") {
    throw new Error(
      "These tests must be started with `npm run test:db`, which points them " +
        "at the test database. Refusing to run.",
    );
  }

  assertTestDatabaseUrl(process.env["DATABASE_URL"]);
}