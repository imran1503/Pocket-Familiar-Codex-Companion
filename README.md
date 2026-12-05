# Pocket Familiar: Codex Companion

A Windows desktop companion concept for Codex: a familiar stays on your desktop,
then expands into a multi-chat panel so replies and task progress are visible
without opening a separate chat window.

## Current draft

This is an Electron desktop app, not a browser-hosted web app. It creates a
frameless, transparent, always-on-top desktop window with a pet-only collapsed
state and an expanded multi-chat panel.

The current chats and replies are **sample preview content**. The app does not
connect to Codex yet.

## Run on Windows

Requires Node.js 22.12 or newer.

```powershell
npm install
npm start
```

The companion opens in the lower-right corner. Use the minus button to collapse
to the pet and click the pet to expand. The close button quits the app.

## Development

```powershell
npm test
npm run format
npm run format:check
```

See [docs/architecture.md](docs/architecture.md), [docs/security.md](docs/security.md),
and [docs/testing.md](docs/testing.md) for implementation details.

## Roadmap

- Connect to the supported local Codex app-server and stream task updates.
- Persist each chat's Codex thread reference and companion preferences.
- Add character art import and animation controls.
- Package and sign the Windows installer.
