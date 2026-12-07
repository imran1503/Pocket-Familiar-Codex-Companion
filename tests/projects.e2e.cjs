const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { _electron: electron } = require("playwright-core");

const appRoot = path.resolve(__dirname, "..");
const electronExecutable = require("electron");

function launchApp(profileDir) {
  return electron.launch({
    executablePath: electronExecutable,
    args: [appRoot, `--user-data-dir=${profileDir}`],
    cwd: appRoot,
    env: { ...process.env, POCKET_FAMILIAR_DISABLE_CODEX_SYNC: "1" },
    timeout: 30_000,
  });
}

test("projects and chats can be created and persist without stock chats", async () => {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "pocket-familiar-e2e-"));
  let electronApp;

  try {
    electronApp = await launchApp(profileDir);

    const page = await electronApp.firstWindow();
    page.setDefaultTimeout(7_000);
    await page.getByRole("heading", { name: "Projects" }).waitFor();

    await page.getByText("No projects or Codex chats found yet.").waitFor();

    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("textbox", { name: "Project name" }).fill("Portfolio");
    await page.getByRole("button", { name: "Create project" }).last().click();
    const portfolioProject = page.getByRole("button", { name: /Portfolio/ });
    await portfolioProject.waitFor();
    assert.equal(await portfolioProject.getAttribute("aria-expanded"), "true");

    await page.getByRole("button", { name: "New chat" }).click();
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
      params: { threadId: "test-thread", turn: { threadId: "test-thread", status: "completed" } },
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
      await page.evaluate(() =>
        JSON.parse(localStorage.getItem("pocket-familiar-state-v1")).activeCharacterId,
      ),
      "navia",
    );
    await page.getByRole("button", { name: "Character settings" }).click();
    await page.evaluate(() => (window.prompt = () => "Juniper"));
    await page.getByRole("button", { name: "Create a familiar" }).click();
    await page.getByRole("button", { name: "Juniper" }).waitFor();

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
    await restartedPage.getByRole("heading", { name: "Projects" }).waitFor();

    const savedState = await restartedPage.evaluate(() =>
      JSON.parse(localStorage.getItem("pocket-familiar-state-v1")),
    );
    assert.ok(savedState.projects.some((project) => project.name === "Portfolio"));
    const savedProject = savedState.projects.find((project) => project.name === "Portfolio");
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
