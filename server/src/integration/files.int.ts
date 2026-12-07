import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  api,
  createTestUser,
  startTestServer,
  testPrisma,
  type TestServer,
  type TestUser,
} from "../test/harness.js";

const NEEDS_TOKEN = "Authorization token is required";
const NOT_LET_IN = "You haven't been let into this meeting.";
const HOST_TEXT = "hello from the host";

// The server keeps uploaded files here, relative to where it is started.
const UPLOADS = path.resolve(process.cwd(), "uploads");

let server: TestServer;
let host: TestUser;
let guest: TestUser;
let outsider: TestUser;
let meetingA = "";
let meetingB = "";
let hostFileId = "";

const meetingIds: string[] = [];

type Result = { status: number; body: Record<string, unknown> };

type FileToSend = { name: string; type: string; content: string };

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function record(value: unknown): Record<string, unknown> {
  assert.ok(
    typeof value === "object" && value !== null,
    "expected an object in the response",
  );

  return value as Record<string, unknown>;
}

function parse(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);

    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function authorization(token: string | undefined): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function filesUrl(meetingId: string): string {
  return `${server.baseUrl}/api/meetings/${meetingId}/files`;
}

// Sends one file as a form, the way the meeting page does. A null file sends a
// form with no file in it.
async function upload(
  meetingId: string,
  token: string | undefined,
  file: FileToSend | null,
): Promise<Result> {
  const form = new FormData();

  if (file) {
    form.append("file", new Blob([file.content], { type: file.type }), file.name);
  } else {
    form.append("note", "there is no file in this form");
  }

  const response = await fetch(filesUrl(meetingId), {
    method: "POST",
    headers: authorization(token),
    body: form,
  });

  return { status: response.status, body: parse(await response.text()) };
}

async function listFiles(
  meetingId: string,
  token: string | undefined,
): Promise<Result> {
  const response = await fetch(filesUrl(meetingId), {
    headers: authorization(token),
  });

  return { status: response.status, body: parse(await response.text()) };
}

async function downloadFile(
  meetingId: string,
  fileId: string,
  token: string | undefined,
): Promise<{ status: number; text: string; headers: Headers }> {
  const response = await fetch(`${filesUrl(meetingId)}/${fileId}`, {
    headers: authorization(token),
  });

  return {
    status: response.status,
    text: await response.text(),
    headers: response.headers,
  };
}

async function createMeeting(token: string): Promise<string> {
  const result = await api(server, "/api/meetings", {
    token,
    body: { title: "Files test" },
  });

  assert.equal(result.status, 201);

  const id = String(record(result.body["meeting"])["id"]);

  meetingIds.push(id);

  return id;
}

function storedFiles(): string[] {
  return fs.existsSync(UPLOADS) ? fs.readdirSync(UPLOADS) : [];
}

// Files that appeared in the uploads folder since the snapshot was taken.
function newStoredFiles(snapshot: Set<string>): string[] {
  return storedFiles().filter((name) => !snapshot.has(name));
}

before(async () => {
  server = await startTestServer();
  host = await createTestUser("host");
  guest = await createTestUser("guest");
  outsider = await createTestUser("outsider");
  meetingA = await createMeeting(host.token);
  meetingB = await createMeeting(host.token);
});

after(async () => {
  // Remove the files these tests put in the uploads folder.
  try {
    const prisma = await testPrisma();
    const records = await prisma.orm.public.File.all();

    for (const row of records) {
      if (!meetingIds.includes(String(row.meetingId))) continue;

      const stored = String(row.storedName);

      // Only plain names made by the server, never anything with a path in it.
      if (!/^[0-9a-f-]{36}$/.test(stored)) continue;

      fs.rmSync(path.join(UPLOADS, stored), { force: true });
    }
  } finally {
    await server.close();
  }
});

// Tests inside each group depend on the ones before them (the first upload
// creates the file that later tests ask for). Do not reorder them.

