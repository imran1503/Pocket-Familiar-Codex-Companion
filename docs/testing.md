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
messages and thread references persist locally.

Run the desktop app with `npm start`. Check that it opens at the lower-right of the
desktop, stays above other windows, collapses to the familiar, and reopens from the
pet. Then switch chats and characters, create a named familiar, choose a project
folder, and send a Codex message.

The live Codex server and history import flows, updater, imported character art,
and packaging are not covered yet.
