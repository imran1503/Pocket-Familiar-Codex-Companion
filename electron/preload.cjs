const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("companion", {
  setExpanded(expanded) {
    if (typeof expanded !== "boolean") return Promise.resolve(false);
    return ipcRenderer.invoke("companion:set-expanded", expanded);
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
});
