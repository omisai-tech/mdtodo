import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkMobileThemes, checkThemePreferences } from "./theme-smoke";

const platform = process.platform === "win32" ? "windows" : process.platform;
const executable = resolve(
  `dist/mdtodo-${platform}-${process.arch}${platform === "windows" ? ".exe" : ""}`,
);
const temp = await mkdtemp(join(tmpdir(), "mdtodo-browser-"));
const path = join(temp, "TODO.md");
const port = 19000 + Math.floor(Math.random() * 20000);
const origin = `http://127.0.0.1:${port}`;
await writeFile(
  path,
  "# Inbox\n\n- [ ] Parent\n  - [ ] Child\n\n# Later\n\n- [ ] Second\n",
);
await mkdir("test-results", { recursive: true });
const server = Bun.spawn([executable, "--dir", temp, "--port", String(port)], {
  cwd: temp,
  stdout: "pipe",
  stderr: "pipe",
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
async function until(check: () => Promise<boolean>, message: string) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await Bun.sleep(100);
  }
  throw new Error(message);
}
try {
  await until(async () => {
    if (server.exitCode !== null)
      throw new Error(
        `Server could not start: ${await new Response(server.stderr).text()}`,
      );
    try {
      return (await fetch(`${origin}/api/health`)).ok;
    } catch {
      return false;
    }
  }, "Server did not become ready");
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  const errors: string[] = [];
  const external: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /content security|refused to|uncaught/i.test(message.text())
    )
      errors.push(message.text());
  });
  page.on("request", (request) => {
    if (
      /^https?:/.test(request.url()) &&
      !request.url().startsWith(origin + "/")
    )
      external.push(request.url());
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(origin);
  await page
    .getByRole("checkbox", { name: "Complete Parent", exact: true })
    .waitFor();
  await page
    .getByRole("navigation", { name: "Markdown files", exact: true })
    .getByTitle("TODO.md", { exact: true })
    .click();
  await page.screenshot({ path: "test-results/list.png", fullPage: true });
  await page
    .getByRole("checkbox", { name: "Complete Parent", exact: true })
    .click();
  await until(
    async () => (await readFile(path, "utf8")).includes("[x] Parent"),
    "Completion did not reach disk",
  );
  assert(
    (await readFile(path, "utf8")).includes("[ ] Child"),
    "Parent completion changed a child",
  );
  const addSection = page.getByRole("button", {
    name: "Add section",
    exact: true,
  });
  const createSection = page.getByRole("button", {
    name: "Create section",
    exact: true,
  });
  await addSection.click();
  assert(
    await createSection.isDisabled(),
    "Blank section names must not be saved",
  );
  await page.locator("#new-section").fill("Canceled section");
  await page.locator("#new-section").press("Escape");
  assert(!(await readFile(path, "utf8")).includes("Canceled section"));
  await addSection.click();
  await page.locator("#new-section").fill("Planning");
  const beforeSection =
    (await readFile(path, "utf8")) + "\n<!-- External update -->\n";
  await writeFile(path, beforeSection);
  await page.getByText(/Your section draft is preserved/).waitFor();
  assert.equal(await page.locator("#new-section").inputValue(), "Planning");
  assert(
    await createSection.isDisabled(),
    "Stale section drafts must not be saved",
  );
  await page
    .getByLabel("Section destination")
    .selectOption({ label: "TODO.md" });
  await createSection.click();
  const planning = page.locator(".task-section").filter({
    has: page.getByRole("heading", { name: "Planning", exact: true }),
  });
  await planning.waitFor();
  assert.equal(await readFile(path, "utf8"), beforeSection + "\n# Planning\n");
  await planning
    .getByRole("button", { name: "Add a task to this section" })
    .click();
  await page.locator("#new-task").fill("Plan the next step");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await planning
    .getByRole("button", { name: "Plan the next step", exact: true })
    .waitFor();
  assert.equal(
    await readFile(path, "utf8"),
    beforeSection + "\n# Planning\n\n- [ ] Plan the next step\n",
  );
  await page
    .getByRole("button", { name: /^Add task/ })
    .first()
    .click();
  await page.locator("#new-task").fill("Browser task");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await page.getByRole("button", { name: "Browser task", exact: true }).click();
  await page.getByLabel("Edit task title").fill("Updated task");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page
    .getByRole("button", { name: "Actions for Updated task", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Add subtask", exact: true })
    .click();
  await page.locator("#new-task").fill("Nested browser task");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await page
    .getByRole("button", { name: "Collapse Updated task", exact: true })
    .click();
  assert.equal(
    await page
      .getByRole("button", { name: "Nested browser task", exact: true })
      .count(),
    0,
  );
  await page
    .getByRole("button", { name: "Expand Updated task", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Actions for Updated task", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Delete task", exact: true })
    .click();
  await until(
    async () => !(await readFile(path, "utf8")).includes("Updated task"),
    "Delete did not reach disk",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page
    .getByRole("button", { name: "Updated task", exact: true })
    .waitFor();
  await page
    .getByLabel("Search tasks", { exact: true })
    .fill("unfindable-phrase");
  await page.getByRole("heading", { name: "No matching tasks" }).waitFor();
  await page.getByRole("button", { name: "Clear search" }).click();
  await page
    .getByLabel("Filter tasks", { exact: true })
    .selectOption("completed");
  await page
    .getByRole("checkbox", { name: "Uncomplete Parent", exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Updated task", exact: true })
      .count(),
    0,
  );
  await page.getByLabel("Filter tasks", { exact: true }).selectOption("all");
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await page.screenshot({ path: "test-results/board.png", fullPage: true });
  const handle = await page
    .getByRole("button", { name: "Drag Updated task", exact: true })
    .boundingBox();
  const column = page
    .locator(".board-column")
    .filter({ has: page.getByRole("heading", { name: "Later", exact: true }) });
  await column.scrollIntoViewIfNeeded();
  const target = await column.boundingBox();
  assert(handle && target);
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(handle.x + 12, handle.y + 12, { steps: 4 });
  await page.mouse.move(
    target.x + target.width / 2,
    target.y + target.height - 25,
    { steps: 20 },
  );
  await page.mouse.up();
  await until(async () => {
    const raw = await readFile(path, "utf8");
    return raw.indexOf("Updated task") > raw.indexOf("# Later");
  }, "Board drag did not move the Markdown block");
  assert(
    (await readFile(path, "utf8")).includes("  - [ ] Nested browser task"),
  );
  await addSection.click();
  await page.locator("#new-section").fill("Board section");
  await createSection.click();
  const boardSection = page.locator(".board-column").filter({
    has: page.getByRole("heading", { name: "Board section", exact: true }),
  });
  await boardSection
    .getByRole("button", { name: "Add task to Board section", exact: true })
    .click();
  await page.locator("#new-task").fill("Board section task");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await boardSection
    .getByRole("button", { name: "Board section task", exact: true })
    .waitFor();
  assert(
    (await readFile(path, "utf8")).includes(
      "# Board section\n\n- [ ] Board section task\n",
    ),
  );
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const editor = page.getByRole("textbox", {
    name: "Markdown source",
    exact: true,
  });
  const before = await readFile(path, "utf8");
  await editor.fill(before + "\n- [ ] Unsaved local draft\n");
  await writeFile(path, before + "\n- [ ] External edit\n");
  await page
    .getByText(/The file changed externally/)
    .waitFor({ timeout: 10000 });
  assert((await editor.inputValue()).includes("Unsaved local draft"));
  assert(
    (await page.getByLabel("Latest Markdown on disk").inputValue()).includes(
      "External edit",
    ),
  );
  await page.screenshot({
    path: "test-results/raw-conflict.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Reload file", exact: true }).click();
  await until(
    async () => (await editor.inputValue()).includes("External edit"),
    "Raw reload failed",
  );
  await editor.fill(
    (await editor.inputValue()) + "\n- [ ] Saved with shortcut\n",
  );
  await editor.press(process.platform === "darwin" ? "Meta+s" : "Control+s");
  await until(
    async () => (await readFile(path, "utf8")).includes("Saved with shortcut"),
    "Raw keyboard save failed",
  );
  await checkThemePreferences(page);
  // Theme reload checks reset the current document selection.
  await page
    .getByRole("navigation", { name: "Markdown files", exact: true })
    .getByTitle("TODO.md", { exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Close sidebar", exact: true })
    .click();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
  const originalFile = await readFile(path, "utf8");
  const emptyPath = join(temp, "empty", "TODO.md");
  await mkdir(join(temp, "empty"));
  await writeFile(emptyPath, "");
  await page
    .getByTitle("empty/TODO.md", { exact: true })
    .waitFor({ state: "attached" });
  await addSection.click();
  await page
    .getByLabel("Section destination")
    .selectOption({ label: "empty/TODO.md" });
  await page.locator("#new-section").fill("First section");
  await createSection.click();
  await page
    .getByRole("heading", { name: "empty/TODO.md", exact: true })
    .waitFor();
  const emptySection = page.locator(".task-section").filter({
    has: page.getByRole("heading", { name: "First section", exact: true }),
  });
  await emptySection
    .getByRole("button", { name: "Add task to First section", exact: true })
    .click();
  await page.locator("#new-task").fill("First task");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await emptySection
    .getByRole("button", { name: "First task", exact: true })
    .waitFor();
  assert.equal(
    await readFile(emptyPath, "utf8"),
    "## First section\n\n- [ ] First task\n",
  );
  assert.equal(
    await readFile(path, "utf8"),
    originalFile,
    "Section was written to the wrong file",
  );
  await page.reload();
  await page.getByRole("button", { name: "First task", exact: true }).waitFor();
  await page.screenshot({ path: "test-results/mobile-section.png", fullPage: true });
  await checkMobileThemes(page);
  assert.deepEqual(errors, [], "Browser runtime/CSP errors");
  assert.deepEqual(external, [], "Unexpected third-party network requests");
  console.log(
    "PASS: browser CRUD, section creation in list/board, section draft conflicts, file destinations, nesting, undo, search/filter, board drag, external-edit conflict, raw save, theme palettes/preferences/system mode/storage fallback and mobile smoke.",
  );
} finally {
  await browser?.close();
  server.kill();
  await server.exited;
  await rm(temp, { recursive: true, force: true });
}
