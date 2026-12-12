const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { _electron: electron } = require("playwright-core");

const appRoot = path.resolve(__dirname, "..");
const petCatalogUrl =
  "https://raw.githubusercontent.com/legeling/awesome-codex-pet/main/pets.json";
const petManifestUrl =
  "https://raw.githubusercontent.com/legeling/awesome-codex-pet/main/install-manifest.json";

function createPetCatalogResponses() {
  const catalog = [
    {
      slug: "acheron--test-artist",
      name: "Acheron",
      author: "Test Artist",
      author_url: "https://example.com/artist",
      license: "CC BY-NC 4.0",
      primary_category: "Game Characters",
      description: "A test pet used by the catalog integration test.",
    },
    {
      slug: "tampered--test-artist",
      name: "Tampered Pet",
      author: "Test Artist",
      license: "CC BY-NC 4.0",
      primary_category: "Game Characters",
    },
    ...Array.from({ length: 35 }, (_, index) => ({
      slug: `catalog-pet-${String(index).padStart(2, "0")}`,
      name: `Catalog Pet ${String(index).padStart(2, "0")}`,
      author: "Catalog Artist",
      license: "CC BY-NC 4.0",
      primary_category: "Test Collection",
    })),
  ];
  const spriteBytes = fs.readFileSync(
    path.join(appRoot, "assets", "pets", "codex-orb--legeling.webp"),
  );
  const pets = {};
  const petFiles = {};

  for (const pet of catalog) {
    const petJsonBytes = Buffer.from(
      JSON.stringify({ id: pet.slug, spritesheetPath: "spritesheet.webp" }),
    );
    const tampered = pet.slug === "tampered--test-artist";
    pets[pet.slug] = {
      petJsonSha256: tampered
        ? "0".repeat(64)
        : crypto.createHash("sha256").update(petJsonBytes).digest("hex"),
      spritesheetSha256: crypto.createHash("sha256").update(spriteBytes).digest("hex"),
      petJsonBytes: petJsonBytes.length,
      spritesheetBytes: spriteBytes.length,
      spriteVersionNumber: 2,
    };
    petFiles[`https://raw.githubusercontent.com/legeling/awesome-codex-pet/main/pets/${pet.slug}/pet.json`] =
      petJsonBytes.toString("base64");
    petFiles[`https://raw.githubusercontent.com/legeling/awesome-codex-pet/main/pets/${pet.slug}/spritesheet.webp`] =
      spriteBytes.toString("base64");
  }

  return {
    [petCatalogUrl]: Buffer.from(JSON.stringify(catalog)).toString("base64"),
    [petManifestUrl]: Buffer.from(JSON.stringify({ pets })).toString("base64"),
    ...petFiles,
  };
}

async function mockPetCatalogFetch(electronApp) {
  const responses = createPetCatalogResponses();
  await electronApp.evaluate((_electron, fixture) => {
    global.fetch = async (url) => {
      const body = fixture[String(url)];
      if (!body) return new Response("Missing test fixture", { status: 404 });
      return new Response(Buffer.from(body, "base64"), { status: 200 });
    };
  }, responses);
}

function launchApp(profileDir, { e2e = false } = {}) {
  return electron.launch({
    args: [`--user-data-dir=${profileDir}`, appRoot],
    cwd: appRoot,
    env: {
      ...process.env,
      POCKET_FAMILIAR_DISABLE_CODEX_SYNC: "1",
      ...(e2e ? { POCKET_FAMILIAR_E2E: "1" } : {}),
    },
    timeout: 30_000,
  });
}

async function startSeededApp() {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "pocket-familiar-e2e-flows-"));
  const electronApp = await launchApp(profileDir, { e2e: true });
  const page = await electronApp.firstWindow();
  page.setDefaultTimeout(7_000);
  const state = {
    projects: [
      {
        id: "project-alpha",
        name: "Alpha Project",
        cwd: appRoot,
        expanded: true,
        visible: true,
        chats: [
          {
            id: "chat-alpha",
            title: "Alpha conversation",
            threadId: "thread-alpha",
            cwd: appRoot,
            status: "ready",
            messages: [],
          },
        ],
      },
      {
        id: "project-beta",
        name: "Beta Project",
        cwd: appRoot,
        expanded: true,
        visible: true,
        chats: [
          {
            id: "chat-beta",
            title: "Beta conversation",
            threadId: "thread-beta",
            cwd: appRoot,
            status: "needs-input",
            messages: [],
          },
        ],
      },
    ],
    activeChatId: "chat-alpha",
    activeCharacterId: "ei",
  };

  await page.evaluate((savedState) => {
    localStorage.setItem("pocket-familiar-state-v1", JSON.stringify(savedState));
  }, state);
  await page.reload();
  await page.locator(".collapsed-pet").waitFor();
  await page.locator(".collapsed-pet").click();
  await page.getByRole("heading", { name: "Projects" }).waitFor();

  return { electronApp, page, profileDir };
}

