# Testing

Run the state tests with:

```powershell
npm test
```

The unit tests use Node's built-in test runner and do not launch Electron. They
cover project grouping and toggling, adding projects and characters, unread
count, and routing a message to the correct chat.

Run the project navigation end-to-end test with:

```powershell
npm run test:e2e
```

This launches the actual Electron app with an isolated temporary profile. It
checks project expand/collapse, selecting a chat, creating a project, and
restoring saved project navigation after fully restarting the app. Project chat
messages and thread references persist locally. The end-to-end suite also checks
the Codex default familiar and creation preview, right-aligned messages,
composer menu actions and button spacing, the expanded and minimized status
badges, pet catalog search and pagination, verified direct installation,
installed artwork credits, and badge spacing. Catalog responses are mocked so
these checks do not depend on network availability; installation still writes
the verified test pet into the isolated app profile.

Run the desktop app with `npm start`. Check that it opens at the lower-right of the
desktop, stays above other windows, collapses to the familiar, and reopens from the
pet. Then switch chats and characters, create a named familiar, choose a project
folder, and send a Codex message.

The live Codex server and history import flows, updater, and packaged installer
are not covered yet.
