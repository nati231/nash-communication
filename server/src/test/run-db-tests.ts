import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parse } from "dotenv";

import { buildTestDatabaseUrl, maskDatabaseUrl } from "./database-guard.js";

// Starts the tests that need a database, pointed at the test database.
// Run it with `npm run test:db` from the server folder.

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

function main() {
  const envPath = path.resolve(process.cwd(), ".env");

  if (!fs.existsSync(envPath)) {
    stop(`Could not find ${envPath}. Run this from the server folder.`);
  }

  const realUrl = parse(fs.readFileSync(envPath))["DATABASE_URL"]?.trim();

  if (!realUrl) {
    stop("DATABASE_URL is missing from the server's .env file.");
  }

  let testUrl: string;

  try {
    testUrl = buildTestDatabaseUrl(realUrl);
  } catch (error) {
    stop(error instanceof Error ? error.message : String(error));
  }

  console.log(`Running database tests against: ${maskDatabaseUrl(testUrl)}`);

  const child = spawn(
    process.execPath,
        [
      "--import",
      "tsx",
      "--test",
      "--test-force-exit",
      "--test-concurrency=1",
      "src/**/*.int.ts",
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        // These win over anything in .env, which never overrides them.
        DATABASE_URL: testUrl,
        JWT_SECRET: randomBytes(32).toString("hex"),
        NASH_TEST_DB: "1",
      },
    },
  );

  child.on("exit", (code) => {
    process.exit(code ?? 1);
  });
}

main();