describe("a request with no login, or for a meeting that does not exist", () => {
  it("is refused for listing, downloading and uploading", async () => {
    const before = new Set(storedFiles());

    const list = await listFiles(meetingA, undefined);
    const download = await downloadFile(meetingA, "some-file", undefined);
    const send = await upload(meetingA, undefined, {
      name: "a.txt",
      type: "text/plain",
      content: "x",
    });

    assert.equal(list.status, 401);
    assert.equal(list.body["message"], NEEDS_TOKEN);

    assert.equal(download.status, 401);
    assert.equal(parse(download.text)["message"], NEEDS_TOKEN);

    assert.equal(send.status, 401);
    assert.equal(send.body["message"], NEEDS_TOKEN);

    assert.deepEqual(newStoredFiles(before), []);
  });

  it("gets a 404 for a meeting that does not exist", async () => {
    const before = new Set(storedFiles());

    const list = await listFiles("not-a-real-meeting", host.token);
    const send = await upload("not-a-real-meeting", host.token, {
      name: "a.txt",
      type: "text/plain",
      content: "x",
    });

    assert.equal(list.status, 404);
    assert.equal(list.body["message"], "Meeting not found");

    assert.equal(send.status, 404);
    assert.equal(send.body["message"], "Meeting not found");

    assert.deepEqual(newStoredFiles(before), []);
  });
});

describe("the host's files", () => {
  it("lets the host upload, list and download a file", async () => {
    const before = new Set(storedFiles());

    const result = await upload(meetingA, host.token, {
      name: "notes.txt",
      type: "text/plain",
      content: HOST_TEXT,
    });

    assert.equal(result.status, 201);

    const file = record(result.body["file"]);

    hostFileId = String(file["id"]);

    assert.equal(file["originalName"], "notes.txt");
    assert.equal(String(file["uploaderId"]), host.id);
    assert.equal(Number(file["size"]), HOST_TEXT.length);
    assert.equal("storedName" in file, false);

    // On disk it has a random name, never the name the uploader chose.
    const prisma = await testPrisma();
    const row = await prisma.orm.public.File.first({ id: hostFileId });

    assert.ok(row, "the file should be in the database");

    const stored = String(row.storedName);

    assert.match(stored, /^[0-9a-f-]{36}$/);
    assert.deepEqual(newStoredFiles(before), [stored]);
    assert.equal(fs.readFileSync(path.join(UPLOADS, stored), "utf8"), HOST_TEXT);

    // Listing shows it, and never shows where it is stored.
    const listing = await listFiles(meetingA, host.token);

    assert.equal(listing.status, 200);

    const files = listing.body["files"];

    assert.ok(Array.isArray(files));
    assert.ok(files.map(record).some((entry) => entry["id"] === hostFileId));

    for (const entry of files.map(record)) {
      assert.equal("storedName" in entry, false);
    }

    // Downloading gives the same content, as a download, with the sniffing
    // protection header.
    const download = await downloadFile(meetingA, hostFileId, host.token);

    assert.equal(download.status, 200);
    assert.equal(download.text, HOST_TEXT);
    assert.equal(download.headers.get("x-content-type-options"), "nosniff");

    const disposition = download.headers.get("content-disposition") ?? "";

    assert.match(disposition, /^attachment/);
    assert.ok(disposition.includes("notes.txt"));
  });

  it("keeps a non-English file name intact", async () => {
    const name = "ሰላም.txt";

    const result = await upload(meetingA, host.token, {
      name,
      type: "text/plain",
      content: "selam",
    });

    assert.equal(result.status, 201);

    const file = record(result.body["file"]);

    assert.equal(file["originalName"], name);

    const download = await downloadFile(
      meetingA,
      String(file["id"]),
      host.token,
    );

    assert.equal(download.status, 200);
    assert.equal(download.text, "selam");
    assert.ok(
      (download.headers.get("content-disposition") ?? "").includes(
        encodeURIComponent(name),
      ),
    );
  });

  it("refuses types that are not allowed, and saves nothing", async () => {
    const before = new Set(storedFiles());

    const program = await upload(meetingA, host.token, {
      name: "setup.exe",
      type: "application/octet-stream",
      content: "MZ",
    });

    assert.equal(program.status, 400);
    assert.equal(program.body["message"], "This file type is not allowed.");

    const disguised = await upload(meetingA, host.token, {
      name: "paper.pdf",
      type: "text/html",
      content: "<p>not a pdf</p>",
    });

    assert.equal(disguised.status, 400);
    assert.equal(
      disguised.body["message"],
      "The file's type does not match its extension.",
    );

    assert.deepEqual(newStoredFiles(before), []);
  });

  it("refuses a file over 10 MB and leaves nothing behind", async () => {
    const before = new Set(storedFiles());

    const result = await upload(meetingA, host.token, {
      name: "big.txt",
      type: "text/plain",
      content: "a".repeat(11 * 1024 * 1024),
    });

    assert.equal(result.status, 413);
    assert.equal(
      result.body["message"],
      "File is too large. The limit is 10 MB.",
    );

    await sleep(150);

    assert.deepEqual(newStoredFiles(before), []);
  });

  it("refuses an empty file and a form with no file", async () => {
    const before = new Set(storedFiles());

    const empty = await upload(meetingA, host.token, {
      name: "empty.txt",
      type: "text/plain",
      content: "",
    });

    assert.equal(empty.status, 400);
    assert.equal(empty.body["message"], "The file is empty");

    const none = await upload(meetingA, host.token, null);

    assert.equal(none.status, 400);
    assert.equal(none.body["message"], "No file was uploaded");

    await sleep(150);

    assert.deepEqual(newStoredFiles(before), []);
  });
});

