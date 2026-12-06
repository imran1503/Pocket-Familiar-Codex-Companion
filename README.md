# Pocket Familiar: Codex Companion

A Windows desktop companion concept for Codex, based on the attached Raiden Ei
design: an ornamental plum-and-gold chat window with the familiar seated beside
your chat list, then a compact pet icon when collapsed.

## Current draft

This is an Electron desktop app, not a browser-hosted web app. It creates a
frameless, transparent, always-on-top desktop window with a pet-only collapsed
state and an expanded multi-chat panel. Raiden Ei and Navia have matching
character art; the selected familiar appears in the sidebar, settings, and
collapsed icon.

The Projects sidebar groups chats into expandable workspaces. On startup, the
app imports recent Codex threads across your workspaces and groups them by
working folder. Projects, chats and messages, the selected chat, and familiar
preferences persist locally. You can also choose a folder for a project and
send a message to start a local Codex thread. Replies and thread activity stream
through the supported app-server, and imported threads show recent conversation
history.

## Run on Windows

Requires Node.js 22.12 or newer.

```powershell
npm install
npm start
```

The expanded window opens at the lower-right. Use the minus button to collapse
to the pet, then click the familiar to expand it again. Use the project heading
plus button to add a local project group. The close button quits the app.

## Development

```powershell
npm test
npm run test:e2e
npm run format
npm run format:check
```

See [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md),
and [docs/testing.md](docs/testing.md) for implementation details.

## Roadmap

- Add character art import and animation controls.
- Package and sign the Windows installer.
