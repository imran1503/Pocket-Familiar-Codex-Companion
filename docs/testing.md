# Testing

Run the state tests with:

```powershell
npm test
```

The tests use Node's built-in test runner and do not launch Electron. They cover
chat selection, unread count, adding a character, and routing a message to the
correct chat.

Run the desktop app with `npm start`. Check that it opens at the lower-right of the
desktop, stays above other windows, collapses to the familiar, and reopens from the
pet. Then switch chats and characters, create a named familiar, send a preview
message, and quit from the top-right control.

The Codex connection, updater, imported character art, and packaging are not
covered yet.
