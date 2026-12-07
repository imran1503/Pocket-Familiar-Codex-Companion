const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("companion", {
  setExpanded(expanded) {
    if (typeof expanded !== "boolean") return Promise.resolve(false);
    return ipcRenderer.invoke("companion:set-expanded", expanded);
  },
  beginWindowDrag(pointer) {
    return ipcRenderer.invoke("companion:begin-window-drag", pointer);
  },
  updateWindowDrag(pointer) {
    return ipcRenderer.invoke("companion:update-window-drag", pointer);
  },
  endWindowDrag() {
    return ipcRenderer.invoke("companion:end-window-drag");
  },
  onCollapsed(callback) {
    if (typeof callback !== "function") return;
    ipcRenderer.on("companion:collapsed", callback);
  },
  toggleMaximize() {
    return ipcRenderer.invoke("companion:toggle-maximize");
  },
  quit() {
    return ipcRenderer.invoke("companion:quit");
  },
  chooseProjectFolder() {
    return ipcRenderer.invoke("companion:choose-project-folder");
  },
  getWorkspaceRoot() {
    return ipcRenderer.invoke("companion:get-workspace-root");
  },
  sendCodexMessage(request) {
    return ipcRenderer.invoke("codex:send-message", request);
  },
  resumeCodexThreads(threads) {
    return ipcRenderer.invoke("codex:resume-threads", threads);
  },
  discoverCodexThreads(request) {
    return ipcRenderer.invoke("codex:discover-threads", request);
  },
  resolveCodexApproval(request) {
    return ipcRenderer.invoke("codex:resolve-approval", request);
  },
  onCodexEvent(callback) {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, message) => callback(message);
    ipcRenderer.on("codex:event", listener);
    return () => ipcRenderer.removeListener("codex:event", listener);
  },
});
