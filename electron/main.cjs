const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, dialog, ipcMain, screen } = require("electron");
const { CodexAppServer } = require("./codex.cjs");

const APP_ROOT = path.resolve(__dirname, "..");
const WINDOW_SIZES = {
  expanded: { width: 900, height: 600 },
  collapsed: { width: 104, height: 92 },
};

let mainWindow;
const codexServer = new CodexAppServer();
codexServer.onEvent = (message) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("codex:event", message);
  }
};

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(createMainWindow);
}

function positionForState(size, referenceBounds, center = false, alignLeft = false) {
  const reference = referenceBounds ?? screen.getPrimaryDisplay().workArea;
  const display = screen.getDisplayMatching(reference);
  const { x, y, width, height } = display.workArea;
  return {
    x: Math.round(
      center
        ? x + (width - size.width) / 2
        : alignLeft
          ? x + 24
          : x + width - size.width - 24,
    ),
    y: Math.round(y + (center ? (height - size.height) / 2 : height - size.height - 24)),
    ...size,
  };
}

function createMainWindow() {
  const initialBounds = positionForState(WINDOW_SIZES.expanded);
  mainWindow = new BrowserWindow({
    ...initialBounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: true,
    maximizable: true,
    minWidth: 900,
    minHeight: 600,
    minimizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    autoHideMenuBar: true,
    title: "Pocket Familiar · Codex Companion",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: true,
      devTools: !app.isPackaged,
    },
  });

  mainWindow.setAlwaysOnTop(true, "floating");
  mainWindow.setMenu(null);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    const appUrl = pathToFileURL(path.join(APP_ROOT, "index.html")).href;
    if (targetUrl !== appUrl) event.preventDefault();
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());
  mainWindow.on("ready-to-show", () => mainWindow.show());
  mainWindow.on("minimize", (event) => {
    event.preventDefault();
    setWindowExpanded(false);
    mainWindow.webContents.send("companion:collapsed");
  });
  mainWindow.on("closed", () => {
    mainWindow = undefined;
  });
  mainWindow.loadFile(path.join(APP_ROOT, "index.html"));
}

function setWindowExpanded(expanded) {
  if (!mainWindow) return false;
  const size = expanded ? WINDOW_SIZES.expanded : WINDOW_SIZES.collapsed;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  mainWindow.setMinimumSize(expanded ? 900 : 72, expanded ? 600 : 72);
  mainWindow.setBounds(positionForState(size, mainWindow.getBounds()));
  mainWindow.show();
  mainWindow.setAlwaysOnTop(true, "floating");
  return true;
}

ipcMain.handle("companion:set-expanded", (event, expanded) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  if (typeof expanded !== "boolean") return false;

  return setWindowExpanded(expanded);
});

ipcMain.handle("companion:toggle-maximize", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
  return true;
});

ipcMain.handle("companion:quit", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  app.quit();
  return true;
});

ipcMain.handle("companion:choose-project-folder", async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose project folder",
    properties: ["openDirectory", "createDirectory"],
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
});

ipcMain.handle("companion:get-workspace-root", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return null;
  return APP_ROOT;
});

ipcMain.handle("codex:send-message", async (event, request) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    return { error: "This window cannot send Codex messages." };
  }
  if (
    !request ||
    typeof request.cwd !== "string" ||
    typeof request.text !== "string" ||
    !request.text.trim() ||
    typeof request.chatId !== "string" ||
    (request.threadId !== undefined && typeof request.threadId !== "string")
  ) {
    return { error: "Choose a project folder and enter a message." };
  }

  try {
    if (!fs.statSync(request.cwd).isDirectory()) {
      return { error: "The selected project folder is no longer available." };
    }
    const threadId = await codexServer.sendMessage({
      cwd: request.cwd,
      text: request.text.trim(),
      threadId: request.threadId,
      chatId: request.chatId,
    });
    return { threadId };
  } catch (error) {
    return { error: error.message ?? "Could not connect to Codex." };
  }
});

ipcMain.handle("codex:resume-threads", async (event, threads) => {
  if (process.env.POCKET_FAMILIAR_DISABLE_CODEX_SYNC === "1") return [];
  if (!mainWindow || event.sender !== mainWindow.webContents) return [];
  if (
    !Array.isArray(threads) ||
    threads.length > 100 ||
    threads.some(
      (thread) =>
        !thread ||
        typeof thread.threadId !== "string" ||
        typeof thread.chatId !== "string",
    )
  ) {
    return [];
  }
  try {
    return await codexServer.resumeThreads(threads);
  } catch (error) {
    return [{ error: error.message ?? "Could not connect to Codex." }];
  }
});

ipcMain.handle("codex:discover-threads", async (event, request) => {
  if (process.env.POCKET_FAMILIAR_DISABLE_CODEX_SYNC === "1") return [];
  if (!mainWindow || event.sender !== mainWindow.webContents) return [];
  if (
    !request ||
    !Array.isArray(request.projects) ||
    request.projects.length > 100 ||
    typeof request.includeAll !== "boolean" ||
    request.projects.some(
      (project) =>
        !project ||
        typeof project.id !== "string" ||
        typeof project.name !== "string" ||
        (project.cwd !== undefined && typeof project.cwd !== "string"),
    )
  ) {
    return [];
  }
  try {
    const validProjects = request.projects.filter((project) => {
      if (!project.cwd) return false;
      try {
        return fs.statSync(project.cwd).isDirectory();
      } catch {
        return false;
      }
    });
    return await codexServer.discoverThreads({
      projects: validProjects,
      includeAll: request.includeAll,
    });
  } catch (error) {
    return [{ error: error.message ?? "Could not discover Codex chats." }];
  }
});

ipcMain.handle("codex:resolve-approval", (event, request) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  if (
    !request ||
    (typeof request.requestId !== "number" && typeof request.requestId !== "string")
  )
    return false;
  return codexServer.resolveApproval(request.requestId, request.decision);
});

app.on("before-quit", () => codexServer.stop());

app.on("window-all-closed", () => app.quit());
