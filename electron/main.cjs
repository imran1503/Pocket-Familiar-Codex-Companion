const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, ipcMain, screen } = require("electron");

const APP_ROOT = path.resolve(__dirname, "..");
const WINDOW_SIZES = {
  expanded: { width: 900, height: 600 },
  collapsed: { width: 104, height: 92 },
};

let mainWindow;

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

app.on("window-all-closed", () => app.quit());
