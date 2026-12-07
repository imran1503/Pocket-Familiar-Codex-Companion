const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { _electron: electron } = require("playwright-core");

const appRoot = path.resolve(__dirname, "..");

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
    assert.match(await page.locator(".familiar-status-label").innerText(), /Running/);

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
    await page.evaluate(() => (window.prompt = () => "Juniper"));
    await page.getByRole("button", { name: "Create a familiar" }).click();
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
  const { page } = app;

  try {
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
    assert.match(await page.locator(".familiar-status-label").innerText(), /Needs input/);
  } finally {
    await stopSeededApp(app);
  }
});

test("pet status aggregates Codex changes across different projects", async () => {
  const app = await startSeededApp();
  const { electronApp, page } = app;

  try {
    const status = page.locator(".familiar-status-label");
    assert.match(await status.innerText(), /Needs input/);

    await emitCodexEvent(electronApp, {
      method: "turn/started",
      params: { threadId: "thread-alpha", turn: { threadId: "thread-alpha" } },
    });
    await page.locator(".familiar-status-label--running").waitFor();

    await emitCodexEvent(electronApp, {
      method: "turn/completed",
      params: {
        threadId: "thread-alpha",
        turn: { threadId: "thread-alpha", status: "completed" },
      },
    });
    await page.locator(".familiar-status-label--needs-input").waitFor();

    await emitCodexEvent(electronApp, {
      method: "thread/status/changed",
      params: { threadId: "thread-beta", status: { type: "idle" } },
    });
    await page.locator(".familiar-status-label--ready").waitFor();
    assert.match(await status.innerText(), /Ready/);
  } finally {
    await stopSeededApp(app);
  }
});