async function stopSeededApp({ electronApp, profileDir }) {
  await electronApp.close();
  if (
    path.dirname(profileDir) === os.tmpdir() &&
    path.basename(profileDir).startsWith("pocket-familiar-e2e-flows-")
  ) {
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
}

async function emitCodexEvent(electronApp, message) {
  await electronApp.evaluate(({ BrowserWindow }, payload) => {
    BrowserWindow.getAllWindows()[0].webContents.send("codex:event", payload);
  }, message);
}

async function sentMessages(page) {
  return page.evaluate(() => window.companion.getE2ESentMessages());
}

test("projects and chats can be created and persist without stock chats", async () => {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "pocket-familiar-e2e-"));
  let electronApp;

  try {
    electronApp = await launchApp(profileDir);

    const page = await electronApp.firstWindow();
    page.setDefaultTimeout(7_000);
    await page.locator(".collapsed-pet").waitFor();
    await page.locator(".collapsed-pet").click();
    await page.getByRole("heading", { name: "Projects" }).waitFor();

    await page.getByRole("button", { name: /Pocket Familiar/ }).waitFor();

    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("textbox", { name: "Project name" }).fill("Portfolio");
    await page.getByRole("button", { name: "Create project" }).last().click();
    const portfolioProject = page.getByRole("button", { name: /Portfolio/ });
    await portfolioProject.waitFor();
    assert.equal(await portfolioProject.getAttribute("aria-expanded"), "true");

    await page
      .locator(".project-group")
      .last()
      .locator(".project-new-chat-button")
      .click();
    const newChat = page.locator(".project-chat");
    await newChat.waitFor();
    assert.equal(await newChat.first().locator(".chat-status-dot, .chat-type-icon").count(), 0);
    assert.match(await newChat.first().innerText(), /Ready/);
    assert.match(await newChat.getAttribute("class"), /is-active/);

    const chatId = await page.evaluate(
      () => JSON.parse(localStorage.getItem("pocket-familiar-state-v1")).activeChatId,
    );
    const sendCodexEvent = (message) =>
      electronApp.evaluate(({ BrowserWindow }, payload) => {
        BrowserWindow.getAllWindows()[0].webContents.send("codex:event", payload);
      }, message);

    await sendCodexEvent({
      method: "turn/started",
      params: { threadId: "test-thread", turn: { threadId: "test-thread" } },
      companionChatId: chatId,
    });
    await page.locator(".chat-state--running").waitFor();
    await page.getByRole("status", { name: "Running" }).waitFor();

    await sendCodexEvent({
      method: "item/agentMessage/delta",
      params: { threadId: "test-thread", itemId: "answer-1", delta: "Hello from Codex" },
      companionChatId: chatId,
    });
    await page.getByText("Hello from Codex").waitFor();

    await sendCodexEvent({
      method: "companion/approval",
      params: {
        requestId: 77,
        threadId: "test-thread",
        approvalMethod: "item/commandExecution/requestApproval",
        command: ["npm", "test"],
      },
      companionChatId: chatId,
    });
    await page.getByRole("dialog", { name: "Codex approval request" }).waitFor();
    await page.locator(".chat-state--needs-input").waitFor();
    await page.getByRole("button", { name: "Decline" }).click();

    await sendCodexEvent({
      method: "turn/completed",
      params: {
        threadId: "test-thread",
        turn: { threadId: "test-thread", status: "completed" },
      },
      companionChatId: chatId,
    });
    await page.locator(".chat-state--ready").waitFor();

    await page.getByRole("button", { name: "Choose visible projects" }).click();
    const portfolioVisibility = page.getByRole("checkbox", { name: /Portfolio/ });
    await portfolioVisibility.uncheck();
    await portfolioVisibility.check();
    await page.getByRole("button", { name: /Portfolio/ }).waitFor();
    await page.getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: "Character settings" }).click();
    await page.getByRole("button", { name: "Navia" }).click();
    assert.equal(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("pocket-familiar-state-v1")).activeCharacterId,
      ),
      "navia",
    );
    await page.getByRole("button", { name: "Character settings" }).click();
    await page.getByRole("button", { name: "Create a familiar" }).click();
    await page.locator(".character-idea-preview .familiar-sprite--codex").waitFor();
    await page.getByRole("textbox", { name: "Pet idea or name" }).fill("Juniper");
    await page.getByRole("button", { name: "Add familiar" }).click();
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem("pocket-familiar-state-v1")).characters.some(
        (character) => character.name === "Juniper",
      ),
    );
    await page.getByRole("button", { name: "Juniper" }).waitFor();
    assert.match(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("pocket-familiar-state-v1")).activeCharacterId,
      ),
      /^custom-\d+$/,
    );
    await page.getByRole("button", { name: "Done" }).click();

    await portfolioProject.click();
    assert.equal(await portfolioProject.getAttribute("aria-expanded"), "false");
    await portfolioProject.click();
    assert.equal(await portfolioProject.getAttribute("aria-expanded"), "true");

    await page.getByRole("button", { name: "Collapse to familiar" }).click();
    await page.locator(".collapsed-pet").waitFor();
    await page.locator(".collapsed-pet").click();
    await page.getByRole("heading", { name: "Projects" }).waitFor();

    await electronApp.close();
    electronApp = await launchApp(profileDir);
    const restartedPage = await electronApp.firstWindow();
    restartedPage.setDefaultTimeout(7_000);
    await restartedPage.locator(".collapsed-pet").waitFor();
    await restartedPage.locator(".collapsed-pet").click();
    await restartedPage.getByRole("heading", { name: "Projects" }).waitFor();

    const savedState = await restartedPage.evaluate(() =>
      JSON.parse(localStorage.getItem("pocket-familiar-state-v1")),
    );
    assert.ok(savedState.projects.some((project) => project.name === "Portfolio"));
    const savedProject = savedState.projects.find(
      (project) => project.name === "Portfolio",
    );
    assert.equal(savedProject.chats.length, 1);
    assert.equal(savedState.activeChatId, savedProject.chats[0].id);
    assert.match(savedState.activeCharacterId, /^custom-\d+$/);
    assert.equal(savedState.characters.at(-1).name, "Juniper");
    assert.equal("chats" in savedState, false);
  } finally {
    if (electronApp) await electronApp.close();
    if (
      path.dirname(profileDir) === os.tmpdir() &&
      path.basename(profileDir).startsWith("pocket-familiar-e2e-")
    ) {
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  }
});

