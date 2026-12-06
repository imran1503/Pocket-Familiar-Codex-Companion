# Security notes

- Electron runs the local interface with `nodeIntegration: false`,
  `contextIsolation: true`, and `sandbox: true`.
- The preload bridge exposes narrow window controls, a native folder picker,
  Codex message submission, and scoped approval responses. It does not expose
  general filesystem, shell, network, or IPC access to the renderer.
- A restrictive Content Security Policy blocks network connections and remote
  scripts in the renderer.
- New windows, navigation, and embedded webviews are blocked.
- The main process serves no local HTTP endpoint.
- The main process starts the user's installed Codex CLI app-server over stdio.
  Authentication stays in the CLI's existing sign-in flow; the companion does
  not read or store credentials.
- Projects and chat history, including Codex thread IDs, are stored in renderer
  local storage. A selected project folder is passed to app-server as the
  thread's working directory.
- Codex turns use workspace-write sandboxing, on-request command and file-change
  approvals, and disabled network access. Approval requests are shown in the
  conversation.

Character imports should accept validated image formats only and must never
execute imported content.
