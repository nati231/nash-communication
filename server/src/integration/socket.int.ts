import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  api,
  createTestUser,
  signToken,
  startTestServer,
  testPrisma,
  type TestServer,
  type TestUser,
} from "../test/harness.js";
import {
  asRecord,
  connectClient,
  type TestClient,
} from "../test/socket-client.js";

const NOT_HOST = "Only the host can do that.";
const NOT_WAITING = "That person is no longer waiting.";
const NEEDS_BOTH = "A meeting and a person are required.";
const WAITING = "Waiting for the host to let you in.";

let server: TestServer;
let host: TestUser;
let guest: TestUser;
let guest2: TestUser;

const clients: TestClient[] = [];

async function connect(user: TestUser): Promise<TestClient> {
  const client = await connectClient(server, user.token);

  clients.push(client);

  return client;
}

async function newMeeting(): Promise<string> {
  const result = await api(server, "/api/meetings", {
    token: host.token,
    body: { title: "Socket test" },
  });

  assert.equal(result.status, 201);

  return String(asRecord(result.body["meeting"])["id"]);
}

async function hostJoins(meetingId: string): Promise<TestClient> {
  const client = await connect(host);
  const ack = await client.ask("meeting:join", { meetingId, name: "Host" });

  assert.equal(ack["success"], true);
  assert.equal(ack["host"], true);

  return client;
}

async function guestAsks(
  user: TestUser,
  meetingId: string,
  name = "A Guest",
): Promise<TestClient> {
  const client = await connect(user);
  const ack = await client.ask("meeting:join", { meetingId, name });

  assert.equal(ack["success"], false);
  assert.equal(ack["waiting"], true);
  assert.equal(ack["error"], WAITING);

  return client;
}

function waitingCount(data: Record<string, unknown>): number {
  const guests = data["guests"];

  return Array.isArray(guests) ? guests.length : -1;
}

function waitingIds(data: Record<string, unknown>): string[] {
  const guests = data["guests"];

  return Array.isArray(guests)
    ? guests.map((entry) => String(asRecord(entry)["userId"]))
    : [];
}

async function savedAsAdmitted(
  meetingId: string,
  userId: string,
): Promise<boolean> {
  const prisma = await testPrisma();
  const rows = await prisma.orm.public.MeetingParticipant.all();

  return rows.some(
    (row) =>
      String(row.meetingId) === meetingId && String(row.userId) === userId,
  );
}

before(async () => {
  server = await startTestServer();
  host = await createTestUser("host");
  guest = await createTestUser("guest");
  guest2 = await createTestUser("guesttwo");
});

after(async () => {
  for (const client of clients) client.disconnect();

  await server.close();
});

// Inside each group the tests depend on the ones before them, because they
// follow one meeting through its steps. Do not reorder them.

describe("connecting", () => {
  it("refuses a connection with no token, a bad token or a forged token", async () => {
    await assert.rejects(
      connectClient(server),
      /Authentication token is required/,
    );

    await assert.rejects(
      connectClient(server, "not.a.token"),
      /Invalid or expired token/,
    );

    await assert.rejects(
      connectClient(
        server,
        signToken(host.id, host.email, {
          secret: "some-other-secret-that-is-long-enough-123456",
        }),
      ),
      /Invalid or expired token/,
    );
  });

  it("accepts a valid token", async () => {
    const client = await connect(host);

    assert.ok(client.id.length > 0);
  });
});

describe("joining something that is not a meeting", () => {
  it("is refused, and chat and the whiteboard stay closed", async () => {
    const client = await connect(host);

    const missing = await client.ask("meeting:join", {});

    assert.equal(missing["success"], false);
    assert.equal(missing["error"], "A valid meetingId is required.");

    const tooLong = await client.ask("meeting:join", {
      meetingId: "a".repeat(201),
    });

    assert.equal(tooLong["error"], "A valid meetingId is required.");

    const unknown = await client.ask("meeting:join", {
      meetingId: "not-a-real-meeting",
    });

    assert.equal(unknown["success"], false);
    assert.equal(unknown["error"], "That meeting doesn't exist.");

    const chat = await client.ask("meeting:chat:send", {
      meetingId: "not-a-real-meeting",
      content: "hello",
    });

    assert.equal(chat["success"], false);
    assert.equal(chat["error"], "Join the meeting before sending messages.");

    const board = await client.ask("whiteboard:sync", {
      meetingId: "not-a-real-meeting",
    });

    assert.equal(board["success"], false);
    assert.equal(
      board["error"],
      "Join the meeting before using the whiteboard.",
    );
  });
});

describe("the host", () => {
  it("goes straight in and is shown an empty waiting list", async () => {
    const meetingId = await newMeeting();
    const client = await connect(host);

    const ack = await client.ask("meeting:join", { meetingId, name: "Host" });

    assert.equal(ack["success"], true);
    assert.equal(ack["host"], true);
    assert.deepEqual(ack["participants"], []);

    const list = await client.waitFor("meeting:waiting-list");

    assert.equal(list["meetingId"], meetingId);
    assert.equal(waitingCount(list), 0);
  });
});

