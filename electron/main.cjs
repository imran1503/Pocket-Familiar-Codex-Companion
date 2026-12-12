const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require("electron");
const { CodexAppServer } = require("./codex.cjs");

const APP_ROOT = path.resolve(__dirname, "..");
const WINDOW_POSITION_FILE = "collapsed-window-position.json";
const IMAGE_INPUT_TYPES = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_COUNT = 4;
const MAX_PET_SPRITESHEET_BYTES = 20 * 1024 * 1024;
const PET_CATALOG_URL = "https://raw.githubusercontent.com/legeling/awesome-codex-pet/main/pets.json";
const PET_INSTALL_MANIFEST_URL = "https://raw.githubusercontent.com/legeling/awesome-codex-pet/main/install-manifest.json";
const PET_REPOSITORY_RAW_URL = "https://raw.githubusercontent.com/legeling/awesome-codex-pet/main/pets";
const WINDOW_SIZES = {
  expanded: { width: 900, height: 600 },
  collapsed: { width: 104, height: 92 },
};

let mainWindow;
let collapsedWindowDrag = null;
let collapsedWindowPosition = null;
const codexServer = new CodexAppServer();
const e2eSentMessages = [];
const e2eOpenedProjectFolders = [];
const e2eOpenedExternalUrls = [];
const e2eMode = !app.isPackaged && process.env.POCKET_FAMILIAR_E2E === "1";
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

function positionAt(size, x, y) {
  const display = screen.getDisplayMatching({ x, y, ...size });
  const { x: workX, y: workY, width, height } = display.workArea;
  return {
    x: Math.round(Math.max(workX, Math.min(workX + width - size.width, x))),
    y: Math.round(Math.max(workY, Math.min(workY + height - size.height, y))),
    ...size,
  };
}

