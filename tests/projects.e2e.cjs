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
    timeout: 30_000,
  });
}

test("projects expand, select chats, create groups, and persist navigation state", async () => {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "pocket-familiar-e2e-"));
  let electronApp;

  try {
    electronApp = await launchApp(profileDir);

    const page = await electronApp.firstWindow();
    page.setDefaultTimeout(7_000);
    await page.getByRole("heading", { name: "Projects" }).waitFor();

    const pocketProject = page.getByRole("button", {
      name: /Pocket Familiar Codex Companion/,
    });
    assert.equal(await pocketProject.getAttribute("aria-expanded"), "true");
    await pocketProject.click();
    assert.equal(await pocketProject.getAttribute("aria-expanded"), "false");
    await pocketProject.click();
    assert.equal(await pocketProject.getAttribute("aria-expanded"), "true");

    const dmvProject = page.getByRole("button", { name: /DMV Project/ });
    await dmvProject.click();
    assert.equal(await dmvProject.getAttribute("aria-expanded"), "true");
    await page.getByText("No chats yet").waitFor();

    const emailChat = page.getByRole("button", { name: /Email fix/ });
    await emailChat.click();
    assert.match(await emailChat.getAttribute("class"), /is-active/);

    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("textbox", { name: "Project name" }).fill("Portfolio");
    await page.getByRole("button", { name: "Create project" }).last().click();
    const portfolioProject = page.getByRole("button", { name: /Portfolio/ });
    await portfolioProject.waitFor();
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
    assert.equal(
      savedState.projects
        .find((project) => project.id === "pocket-familiar")
        .chats.find((chat) => chat.id === "email-fix").messages.length,
      2,
    );
    assert.equal(
      savedState.projects.find((project) => project.id === "dmv-project").expanded,
      true,
    );
    assert.equal(savedState.activeChatId, "email-fix");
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