describe("a guest the host has not let in", () => {
  let meetingId = "";
  let hostClient: TestClient;
  let guestClient: TestClient;

  before(async () => {
    meetingId = await newMeeting();
    hostClient = await hostJoins(meetingId);
    guestClient = await guestAsks(guest, meetingId, "Admin Impostor");
  });

  it("shows the host the guest's real account name, not the claimed one", async () => {
    const list = await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 1,
    );

    const entry = asRecord((list["guests"] as unknown[])[0]);

    assert.equal(entry["userId"], guest.id);
    assert.equal(entry["socketId"], guestClient.id);
    assert.equal(entry["name"], guest.name);
    assert.notEqual(entry["name"], "Admin Impostor");
  });

  it("is not listed twice when it asks again, and never sees the waiting list", async () => {
    const mark = hostClient.mark();
    const ack = await guestClient.ask("meeting:join", {
      meetingId,
      name: "Admin Impostor",
    });

    assert.equal(ack["waiting"], true);

    await hostClient.expectNone("meeting:waiting-list", mark);

    assert.equal(
      guestClient.events.some((event) => event.name === "meeting:waiting-list"),
      false,
    );
  });

  it("cannot chat, use the whiteboard, or hear the meeting", async () => {
    const chat = await guestClient.ask("meeting:chat:send", {
      meetingId,
      content: "let me in",
    });

    assert.equal(chat["success"], false);
    assert.equal(chat["error"], "Join the meeting before sending messages.");

    const board = await guestClient.ask("whiteboard:sync", { meetingId });

    assert.equal(board["success"], false);
    assert.equal(
      board["error"],
      "Join the meeting before using the whiteboard.",
    );

    const mark = guestClient.mark();
    const sent = await hostClient.ask("meeting:chat:send", {
      meetingId,
      content: "a private word for the room",
    });

    assert.equal(sent["success"], true);

    await guestClient.expectNone("meeting:chat:new", mark);
  });

  it("cannot admit or deny anyone, itself included", async () => {
    const hostMark = hostClient.mark();
    const guestMark = guestClient.mark();

    const admit = await guestClient.ask("meeting:admit", {
      meetingId,
      socketId: guestClient.id,
    });

    assert.equal(admit["success"], false);
    assert.equal(admit["error"], NOT_HOST);

    const deny = await guestClient.ask("meeting:deny", {
      meetingId,
      socketId: guestClient.id,
    });

    assert.equal(deny["success"], false);
    assert.equal(deny["error"], NOT_HOST);

    // Nothing changed: still waiting, and the host's list did not move.
    await guestClient.expectNone("meeting:admitted", guestMark);
    await hostClient.expectNone("meeting:waiting-list", hostMark);

    assert.equal(await savedAsAdmitted(meetingId, guest.id), false);
  });
});

describe("the host admits a guest", () => {
  let meetingId = "";
  let hostClient: TestClient;
  let guestClient: TestClient;
  let guest2Client: TestClient;

  before(async () => {
    meetingId = await newMeeting();
    hostClient = await hostJoins(meetingId);
    guestClient = await guestAsks(guest, meetingId, "Guest One");
    guest2Client = await guestAsks(guest2, meetingId, "Guest Two");

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 2,
    );
  });

  it("refuses an admit request with a missing meeting or person", async () => {
    const result = await hostClient.ask("meeting:admit", {});

    assert.equal(result["success"], false);
    assert.equal(result["error"], NEEDS_BOTH);
  });

  it("lets the person in and saves that, while the other keeps waiting", async () => {
    const hostMark = hostClient.mark();

    const result = await hostClient.ask("meeting:admit", {
      meetingId,
      socketId: guestClient.id,
    });

    assert.equal(result["success"], true);

    const told = await guestClient.waitFor("meeting:admitted");

    assert.equal(told["meetingId"], meetingId);

    const list = await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 1,
      hostMark,
    );

    assert.deepEqual(waitingIds(list), [guest2.id]);

    assert.equal(await savedAsAdmitted(meetingId, guest.id), true);
    assert.equal(await savedAsAdmitted(meetingId, guest2.id), false);
  });

  it("brings the admitted guest into the meeting, where host and guest can talk", async () => {
    const hostMark = hostClient.mark();

    const ack = await guestClient.ask("meeting:join", {
      meetingId,
      name: "Guest One",
    });

    assert.equal(ack["success"], true);
    assert.equal(ack["host"], false);

    const participants = ack["participants"];

    assert.ok(Array.isArray(participants));

    const seen = participants.map((entry) => asRecord(entry));
    const hostEntry = seen.find((entry) => entry["socketId"] === hostClient.id);

    assert.ok(hostEntry, "the guest should see the host in the meeting");
    assert.equal(hostEntry["name"], "Host");

    await hostClient.waitFor(
      "meeting:participant-joined",
      (data) => asRecord(data["participant"])["userId"] === guest.id,
      hostMark,
    );

    const chatMark = hostClient.mark();

    const sent = await guestClient.ask("meeting:chat:send", {
      meetingId,
      content: "hello host",
    });

    assert.equal(sent["success"], true);

    const heard = await hostClient.waitFor(
      "meeting:chat:new",
      (data) => asRecord(data["message"])["content"] === "hello host",
      chatMark,
    );

    const message = asRecord(heard["message"]);

    assert.equal(message["senderId"], guest.id);
    assert.equal(message["senderName"], "Guest One");
  });

  it("does not let an admitted guest admit or deny anyone else", async () => {
    const mark = guest2Client.mark();

    const admit = await guestClient.ask("meeting:admit", {
      meetingId,
      socketId: guest2Client.id,
    });

    assert.equal(admit["success"], false);
    assert.equal(admit["error"], NOT_HOST);

    const deny = await guestClient.ask("meeting:deny", {
      meetingId,
      socketId: guest2Client.id,
    });

    assert.equal(deny["success"], false);
    assert.equal(deny["error"], NOT_HOST);

    await guest2Client.expectNone("meeting:admitted", mark);
    await guest2Client.expectNone("meeting:denied", mark);

    assert.equal(await savedAsAdmitted(meetingId, guest2.id), false);
  });

  it("will not admit the same person twice", async () => {
    const result = await hostClient.ask("meeting:admit", {
      meetingId,
      socketId: guestClient.id,
    });

    assert.equal(result["success"], false);
    assert.equal(result["error"], NOT_WAITING);
  });
});