function loadCollapsedWindowPosition() {
  try {
    const positionPath = path.join(app.getPath("userData"), WINDOW_POSITION_FILE);
    const saved = JSON.parse(fs.readFileSync(positionPath, "utf8"));
    if (!Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return null;
    return { x: saved.x, y: saved.y };
  } catch {
    return null;
  }
}

function saveCollapsedWindowPosition(position) {
  try {
    const positionPath = path.join(app.getPath("userData"), WINDOW_POSITION_FILE);
    fs.writeFileSync(positionPath, JSON.stringify(position), "utf8");
  } catch {
    // Keep dragging and collapsing usable if the OS settings folder is unavailable.
  }
}

function saveImageInputs(images = []) {
  if (!Array.isArray(images) || images.length > MAX_IMAGE_COUNT) {
    throw new Error(`Attach up to ${MAX_IMAGE_COUNT} images per message.`);
  }
  const imageDirectory = path.join(app.getPath("userData"), "image-input");
  fs.mkdirSync(imageDirectory, { recursive: true });
  const savedPaths = [];
  let totalBytes = 0;
  try {
    for (const image of images) {
      if (
        !image ||
        !IMAGE_INPUT_TYPES.has(image.mimeType) ||
        typeof image.dataUrl !== "string" ||
        image.dataUrl.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64
      ) {
        throw new Error("Use PNG, JPEG, WebP, or GIF images up to 8 MB each.");
      }
      const match = image.dataUrl.match(
        /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/i,
      );
      if (!match || match[1].toLowerCase() !== image.mimeType) {
        throw new Error("An attached image could not be read.");
      }
      const bytes = Buffer.from(match[2], "base64");
      totalBytes += bytes.length;
      if (bytes.length > MAX_IMAGE_BYTES || totalBytes > MAX_TOTAL_IMAGE_BYTES) {
        throw new Error("Keep each image under 8 MB and all images under 20 MB.");
      }
      const imagePath = path.join(
        imageDirectory,
        `${crypto.randomUUID()}.${IMAGE_INPUT_TYPES.get(image.mimeType)}`,
      );
      fs.writeFileSync(imagePath, bytes, { flag: "wx" });
      savedPaths.push(imagePath);
    }
    return savedPaths;
  } catch (error) {
    for (const imagePath of savedPaths) fs.rmSync(imagePath, { force: true });
    throw error;
  }
}

function removeImageInputs(imagePaths = []) {
  for (const imagePath of imagePaths) {
    try {
      fs.rmSync(imagePath, { force: true });
    } catch {
      // Temporary image cleanup is best effort.
    }
  }
}

function createMainWindow() {
  const savedPosition = loadCollapsedWindowPosition();
  const initialBounds = savedPosition
    ? positionAt(WINDOW_SIZES.collapsed, savedPosition.x, savedPosition.y)
    : positionForState(WINDOW_SIZES.collapsed);
  collapsedWindowPosition = { x: initialBounds.x, y: initialBounds.y };
  mainWindow = new BrowserWindow({
    ...initialBounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    resizable: true,
    maximizable: true,
    minWidth: 72,
    minHeight: 72,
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
  collapsedWindowDrag = null;
  const size = expanded ? WINDOW_SIZES.expanded : WINDOW_SIZES.collapsed;
  const currentBounds = mainWindow.getBounds();
  if (expanded && currentBounds.width < WINDOW_SIZES.expanded.width) {
    collapsedWindowPosition = { x: currentBounds.x, y: currentBounds.y };
  }
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  mainWindow.setMinimumSize(expanded ? 900 : 72, expanded ? 600 : 72);
  const nextBounds =
    !expanded && collapsedWindowPosition
      ? positionAt(size, collapsedWindowPosition.x, collapsedWindowPosition.y)
      : positionForState(size, currentBounds);
  mainWindow.setBounds(nextBounds);
  if (!expanded) {
    collapsedWindowPosition = { x: nextBounds.x, y: nextBounds.y };
    saveCollapsedWindowPosition(collapsedWindowPosition);
  }
  mainWindow.show();
  mainWindow.setAlwaysOnTop(true, "floating");
  return true;
}

ipcMain.handle("companion:set-expanded", (event, expanded) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  if (typeof expanded !== "boolean") return false;

  return setWindowExpanded(expanded);
});

ipcMain.handle("companion:begin-window-drag", (event, pointer) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  if (
    mainWindow.getBounds().width >= WINDOW_SIZES.expanded.width ||
    !pointer ||
    !Number.isFinite(pointer.x) ||
    !Number.isFinite(pointer.y)
  ) {
    return false;
  }
  const bounds = mainWindow.getBounds();
  collapsedWindowDrag = {
    pointerX: pointer.x,
    pointerY: pointer.y,
    windowX: bounds.x,
    windowY: bounds.y,
  };
  return true;
});

ipcMain.handle("companion:update-window-drag", (event, pointer) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !collapsedWindowDrag) {
    return false;
  }
  if (!pointer || !Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) {
    return false;
  }
  const bounds = mainWindow.getBounds();
  const workArea = screen.getDisplayNearestPoint({ x: pointer.x, y: pointer.y }).workArea;
  const x = Math.max(
    workArea.x,
    Math.min(
      workArea.x + workArea.width - bounds.width,
      collapsedWindowDrag.windowX + pointer.x - collapsedWindowDrag.pointerX,
    ),
  );
  const y = Math.max(
    workArea.y,
    Math.min(
      workArea.y + workArea.height - bounds.height,
      collapsedWindowDrag.windowY + pointer.y - collapsedWindowDrag.pointerY,
    ),
  );
  mainWindow.setPosition(Math.round(x), Math.round(y));
  collapsedWindowPosition = { x: Math.round(x), y: Math.round(y) };
  return true;
});

