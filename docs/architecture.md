# Architecture

## Desktop runtime

Pocket Familiar is an Electron desktop application. Electron's main process owns
the frameless, transparent, always-on-top window. The renderer is local HTML, CSS,
and JavaScript loaded from disk; the app does not start a local HTTP server.

The preload bridge exposes narrow APIs for window controls, a native folder
picker, Codex messages, and approval responses. The renderer has no Node.js
access. Context isolation and Chromium sandboxing are enabled.

## Current draft

The sidebar groups chats under expandable project rows. Each project owns its
chat records, including messages and status. Projects, chats, expanded state,
selected chat, and familiar preferences persist in renderer local storage. Each
project can point to a folder selected with the native directory picker. On
startup, the main process starts the user's installed `codex app-server` over
stdio and discovers recent threads across workspaces, grouping them by working
folder. Saved threads are resumed on launch. Agent text and turn status stream
to the renderer, and the familiar's status aggregates live chat activity across
all projects. Importing a thread loads up to its 10 most recent turns into the
local conversation. Raiden Ei and Navia use transparent local art assets shared
between the sidebar, picker, and collapsed pet.

## Codex integration

The app-server connection uses the supported JSON-RPC protocol over stdio. Each
chat stores its Codex thread ID and working folder locally. The startup
discovery reads recent thread metadata and conversation history through the
app-server, then groups chats by their working folder. Turns use the
workspace-write sandbox with on-request approvals; command and file-change
requests are surfaced for explicit approval in the companion. Network access is
disabled for turns. Do not scrape the Codex UI.

Authentication stays with the installed Codex CLI and its normal sign-in flow.
The companion does not read or store Codex tokens. Never put tokens in renderer
storage, source control, or logs.
