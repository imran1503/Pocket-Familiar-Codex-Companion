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
    await portfolioProject.click();
    assert.equal(await portfolioProject.getAttribute("aria-expanded"), "false");
    await portfolioProject.click();
    assert.equal(await portfolioProject.getAttribute("aria-expanded"), "true");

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