test("composer sends images and Enter while Shift+Enter inserts a newline", async () => {
  const app = await startSeededApp();
  const { electronApp, page } = app;

  try {
    await page.getByRole("button", { name: /Alpha conversation/ }).click();
    const geometry = await page.evaluate(() => {
      const button = document.querySelector(".composer-add-button").getBoundingClientRect();
      const icon = document.querySelector(".composer-add-button svg").getBoundingClientRect();
      const pet = document.querySelector(".sidebar-pet-wrap").getBoundingClientRect();
      const sidebar = document.querySelector(".chat-sidebar").getBoundingClientRect();
      const settings = document.querySelector(".settings-link").getBoundingClientRect();
      const status = document.querySelector(".sidebar-pet-wrap .pet-status-indicator").getBoundingClientRect();
      return {
        buttonCenterX: button.left + button.width / 2,
        buttonCenterY: button.top + button.height / 2,
        iconCenterX: icon.left + icon.width / 2,
        iconCenterY: icon.top + icon.height / 2,
        petCenterOffset: Math.abs(pet.left + pet.width / 2 - (sidebar.left + sidebar.width / 2)),
        statusAtPetTopRight: Math.abs(status.right - (pet.right - 4)) < 1 && status.top >= pet.top,
        statusOverlapsSettings: status.left < settings.right && status.right > settings.left && status.top < settings.bottom && status.bottom > settings.top,
      };
    });
    assert.ok(Math.abs(geometry.buttonCenterX - geometry.iconCenterX) <= 1);
    assert.ok(Math.abs(geometry.buttonCenterY - geometry.iconCenterY) <= 1);
    assert.ok(geometry.petCenterOffset <= 1, "expanded pet art should be centered in the sidebar");
    assert.equal(geometry.statusAtPetTopRight, true);
    assert.equal(geometry.statusOverlapsSettings, false, "status badge should clear the settings control");
    assert.equal(await page.locator(".window-shell").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(16, 16, 16)");
    const headerProject = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem("pocket-familiar-state-v1"));
      const project = saved.projects.find((item) =>
        item.chats.some((chat) => chat.id === saved.activeChatId),
      );
      return project?.name ?? "Pocket Familiar";
    });
    assert.equal(await page.locator(".toolbar-project").innerText(), headerProject);
    assert.equal(await page.locator(".ornament-bar .torii-mark, .ornament-bar .blossom, .answer-crest").count(), 0);

    const prompt = page.getByRole("textbox", { name: "Message Codex" });
    await prompt.fill("first line");
    await prompt.press("Shift+Enter");
    await prompt.type("second line");
    assert.equal(await prompt.inputValue(), "first line\nsecond line");
    await prompt.press("Enter");

    await page.waitForFunction(
      async () => (await window.companion.getE2ESentMessages()).length === 1,
    );
    let requests = await sentMessages(page);
    assert.equal(requests[0].text, "first line\nsecond line");
    assert.equal(
      await page.locator(".message--user .user-bubble").innerText(),
      "first line\nsecond line",
    );
    const userMessageLayout = await page.locator(".message--user").evaluate((message) => ({
      justifyContent: getComputedStyle(message).justifyContent,
      alignItems: getComputedStyle(message.querySelector(".user-message-content")).alignItems,
      hasAvatar: Boolean(message.querySelector(".user-avatar")),
    }));
    assert.equal(userMessageLayout.justifyContent, "flex-end");
    assert.equal(userMessageLayout.alignItems, "flex-end");
    assert.equal(userMessageLayout.hasAvatar, false);

    await page.locator(".composer-add-button").click();
    await page.getByRole("menuitem", { name: "Open project folder" }).click();
    assert.deepEqual(
      await page.evaluate(() => window.companion.getE2EOpenedProjectFolders()),
      [appRoot],
    );

    await page.locator(".composer-add-button").click();
    await page.getByRole("menuitem", { name: "Attach images" }).click();
    const imageInput = page.locator("#image-input");
    await imageInput.setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p0sAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    const preview = page.locator(".composer-attachment img");
    await preview.waitFor();
    await preview.evaluate((image) => image.decode());
    assert.deepEqual(
      await preview.evaluate((image) => [image.naturalWidth, image.naturalHeight]),
      [1, 1],
    );

    await prompt.fill("Describe this image");
    await prompt.press("Enter");
    await page.waitForFunction(
      async () => (await window.companion.getE2ESentMessages()).length === 2,
    );
    requests = await sentMessages(page);
    assert.equal(requests[1].text, "Describe this image");
    assert.equal(requests[1].images.length, 1);
    assert.equal(requests[1].images[0].name, "sample.png");
    assert.match(requests[1].images[0].dataUrl, /^data:image\/png;base64,/);
    await page.locator(".message--user .user-image-attachment").waitFor();

    await page.getByRole("button", { name: "Collapse to familiar" }).click();
    const minimizedStatus = page.locator(".collapsed-pet .pet-status-indicator");
    const unreadBadge = page.locator(".collapsed-pet .unread-badge");
    await minimizedStatus.waitFor();
    await unreadBadge.waitFor();
    const badgesOverlap = await page.evaluate(() => {
      const status = document.querySelector(".collapsed-pet .pet-status-indicator").getBoundingClientRect();
      const unread = document.querySelector(".collapsed-pet .unread-badge").getBoundingClientRect();
      return status.left < unread.right && status.right > unread.left && status.top < unread.bottom && status.bottom > unread.top;
    });
    assert.equal(badgesOverlap, false, "status and unread badges must not overlap the familiar");
  } finally {
    await stopSeededApp(app);
  }
});

