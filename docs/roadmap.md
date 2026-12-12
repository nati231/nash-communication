# Nash Development Roadmap

## Phase 0 — Planning and Architecture

- [x] Define product vision
- [x] Choose product name: Nash
- [x] Create GitHub repository
- [x] Initialize local Git repository
- [x] Create project README
- [x] Document application architecture
- [ ] Define development environment
- [ ] Define initial dependency strategy

---

# Phase 1 — Frontend Foundation

## Goal

Build the visual foundation of Nash before implementing real-time functionality.

### Tasks

- [x] Initialize Next.js
- [x] Configure TypeScript
- [x] Configure Tailwind CSS
- [x] Add Lucide React
- [x] Create application layout
- [x] Create navigation/sidebar
- [x] Create dashboard
- [x] Create meeting cards
- [ ] Create user profile UI
- [ ] Create responsive layout
- [ ] Add dark/light theme
- [x] Create reusable UI components

---

# Phase 2 — Authentication

## Goal

Allow users to securely create accounts and authenticate.

### Tasks

- [ ] Design user authentication flow
- [x] Create registration page
- [x] Create login page
- [ ] Create logout functionality
- [x] Hash passwords
- [x] Create authentication middleware
- [ ] Protect private routes
- [ ] Create user profile
- [x] Test authentication

Notes: passwords are hashed with bcrypt (cost 12). Tokens are signed with
HS256, last 7 days, and the secret must be at least 32 characters. The meeting
and chat pages redirect to the login page when the saved token is missing or
rejected. Other pages are not covered yet. Sign-up, login, tokens and the
"who am I" endpoint are covered by automatic tests.

---

# Phase 3 — Database

## Goal

Create persistent application data.

### Tasks

- [x] Set up PostgreSQL
- [x] Configure Prisma
- [ ] Design database schema
- [x] Create User model
- [x] Create Meeting model
- [x] Create MeetingParticipant model
- [x] Create File model
- [x] Run migrations
- [x] Test database operations

Notes: Prisma 8 workflow used here: edit prisma/contract.prisma, run
`npx prisma contract emit` (from the server folder), then
`npx prisma migration plan --name <name> --from <hash of the database's current
version>`, check that the plan lists only the intended changes, then
`npx prisma db migrate`, then `npx prisma db verify`. The default origin in
migrations/app/refs/db.json is out of date, so always pass --from. Run Prisma
commands from the server folder, where prisma.config.ts lives. A second, empty
database called nash_test has the same tables and is used only by the tests.

---

# Phase 4 — Backend API

## Goal

Create the backend foundation.

### Tasks

- [x] Initialize Node.js server
- [x] Configure Express
- [x] Configure TypeScript
- [x] Create API structure
- [x] Add environment configuration
- [x] Add request validation
- [ ] Add error handling
- [x] Create user endpoints
- [x] Create meeting endpoints
- [x] Connect backend to PostgreSQL

Notes: validation covers sign-up, login, meeting creation, file uploads and user
search. It is not complete for every field everywhere. Sign-up and login now
hide unexpected error details; the rest of the API still needs the same
treatment. The server is built by createApp() in src/app.ts, and server.ts only
starts it, so tests can run their own copy.

---

# Phase 5 — Real-Time Communication

## Goal

Introduce Socket.IO.

### Tasks

- [x] Configure Socket.IO server
- [x] Connect frontend Socket.IO client
- [ ] Understand WebSockets
- [x] Create meeting rooms
- [x] Handle join events
- [x] Handle leave events
- [x] Handle participant events
- [x] Handle disconnect events

---

# Phase 6 — WebRTC Video Calling

## Goal

Implement real-time audio and video.

### Tasks

- [ ] Learn MediaStream
- [x] Request camera permission
- [x] Request microphone permission
- [x] Create RTCPeerConnection
- [ ] Understand SDP
- [x] Implement offers
- [x] Implement answers
- [x] Exchange ICE candidates
- [x] Build one-to-one video call
- [x] Add remote video
- [x] Add local video
- [x] Handle connection errors

Notes: calls use free STUN servers. An optional TURN relay can be switched on
with the NEXT_PUBLIC_TURN_* settings; it has not been tested with a real TURN
server yet.