ipcMain.handle("companion:end-window-drag", (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  collapsedWindowDrag = null;
  if (mainWindow.getBounds().width < WINDOW_SIZES.expanded.width) {
    const { x, y } = mainWindow.getBounds();
    collapsedWindowPosition = { x, y };
    saveCollapsedWindowPosition(collapsedWindowPosition);
  }
  return true;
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

async function fetchPetData(url, maxBytes) {
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`Pet library request failed (${response.status}).`);
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) throw new Error("A pet file is larger than allowed.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("A pet file is larger than allowed.");
  return bytes;
}

async function loadPetCatalog() {
  const [catalogBytes, installManifestBytes] = await Promise.all([
    fetchPetData(PET_CATALOG_URL, 5 * 1024 * 1024),
    fetchPetData(PET_INSTALL_MANIFEST_URL, 5 * 1024 * 1024),
  ]);
  const catalog = JSON.parse(catalogBytes.toString("utf8"));
  const installManifest = JSON.parse(installManifestBytes.toString("utf8"));
  if (!Array.isArray(catalog) || !installManifest?.pets) throw new Error("The pet library returned an invalid catalog.");

  return catalog
    .filter((pet) =>
      pet &&
      typeof pet.slug === "string" &&
      /^[a-z0-9][a-z0-9-]{1,79}$/i.test(pet.slug) &&
      installManifest.pets[pet.slug],
    )
    .map((pet) => ({
      id: pet.slug,
      name: typeof pet.name === "string" ? pet.name.slice(0, 60) : pet.slug,
      author: typeof pet.author === "string" ? pet.author.slice(0, 80) : "Unknown author",
      authorUrl: typeof pet.author_url === "string" && pet.author_url.startsWith("https://") ? pet.author_url : "",
      license: typeof pet.license === "string" ? pet.license.slice(0, 240) : "License details unavailable",
      category: typeof pet.primary_category === "string" ? pet.primary_category.slice(0, 60) : "Other",
      description: typeof pet.description === "string" ? pet.description.slice(0, 300) : "",
      spriteVersion: installManifest.pets[pet.slug].spriteVersionNumber === 2 ? 2 : 1,
      previewUrl: `https://codexpet.top/assets/previews/${encodeURIComponent(pet.slug)}/webp/idle.webp`,
      source: `https://codexpet.top/pets/${encodeURIComponent(pet.slug)}`,
      install: installManifest.pets[pet.slug],
    }))
    .sort((first, second) => first.name.localeCompare(second.name));
}

async function listPetCatalog() {
  const catalog = await loadPetCatalog();
  return catalog.map(({ install, ...pet }) => pet);
}

async function installPetFromCatalog(petId) {
  if (typeof petId !== "string" || !/^[a-z0-9][a-z0-9-]{1,79}$/i.test(petId)) {
    throw new Error("Choose a pet from the catalog.");
  }
  const catalog = await loadPetCatalog();
  const pet = catalog.find((item) => item.id === petId);
  if (!pet) throw new Error("That pet is no longer in the online catalog.");
  const encodedId = encodeURIComponent(pet.id);
  const petBaseUrl = `${PET_REPOSITORY_RAW_URL}/${encodedId}`;
  const [petJsonBytes, spriteBytes] = await Promise.all([
    fetchPetData(`${petBaseUrl}/pet.json`, 64 * 1024),
    fetchPetData(`${petBaseUrl}/spritesheet.webp`, MAX_PET_SPRITESHEET_BYTES),
  ]);
  const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
  if (
    sha256(petJsonBytes) !== pet.install.petJsonSha256 ||
    sha256(spriteBytes) !== pet.install.spritesheetSha256 ||
    petJsonBytes.length !== pet.install.petJsonBytes ||
    spriteBytes.length !== pet.install.spritesheetBytes
  ) throw new Error("The downloaded pet did not match the publisher’s integrity manifest.");
  if (spriteBytes.toString("ascii", 0, 4) !== "RIFF" || spriteBytes.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("The downloaded spritesheet is not a valid WebP image.");
  }
  const petManifest = JSON.parse(petJsonBytes.toString("utf8"));
  if (petManifest.id !== pet.id || petManifest.spritesheetPath !== "spritesheet.webp") {
    throw new Error("The downloaded pet metadata does not match its catalog entry.");
  }

  const petsDirectory = path.join(app.getPath("userData"), "pets");
  const petDirectory = path.join(petsDirectory, pet.id);
  const targetPath = path.join(petDirectory, "spritesheet.webp");
  if (!fs.existsSync(targetPath)) {
    fs.mkdirSync(petsDirectory, { recursive: true });
    const stagingDirectory = fs.mkdtempSync(path.join(petsDirectory, ".pet-install-"));
    try {
      fs.writeFileSync(path.join(stagingDirectory, "pet.json"), petJsonBytes, { flag: "wx" });
      fs.writeFileSync(path.join(stagingDirectory, "spritesheet.webp"), spriteBytes, { flag: "wx" });
      fs.renameSync(stagingDirectory, petDirectory);
    } catch (error) {
      fs.rmSync(stagingDirectory, { recursive: true, force: true });
      throw error;
    }
  }
  return {
    id: pet.id,
    name: pet.name,
    description: pet.description,
    creator: pet.author,
    authorUrl: pet.authorUrl,
    source: pet.source,
    license: pet.license,
    category: pet.category,
    asset: pathToFileURL(targetPath).href,
    spriteId: "imported",
    spriteRows: pet.spriteVersion === 2 ? 11 : 9,
  };
}

ipcMain.handle("companion:list-pet-catalog", async (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return { error: "This window cannot browse the pet catalog." };
  try {
    return { pets: await listPetCatalog() };
  } catch (error) {
    return { error: error.message ?? "Could not connect to the pet catalog." };
  }
});

ipcMain.handle("companion:install-pet", async (event, petId) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    return { error: "This window cannot install pet models." };
  }
  try {
    return await installPetFromCatalog(petId);
  } catch (error) {
    return { error: error.message ?? "Could not install that pet." };
  }
});

