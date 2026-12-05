const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("companion", {
  setExpanded(expanded) {
    if (typeof expanded !== "boolean") return Promise.resolve(false);
    return ipcRenderer.invoke("companion:set-expanded", expanded);
  },
  quit() {
    return ipcRenderer.invoke("companion:quit");
  },
});