test("the familiar can be collapsed during a response and continues receiving updates", async () => {
  const app = await startSeededApp();
  const { electronApp, page } = app;

  try {
    const prompt = page.getByRole("textbox", { name: "Message Codex" });
    await prompt.fill("Keep working while minimized");
    await prompt.press("Enter");
    await page.waitForFunction(
      async () => (await window.companion.getE2ESentMessages()).length === 1,
    );

    await emitCodexEvent(electronApp, {
      method: "turn/started",
      params: { threadId: "thread-alpha", turn: { threadId: "thread-alpha" } },
    });
    await page.locator(".chat-state--running").waitFor();
    await page.getByRole("button", { name: "Collapse to familiar" }).click();
    await page.locator(".collapsed-pet.familiar-status--running").waitFor();

    await emitCodexEvent(electronApp, {
      method: "item/agentMessage/delta",
      params: {
        threadId: "thread-alpha",
        itemId: "answer-after-collapse",
        delta: "Response finished after collapse",
      },
    });
    await emitCodexEvent(electronApp, {
      method: "turn/completed",
      params: {
        threadId: "thread-alpha",
        turn: { threadId: "thread-alpha", status: "completed" },
      },
    });
    await page.locator(".collapsed-pet.familiar-status--needs-input").waitFor();

    await page.locator(".collapsed-pet").click();
    await page.getByRole("heading", { name: "Projects" }).waitFor();
    await page.getByText("Response finished after collapse").waitFor();
    assert.equal(
      await page.locator(".sidebar-pet-wrap .pet-status-indicator").getAttribute("aria-label"),
      "Needs input",
    );
  } finally {
    await stopSeededApp(app);
  }
});