ipcMain.handle("companion:open-project-folder", async (event, folderPath) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    return "This window cannot open project folders.";
  }
  if (typeof folderPath !== "string" || !path.isAbsolute(folderPath)) {
    return "The project folder path is invalid.";
  }
  try {
    if (!fs.statSync(folderPath).isDirectory()) return "The project path is not a folder.";
  } catch {
    return "The project folder is no longer available.";
  }
  if (e2eMode) {
    e2eOpenedProjectFolders.push(folderPath);
    return "";
  }
  return shell.openPath(folderPath);
});

ipcMain.handle("companion:open-external", async (event, url) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || typeof url !== "string") {
    return false;
  }
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" ||
      !["codexpet.top", "github.com", "codex-pets.net", "codexpets.net"].includes(parsed.hostname)
    ) return false;
    if (e2eMode) {
      e2eOpenedExternalUrls.push(parsed.href);
      return true;
    }
    await shell.openExternal(parsed.href);
    return true;
  } catch {
    return false;
  }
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
    typeof request.chatId !== "string" ||
    (request.threadId !== undefined && typeof request.threadId !== "string")
  ) {
    return { error: "Choose a project folder and enter a message." };
  }

  if (!request.text.trim() && !(Array.isArray(request.images) && request.images.length)) {
    return { error: "Enter a message or attach an image." };
  }

  if (e2eMode) {
    e2eSentMessages.push(structuredClone(request));
    return { threadId: request.threadId ?? `e2e-${request.chatId}` };
  }

  let imagePaths = [];
  try {
    if (!fs.statSync(request.cwd).isDirectory()) {
      return { error: "The selected project folder is no longer available." };
    }
    imagePaths = saveImageInputs(request.images ?? []);
    const threadId = await codexServer.sendMessage({
      cwd: request.cwd,
      text: request.text.trim(),
      threadId: request.threadId,
      chatId: request.chatId,
      imagePaths,
    });
    return { threadId };
  } catch (error) {
    removeImageInputs(imagePaths);
    return { error: error.message ?? "Could not connect to Codex." };
  }
});

if (e2eMode) {
  ipcMain.handle("codex:e2e:get-sent-messages", (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return [];
    return structuredClone(e2eSentMessages);
  });
  ipcMain.handle("companion:e2e:get-opened-project-folders", (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return [];
    return [...e2eOpenedProjectFolders];
  });
  ipcMain.handle("companion:e2e:get-opened-external-urls", (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) return [];
    return [...e2eOpenedExternalUrls];
  });
}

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