---

# Phase 7 — Multi-User Meetings

## Goal

Allow multiple participants in the same meeting.

### Tasks

- [ ] Design participant architecture
- [x] Create participant state
- [x] Create video grid
- [x] Handle participants joining
- [x] Handle participants leaving
- [x] Handle peer connections
- [x] Handle connection failures
- [ ] Improve meeting UI

Notes: video was tested by hand with two participants. Meetings with three or
more people have not been tested with real video. Joining, host approval and
two guests waiting at the same time are covered by automatic tests over real
socket connections.

---

# Phase 8 — Screen Sharing

## Goal

Allow users to share their screen.

### Tasks

- [ ] Learn getDisplayMedia
- [x] Request screen capture
- [x] Add screen-sharing controls
- [x] Replace/add video track
- [x] Notify other participants
- [x] Stop screen sharing
- [x] Restore camera
- [x] Handle browser permissions

Notes: a person who joins without a camera can watch a shared screen but cannot
share their own, because their connections are receive-only for video.

---

# Phase 9 — Meeting Chat

## Goal

Create real-time meeting chat.

### Tasks

- [x] Create chat interface
- [x] Create Socket.IO chat events
- [x] Send messages
- [x] Receive messages
- [x] Display timestamps
- [ ] Display participants
- [ ] Handle disconnected users
- [ ] Improve chat UX

---

# Phase 10 — File Sharing

## Goal

Allow meeting participants to securely share files.

### Tasks

- [x] Design file upload flow
- [x] Create upload endpoint
- [x] Validate file types
- [x] Validate file sizes
- [x] Store file metadata
- [x] Implement download endpoint
- [x] Add authorization checks
- [x] Create file UI
- [x] Test unauthorized access

Notes: uploads, listing and downloads need a login, an existing meeting, and
being either the host or someone the host has admitted. Files are limited to
10 MB and a fixed list of types, and are stored under random names in
server/uploads. Automatic tests cover refused types, oversized and empty
files, people who were not let in, files from another meeting, and that
refused uploads leave nothing on disk. Known gaps: nothing deletes files when
a meeting ends, files live on local disk instead of cloud storage, and the
host cannot delete a file.

---

# Phase 11 — Collaborative Whiteboard

## Goal

Create a real-time shared whiteboard.

### Tasks

- [ ] Learn HTML Canvas
- [x] Create drawing surface
- [x] Implement pointer drawing
- [x] Implement eraser
- [x] Implement colors
- [x] Implement line width
- [x] Implement shapes
- [x] Implement text
- [x] Send drawing events through Socket.IO
- [x] Synchronize participants
- [x] Add undo/redo
- [x] Add clear board

Notes: the board lives in server memory only, so it is lost when the server
restarts or when the last person leaves the meeting. Anyone in the meeting can
draw and clear the board. Undo and redo only affect your own drawings, and a
redone drawing goes on top of everything else. Text is a single line of up to
200 characters, and placed shapes and text cannot be moved or edited, only
undone. The rules for what the server accepts (colors, ids, point counts, text
cleaning, board limits of 500 items, 2,000 points per stroke and 60,000 points
per board) live in src/validation/whiteboard.ts and are covered by automatic
tests. The socket events that carry drawings are not tested automatically, and
three or more people and touch screens were not tested.

---

# Phase 12 — Security

## Goal

Harden Nash against common security problems.

### Tasks

- [x] Review authentication
- [x] Review authorization
- [x] Review password handling
- [x] Validate API input
- [ ] Validate WebSocket events
- [x] Secure file uploads
- [x] Add rate limiting
- [ ] Review CORS
- [ ] Review cookies/tokens
- [ ] Review XSS protection
- [ ] Review CSRF considerations
- [ ] Review database security
- [x] Review environment variables
- [ ] Review HTTPS requirements

Done so far:
- User search needs a login. Creating a meeting needs a login and the host is
  taken from the token, not from the request.