describe("someone the host has not let in", () => {
  it("is refused for listing, downloading and uploading, and nothing is saved", async () => {
    const prisma = await testPrisma();
    const before = new Set(storedFiles());
    const rowsBefore = (await prisma.orm.public.File.all()).length;

    const list = await listFiles(meetingA, guest.token);
    const download = await downloadFile(meetingA, hostFileId, guest.token);
    const send = await upload(meetingA, guest.token, {
      name: "sneaky.txt",
      type: "text/plain",
      content: "I should not be here",
    });

    assert.equal(list.status, 403);
    assert.equal(list.body["message"], NOT_LET_IN);

    assert.equal(download.status, 403);
    assert.equal(parse(download.text)["message"], NOT_LET_IN);

    assert.equal(send.status, 403);
    assert.equal(send.body["message"], NOT_LET_IN);

    assert.deepEqual(newStoredFiles(before), []);
    assert.equal((await prisma.orm.public.File.all()).length, rowsBefore);
  });
});

describe("someone the host has let in", () => {
  it("can list, download and upload", async () => {
    // This is what the host's "Admit" button saves.
    const prisma = await testPrisma();

    await prisma.orm.public.MeetingParticipant.create({
      meetingId: meetingA,
      userId: guest.id,
    });

    const listing = await listFiles(meetingA, guest.token);

    assert.equal(listing.status, 200);

    const files = listing.body["files"];

    assert.ok(Array.isArray(files));
    assert.ok(files.map(record).some((entry) => entry["id"] === hostFileId));

    const download = await downloadFile(meetingA, hostFileId, guest.token);

    assert.equal(download.status, 200);
    assert.equal(download.text, HOST_TEXT);

    const send = await upload(meetingA, guest.token, {
      name: "reply.txt",
      type: "text/plain",
      content: "thanks",
    });

    assert.equal(send.status, 201);
    assert.equal(String(record(send.body["file"])["uploaderId"]), guest.id);

    // The host sees the guest's file too.
    const hostListing = await listFiles(meetingA, host.token);
    const hostFiles = hostListing.body["files"];

    assert.ok(Array.isArray(hostFiles));
    assert.ok(
      hostFiles
        .map(record)
        .some((entry) => entry["originalName"] === "reply.txt"),
    );
  });

  it("gets no access to another meeting", async () => {
    const list = await listFiles(meetingB, guest.token);
    const download = await downloadFile(meetingB, hostFileId, guest.token);

    assert.equal(list.status, 403);
    assert.equal(list.body["message"], NOT_LET_IN);

    assert.equal(download.status, 403);
    assert.equal(parse(download.text)["message"], NOT_LET_IN);
  });

  it("does not open the meeting to someone else", async () => {
    const list = await listFiles(meetingA, outsider.token);

    assert.equal(list.status, 403);
    assert.equal(list.body["message"], NOT_LET_IN);
  });
});

describe("files belong to their own meeting", () => {
  it("cannot be fetched through another meeting's address", async () => {
    const sent = await upload(meetingB, host.token, {
      name: "b-file.txt",
      type: "text/plain",
      content: "this one belongs to meeting B",
    });

    assert.equal(sent.status, 201);

    const bFileId = String(record(sent.body["file"])["id"]);

    // The host may enter both meetings, but a file only opens in its own.
    const wrongMeeting = await downloadFile(meetingA, bFileId, host.token);

    assert.equal(wrongMeeting.status, 404);
    assert.equal(parse(wrongMeeting.text)["message"], "File not found");

    const rightMeeting = await downloadFile(meetingB, bFileId, host.token);

    assert.equal(rightMeeting.status, 200);
    assert.equal(rightMeeting.text, "this one belongs to meeting B");
  });

  it("gets a 404 for a file that does not exist", async () => {
    const result = await downloadFile(meetingA, "not-a-real-file", host.token);

    assert.equal(result.status, 404);
    assert.equal(parse(result.text)["message"], "File not found");
  });
});