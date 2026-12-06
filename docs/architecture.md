# Architecture

## Desktop runtime

Pocket Familiar is an Electron desktop application. Electron's main process owns
the frameless, transparent, always-on-top window. The renderer is local HTML, CSS,
and JavaScript loaded from disk; the app does not start a local HTTP server.

The preload bridge exposes a narrow API to resize between the expanded chat
panel and collapsed familiar, maximize the window, quit the app, and receive a
collapse event. The renderer has no Node.js access. Context isolation and
Chromium sandboxing are enabled.

## Current draft

The sidebar groups chats under expandable project rows. Each project owns its
chat records, including messages and status. Projects, chats, expanded state,
selected chat, and familiar preferences persist in renderer local storage. The
app does not connect to Codex or an AI service yet. Raiden Ei and Navia use
transparent local art assets shared between the sidebar, picker, and collapsed
pet.

## Planned Codex integration

Use the supported local Codex app-server over stdio. Map each visible chat to one
Codex thread, then stream its events into the same panel. Preserve Codex approval
requests for actions that touch files or run tools. Do not scrape the Codex UI.

Authentication, token storage, and thread persistence are intentionally out of
scope until that connection is designed. Never put tokens in renderer storage,
source control, or logs.