- Meetings are host-approval only. The person who created a meeting joins
  directly; everyone else waits on a waiting list (kept in server memory, up to
  50 people) until the host admits or denies them. Admitted people are saved in
  the MeetingParticipant table, so they can rejoin without asking again. The
  host cannot remove someone who has already been admitted.
- meeting:join checks that the meeting exists in the database.
- Rate limits (kept in server memory, per address): 10 failed logins per 15
  minutes, 10 sign-ups per hour, 30 uploads per minute.
- Sign-up and login validate their input and never send internal error text to
  the browser; login takes the same time for unknown and known emails.
- Tokens use a pinned algorithm (HS256), on both the web checks and the socket
  check; a test proves a token signed with another algorithm is refused (that
  test is what found the checks were missing at first). JWT_SECRET is a random
  64-character value and the server refuses to start with one shorter than 32
  characters. .env is not tracked by git and was never committed.

Still open:
- Validate WebSocket events: the whiteboard events validate their input
  fully; chat, screen-share notices and WebRTC signaling have only basic checks
  and no rate limits.
- The login token is kept in localStorage, so a cross-site scripting bug would
  expose it. Moving it to a cookie is a larger change to decide on.
- Nothing limits how many whiteboards or waiting lists can exist at once, and
  the sign-up page still reveals which emails are registered (fixing that needs
  an email confirmation step).
- CORS, XSS, CSRF, database security and HTTPS were not reviewed.

---

# Phase 13 — Testing

## Goal

Test Nash systematically.

### Tasks

- [x] Unit tests
- [x] API tests
- [x] Authentication tests
- [x] Authorization tests
- [x] Socket.IO tests
- [ ] WebRTC manual testing
- [ ] Multi-browser testing
- [ ] Responsive testing
- [ ] Error handling tests

How the tests work:
- `npm test` (in the server folder) runs the tests that need no database:
  sign-up and login checks, the whiteboard rules, the file rules and the
  database safety guard.
- `npm run test:db` runs the tests that use a real database. It builds the
  address of nash_test from the one in .env, gives the tests a throwaway
  JWT_SECRET, and refuses to start unless the database name contains the word
  "test". The tests start their own copy of the server on a spare port, create
  random test accounts, and never touch the real nash database. PostgreSQL must
  be running (the Windows service postgresql-x64-18 is set to start manually).
  The test files run one at a time because several at once made the database
  connection time out.
- Covered: sign-up, login, tokens (garbage, forged, expired, wrong algorithm),
  user search, creating meetings, the login, sign-up and upload rate limits,
  every file rule and who may reach a meeting's files, and host approval over
  real socket connections (waiting list, admit, deny, reload, people leaving,
  a host who arrives late).
- Not covered: chat, screen-share, file-change notices, WebRTC signaling and
  the whiteboard events over sockets; anything in the browser pages; and error
  handling outside sign-up and login. Video between people was only tested by
  hand with two windows.

---

# Phase 14 — Production

## Goal

Deploy Nash.

### Tasks

- [ ] Prepare production environment
- [ ] Configure production database
- [ ] Configure backend
- [ ] Configure frontend
- [ ] Configure environment variables
- [ ] Configure HTTPS
- [ ] Configure WebRTC infrastructure
- [ ] Configure TURN if required
- [ ] Deploy
- [ ] Test production
- [ ] Update documentation

Notes to remember for deployment:
- Rate limits count per network address. Behind a hosting service's proxy the
  server would see one address for everyone, so Express needs the "trust proxy"
  setting.
- Generate a separate JWT_SECRET for production; never reuse the one on your
  computer.
- Whiteboards, waiting lists and rate-limit counters live in one server's
  memory. They are lost on restart, and running more than one server instance
  would break them (and the Socket.IO rooms) unless a shared adapter is added.
- Uploaded files are on local disk; move them to cloud storage.
- Cameras and microphones only work on HTTPS (or localhost).
- The tests must never be pointed at the production database; the test launcher
  only accepts a database whose name contains "test".

---

# Git Workflow

Every major feature should follow this process:

1. Understand the feature
2. Plan the implementation
3. Write the code
4. Run the application
5. Test the feature
6. Fix errors
7. Review the implementation
8. Commit the changes
9. Push to GitHub
10. Document important decisions