test("pet status aggregates Codex changes across different projects", async () => {
  const app = await startSeededApp();
  const { electronApp, page } = app;

  try {
    const status = page.locator(".sidebar-pet-wrap .pet-status-indicator");
    assert.equal(await status.getAttribute("aria-label"), "Needs input");

    await emitCodexEvent(electronApp, {
      method: "turn/started",
      params: { threadId: "thread-alpha", turn: { threadId: "thread-alpha" } },
    });
    await page.locator(".pet-status-indicator--running").waitFor();

    await emitCodexEvent(electronApp, {
      method: "turn/completed",
      params: {
        threadId: "thread-alpha",
        turn: { threadId: "thread-alpha", status: "completed" },
      },
    });
    await page.locator(".pet-status-indicator--needs-input").waitFor();

    await emitCodexEvent(electronApp, {
      method: "thread/status/changed",
      params: { threadId: "thread-beta", status: { type: "idle" } },
    });
    await page.locator(".pet-status-indicator--ready").waitFor();
    assert.equal(await status.getAttribute("aria-label"), "Ready");
    assert.equal(await status.innerText(), "✓");
  } finally {
    await stopSeededApp(app);
  }
});

test("fresh installs and new familiar ideas start with the Codex pet", async () => {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "pocket-familiar-e2e-codex-default-"));
  let electronApp;

  try {
    electronApp = await launchApp(profileDir, { e2e: true });
    const page = await electronApp.firstWindow();
    page.setDefaultTimeout(7_000);
    await page.locator(".collapsed-pet").waitFor();
    await page.locator(".collapsed-pet").click();
    await page.getByRole("heading", { name: "Projects" }).waitFor();

    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("pocket-familiar-state-v1")),
    );
    assert.equal(saved.activeCharacterId, "codex");

    await page.getByRole("button", { name: "Character settings" }).click();
    const codexCard = page.locator('.character-card[data-character="codex"]');
    await codexCard.waitFor();
    assert.match(await codexCard.getAttribute("class"), /is-selected/);
    await codexCard.locator(".familiar-sprite--codex").waitFor();

    await page.getByRole("button", { name: "Create a familiar" }).click();
    await page.getByRole("dialog", { name: "Start with a pet idea" }).waitFor();
    await page.locator(".character-idea-preview .familiar-sprite--codex").waitFor();
    await page.getByRole("textbox", { name: "Pet idea or name" }).fill("Mochi");
    await page.getByRole("button", { name: "Add familiar" }).click();
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem("pocket-familiar-state-v1")).characters.some(
        (character) => character.name === "Mochi",
      ),
    );
    const mochiCard = page.locator('.character-card[data-character^="custom-"]');
    await mochiCard.waitFor();
    assert.match(await mochiCard.getAttribute("class"), /is-selected/);
    await mochiCard.locator(".familiar-sprite--codex").waitFor();
  } finally {
    if (electronApp) await electronApp.close();
    if (
      path.dirname(profileDir) === os.tmpdir() &&
      path.basename(profileDir).startsWith("pocket-familiar-e2e-codex-default-")
    ) {
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  }
});

