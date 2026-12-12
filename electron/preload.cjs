const { contextBridge, ipcRenderer } = require("electron");

const companionApi = {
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
  listPetCatalog() {
    return ipcRenderer.invoke("companion:list-pet-catalog");
  },
  installPet(petId) {
    return ipcRenderer.invoke("companion:install-pet", petId);
  },
  openProjectFolder(folderPath) {
    return ipcRenderer.invoke("companion:open-project-folder", folderPath);
  },
  openExternal(url) {
    return ipcRenderer.invoke("companion:open-external", url);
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
};

if (process.env.POCKET_FAMILIAR_E2E === "1") {
  companionApi.getE2ESentMessages = () =>
    ipcRenderer.invoke("codex:e2e:get-sent-messages");
  companionApi.getE2EOpenedProjectFolders = () =>
    ipcRenderer.invoke("companion:e2e:get-opened-project-folders");
  companionApi.getE2EOpenedExternalUrls = () =>
    ipcRenderer.invoke("companion:e2e:get-opened-external-urls");
}

contextBridge.exposeInMainWorld("companion", companionApi);
