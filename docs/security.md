# Security notes

- Electron runs the local interface with `nodeIntegration: false`,
  `contextIsolation: true`, and `sandbox: true`.
- The preload bridge exposes only window resizing and quitting. It does not
  expose filesystem, shell, network, or general IPC access.
- A restrictive Content Security Policy blocks network connections and remote
  scripts in the renderer.
- New windows, navigation, and embedded webviews are blocked.
- The main process serves no local HTTP endpoint.
- This preview stores no Codex credentials or conversation history.

Before adding Codex access, use the official app-server/sign-in flow, protect
credentials with Windows user-scoped secure storage, and keep tool/file
permissions explicit. Character imports should accept validated image formats
only and must never execute imported content.