test("pet catalog searches, paginates, verifies, installs, and credits artwork", async () => {
  const app = await startSeededApp();
  const { electronApp, page, profileDir } = app;

  try {
    await mockPetCatalogFetch(electronApp);
    await page.route("https://codexpet.top/**", (route) => route.abort());
    await page.getByRole("button", { name: "Character settings" }).click();
    await page.getByRole("button", { name: "Browse pet catalog" }).click();
    await page.getByRole("dialog", { name: "Browse pet designs" }).waitFor();

    assert.equal(await page.locator(".pet-catalog-card").count(), 36);
    await page.getByRole("button", { name: "Show more pets (1 left)" }).click();
    assert.equal(await page.locator(".pet-catalog-card").count(), 37);

    const search = page.getByRole("searchbox", { name: "Search pets" });
    await search.fill("Acheron");
    const acheronCard = page.locator(".pet-catalog-card").filter({ hasText: "Acheron" });
    await acheronCard.waitFor();
    assert.equal(await page.locator(".pet-catalog-card").count(), 1);
    assert.match(await acheronCard.innerText(), /Test Artist/);
    assert.match(await acheronCard.innerText(), /CC BY-NC 4\.0/);
    await acheronCard.getByRole("button", { name: "Install" }).click();

    const installedCard = page.locator('.character-card[data-character="imported-acheron--test-artist"]');
    await installedCard.waitFor();
    assert.match(await installedCard.getAttribute("class"), /is-selected/);
    const importedSprite = installedCard.locator(".familiar-sprite-imported");
    await importedSprite.waitFor();
    assert.match(await importedSprite.getAttribute("style"), /file:/);

    const userDataDirectory = await electronApp.evaluate(({ app: electronAppModule }) =>
      electronAppModule.getPath("userData"),
    );
    const installedDirectory = path.join(userDataDirectory, "pets", "acheron--test-artist");
    assert.equal(fs.existsSync(path.join(installedDirectory, "pet.json")), true);
    assert.equal(fs.existsSync(path.join(installedDirectory, "spritesheet.webp")), true);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(installedDirectory, "pet.json"), "utf8")).id,
      "acheron--test-artist",
    );
    assert.equal(fs.statSync(path.join(installedDirectory, "spritesheet.webp")).size > 0, true);

    await page.getByRole("button", { name: "Credits" }).click();
    const credits = page.getByRole("dialog", { name: "Installed pets and credits" });
    await credits.waitFor();
    assert.equal(await credits.locator(".artwork-credit-card").count(), 4);
    await credits.getByRole("heading", { name: "Codex orb" }).waitFor();
    await credits.getByRole("heading", { name: "Raiden Shogun" }).waitFor();
    await credits.getByRole("heading", { name: "Navia" }).waitFor();
    const acheronCredit = credits.locator(".artwork-credit-card").filter({ hasText: "Acheron" });
    await acheronCredit.waitFor();
    assert.match(await acheronCredit.innerText(), /Test Artist/);
    assert.match(await acheronCredit.innerText(), /CC BY-NC 4\.0/);
    assert.equal(
      await acheronCredit.locator("a").first().getAttribute("href"),
      "https://codexpet.top/pets/acheron--test-artist",
    );
    await acheronCredit.getByRole("link", { name: "Source and license" }).click();
    assert.deepEqual(
      await page.evaluate(() => window.companion.getE2EOpenedExternalUrls()),
      ["https://codexpet.top/pets/acheron--test-artist"],
    );
    assert.equal(
      await page.evaluate(() => window.companion.openExternal("https://example.com")),
      false,
    );
    await credits.getByRole("button", { name: "Done" }).click();

    await page.getByRole("button", { name: "Browse pet catalog" }).click();
    await page.getByRole("searchbox", { name: "Search pets" }).fill("Tampered");
    const tamperedCard = page.locator(".pet-catalog-card").filter({ hasText: "Tampered Pet" });
    await tamperedCard.getByRole("button", { name: "Install" }).click();
    await page.getByRole("status").filter({ hasText: /integrity manifest/ }).waitFor();
    assert.equal(
      await page.locator('.character-card[data-character="imported-tampered--test-artist"]').count(),
      0,
    );
    assert.equal(
      fs.existsSync(path.join(userDataDirectory, "pets", "tampered--test-artist")),
      false,
    );
  } finally {
    await stopSeededApp(app);
  }
});