describe("the host turns a guest away", () => {
  it("keeps them out, saves nothing, and lets them ask again", async () => {
    const meetingId = await newMeeting();
    const hostClient = await hostJoins(meetingId);
    const guestClient = await guestAsks(guest, meetingId);

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 1,
    );

    const hostMark = hostClient.mark();

    const result = await hostClient.ask("meeting:deny", {
      meetingId,
      socketId: guestClient.id,
    });

    assert.equal(result["success"], true);

    const told = await guestClient.waitFor("meeting:denied");

    assert.equal(told["meetingId"], meetingId);

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 0,
      hostMark,
    );

    assert.equal(await savedAsAdmitted(meetingId, guest.id), false);

    // Being turned away does not block them from asking again.
    const again = await guestClient.ask("meeting:join", {
      meetingId,
      name: "A Guest",
    });

    assert.equal(again["success"], false);
    assert.equal(again["waiting"], true);

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 1,
      hostMark,
    );
  });
});

describe("a guest who has been admitted before", () => {
  it("skips the waiting room after a reload", async () => {
    const meetingId = await newMeeting();
    const hostClient = await hostJoins(meetingId);
    const firstVisit = await guestAsks(guest, meetingId, "Guest One");

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 1,
    );

    const admit = await hostClient.ask("meeting:admit", {
      meetingId,
      socketId: firstVisit.id,
    });

    assert.equal(admit["success"], true);

    await firstVisit.waitFor("meeting:admitted");

    const joined = await firstVisit.ask("meeting:join", {
      meetingId,
      name: "Guest One",
    });

    assert.equal(joined["success"], true);

    // The page is reloaded: the old connection goes away.
    const hostMark = hostClient.mark();

    firstVisit.disconnect();

    await hostClient.waitFor(
      "meeting:participant-left",
      (data) => data["userId"] === guest.id,
      hostMark,
    );

    // A new connection with the same login goes straight in.
    const joinMark = hostClient.mark();
    const secondVisit = await connect(guest);

    const again = await secondVisit.ask("meeting:join", {
      meetingId,
      name: "Guest One",
    });

    assert.equal(again["success"], true);
    assert.equal(again["host"], false);
    assert.notEqual(again["waiting"], true);

    await hostClient.waitFor(
      "meeting:participant-joined",
      (data) => asRecord(data["participant"])["userId"] === guest.id,
      joinMark,
    );
  });
});

describe("the waiting list when people leave or the host is late", () => {
  it("drops a guest who cancels", async () => {
    const meetingId = await newMeeting();
    const hostClient = await hostJoins(meetingId);
    const guestClient = await guestAsks(guest, meetingId);

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 1,
    );

    const mark = hostClient.mark();

    await guestClient.ask("meeting:leave", { meetingId });

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 0,
      mark,
    );
  });

  it("drops a guest whose connection closes", async () => {
    const meetingId = await newMeeting();
    const hostClient = await hostJoins(meetingId);
    const guestClient = await guestAsks(guest2, meetingId);

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 1,
    );

    const mark = hostClient.mark();

    guestClient.disconnect();

    await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 0,
      mark,
    );
  });

  it("shows a host who arrives late everyone already waiting", async () => {
    const meetingId = await newMeeting();

    // Two guests ask before the host has opened the meeting.
    await guestAsks(guest, meetingId);
    await guestAsks(guest2, meetingId);

    const hostClient = await hostJoins(meetingId);

    const list = await hostClient.waitFor(
      "meeting:waiting-list",
      (data) => waitingCount(data) === 2,
    );

    assert.deepEqual(waitingIds(list).sort(), [guest.id, guest2.id].sort());
  });
});