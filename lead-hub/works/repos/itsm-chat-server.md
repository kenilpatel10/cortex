---
name: itsm-chat-server
title: ITSM chat server
match: ^itsm-chat-server
stack: Node.js (CommonJS), Express 4, Socket.IO 4, Puppeteer, axios, winston, args
---
## Commands
unit test: none found
lint: none found
run locally: npm start (runs node server.js; options --port 8000, --log, --log-path, --protocol, --api-base-url, --insecure; needs a running ServiceOps main server that answers /api/me, or pass --api-base-url to point at one)
## Never
- Never log the Authorization header or a token; the handshake log strips both.
- Never rename an event string in the Events map in src/server.js; clients send and listen for these exact strings.
- Never turn CORS on inside the app; Socket.IO is created with cors: false and nginx owns it.
- Never change ENCRYPTION_KEY in server.js alone; it must match VITE_ENCRYPTION_KEY in the frontend.
- Never edit .hivemind/ issue files by hand; use the hive CLI.
## Principles
### prefix-every-event-and-room
when: you add or change a socket event, a room join, or an emit
stages: understand, fix, review
check: every new socket.on, socket.join and io.to(...).emit in the diff uses `${MSP_PREFIX}-...`
from: src/server.js
Each tenant domain gets its own prefix (MSP_PREFIX, from the eventPrefix query when useDomainEventPrefix is "true").
Every event name and every room name is built as `${MSP_PREFIX}-<name>`.
An event or room without the prefix leaks messages across tenants.
Copy an existing handler such as CHAT_CLOSED and keep the same shape.

### event-names-are-a-wire-contract
when: you want to add, rename or tidy an event name
stages: understand, fix, review
check: new events are added as a key in the Events map; no existing value in that map changed
from: src/server.js
All event names live in the Events object at the top of src/server.js. Do not write the string inline.
The values are what the web and mobile clients use, so they cannot change here alone.
This includes TRANSFER_ACCEPTED, whose value is spelled "transfter_accepted". Leave it as it is.

### auth-rules-stay-in-the-auth-callback
when: the bug is about who can connect, tokens, guest users, or /api/me
stages: understand, reproduce, fix, review
check: the change is inside the function passed to init() in server.js, and the token order and id check are still there
from: server.js
The auth function is passed into init() from server.js; src/server.js only calls it.
The token is read from the Authorization header first, then the socket auth object, then query.token.
A user is accepted only when the id from /api/me equals the id in the query.
Guest users (query.isGuestUser) skip the token check; do not widen that path.

### keep-the-log-free-of-tokens
when: you add or change a log line near the handshake or auth
stages: fix, review
check: no new logger call prints headers.authorization, auth.token or query.token
from: src/server.js
The connection log copies headers and query, then deletes authorization and token before logging.
Follow that pattern for any new log of handshake data.
Use the winston logger passed in through options.logger, not console.log.

### decrypt-must-mirror-the-frontend
when: you touch decryptResponse, the key, or how the /api/me reply is read
stages: understand, fix, review
check: the change keeps AES-256-ECB with base64 input, and plain (not encrypted) payloads still pass through
from: server.js
decryptResponse mirrors decryptResponse in the frontend file src/utils/password.js.
The key must equal the frontend VITE_ENCRYPTION_KEY, so a change here needs the same change there.
A payload without a string "data" field is returned as is; keep that, endpoints switch one by one.
It uses node crypto on purpose, so do not add crypto-js.

### old-clients-must-still-connect
when: you change Socket.IO options or how the token reaches the server
stages: understand, fix, prove, review
check: allowEIO3: true and the query.token fallback are still present, or the lead agreed to remove them
from: src/server.js, server.js
The server sets allowEIO3: true so socket.io-client v2 still connects.
query.token is kept as a fallback during rollout of the header and auth-object token.
Removing either breaks clients that are already deployed.

### clean-up-in-memory-state-on-disconnect
when: you add state that tracks users, rooms or pages
stages: fix, prove, review
check: anything added to a module-level map is removed in the "disconnect" handler
from: src/server.js
Live users are kept in socketsMap and page presence in pageMap, both plain objects in memory.
The disconnect handler calls removeUserFromAllPages and deletes the user from socketsMap, then emits the new list.
New state must be cleared the same way, and the matching update event must be sent.

### security-pins-live-in-overrides
when: you upgrade or add a dependency
stages: fix, review
check: the "overrides" block in package.json still holds every pinned package at the same or a higher version
from: package.json
package.json pins vulnerable transitive packages in "overrides" (for example js-yaml, qs, engine.io, socket.io-parser).
These came from security (VAPT) fixes, as the commit history shows.
Do not drop or lower a pin when you change dependencies.

### track-work-with-hive
when: the task comes as a hive issue id, or you need to record progress
stages: understand, review
check: the issue state was changed with a hive command, and the session ended with hive ctl set-state
from: CLAUDE.md, AGENTS.md
Issues live in .hivemind/ as markdown and are changed only through the hive CLI.
Start by reading .hivemind/.agent.md, then hive show <id> --json.
Every session ends with hive ctl set-state (in_review, in_progress, or cancelled with a note); done needs explicit authority.
