import assert from "node:assert/strict";
import type { Page } from "playwright";

async function checkTheme(page: Page, mode: "light" | "dark", style: string) {
  await page.waitForFunction(
    ({ mode, style }) =>
      document.documentElement.classList.contains("dark") ===
        (mode === "dark") && document.documentElement.dataset.theme === style,
    { mode, style },
  );
  assert.equal(
    await page
      .locator("html")
      .evaluate((element) => getComputedStyle(element).colorScheme),
    mode,
    "Native controls should follow the active color scheme",
  );
}

export async function checkThemePreferences(page: Page) {
  const style = page.getByRole("combobox", { name: "Theme style", exact: true });
  const modeButton = (mode: string) =>
    page.getByRole("button", { name: `${mode} theme`, exact: true });
  const styles = ["sage", "slate", "ocean", "violet", "sand"];
  await page.emulateMedia({ colorScheme: "light" });
  await checkTheme(page, "light", "sage");
  assert.equal(await modeButton("system").getAttribute("aria-pressed"), "true");
  assert.equal(
    await page
      .getByRole("region", { name: "Appearance" })
      .getByRole("combobox")
      .count(),
    1,
    "Light and dark modes should share one style control",
  );

  // Each style must work in both modes without selecting it again.
  const backgrounds = new Set<string>();
  const accents = new Set<string>();
  for (const value of styles) {
    await style.selectOption(value);
    for (const mode of ["light", "dark"] as const) {
      await modeButton(mode).click();
      await checkTheme(page, mode, value);
      assert.equal(await style.inputValue(), value);
      const colors = await page.evaluate(() => ({
        background: getComputedStyle(document.body).backgroundColor,
        primary: getComputedStyle(document.documentElement)
          .getPropertyValue("--primary")
          .trim(),
      }));
      backgrounds.add(colors.background);
      accents.add(colors.primary);
    }
  }
  assert.equal(
    backgrounds.size,
    10,
    "Every theme should have its own surface colors",
  );
  assert.equal(
    accents.size,
    10,
    "Every theme should have its own accent colors",
  );

  await style.selectOption("violet");
  await checkTheme(page, "dark", "violet");
  await page.reload();
  await checkTheme(page, "dark", "violet");
  assert.equal(await modeButton("dark").getAttribute("aria-pressed"), "true");
  assert.equal(await style.inputValue(), "violet");
  await page.screenshot({
    path: "test-results/theme-dark-violet.png",
    fullPage: true,
    animations: "disabled",
  });

  await modeButton("light").click();
  await checkTheme(page, "light", "violet");
  await page.reload();
  await checkTheme(page, "light", "violet");
  assert.equal(await style.inputValue(), "violet");
  await page.screenshot({
    path: "test-results/theme-light-violet.png",
    fullPage: true,
    animations: "disabled",
  });

  // Explicit modes ignore OS changes; System keeps the same saved style.
  await page.emulateMedia({ colorScheme: "dark" });
  await checkTheme(page, "light", "violet");
  await modeButton("system").click();
  await checkTheme(page, "dark", "violet");
  await page.reload();
  await checkTheme(page, "dark", "violet");
  assert.equal(await modeButton("system").getAttribute("aria-pressed"), "true");
  await page.emulateMedia({ colorScheme: "light" });
  await checkTheme(page, "light", "violet");
  await style.selectOption("sand");
  await checkTheme(page, "light", "sand");
  await page.emulateMedia({ colorScheme: "dark" });
  await checkTheme(page, "dark", "sand");
  await style.selectOption("slate");
  await checkTheme(page, "dark", "slate");
  await page.emulateMedia({ colorScheme: "light" });
  await checkTheme(page, "light", "slate");

  // Migrate the previously active style, then keep it shared across modes.
  for (const mode of ["light", "dark", "system"] as const) {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.evaluate((mode) => {
      localStorage.setItem("mdtodo.theme", mode);
      localStorage.setItem("mdtodo.theme.light", "ocean");
      localStorage.setItem("mdtodo.theme.dark", "violet");
      localStorage.removeItem("mdtodo.theme.style");
    }, mode);
    await page.reload();
    const expected = mode === "light" ? "ocean" : "violet";
    await checkTheme(page, mode === "light" ? "light" : "dark", expected);
    assert.equal(await style.inputValue(), expected);
    await modeButton(mode === "light" ? "dark" : "light").click();
    await checkTheme(page, mode === "light" ? "dark" : "light", expected);
    await page.reload();
    await checkTheme(page, mode === "light" ? "dark" : "light", expected);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Existing mode preferences survive the addition of palette preferences.
  await page.evaluate(() => {
    localStorage.setItem("mdtodo.theme", "dark");
    localStorage.removeItem("mdtodo.theme.light");
    localStorage.removeItem("mdtodo.theme.dark");
    localStorage.removeItem("mdtodo.theme.style");
  });
  await page.reload();
  await checkTheme(page, "dark", "sage");
  assert.equal(await style.inputValue(), "sage");

  // Old or corrupt values should fall back without affecting other preferences.
  await page.evaluate(() => {
    localStorage.setItem("mdtodo.theme", "invalid");
    localStorage.setItem("mdtodo.theme.light", "invalid");
    localStorage.setItem("mdtodo.theme.dark", "invalid");
    localStorage.setItem("mdtodo.theme.style", "invalid");
  });
  await page.reload();
  await checkTheme(page, "light", "sage");
  assert.equal(await modeButton("system").getAttribute("aria-pressed"), "true");
  assert.equal(await style.inputValue(), "sage");

  // Native selectors also support keyboard navigation.
  await style.focus();
  await style.press("ArrowDown");
  await style.press("Enter");
  await checkTheme(page, "light", "slate");
  await modeButton("dark").click();
  await checkTheme(page, "dark", "slate");
  await style.selectOption("violet");
  await checkTheme(page, "dark", "violet");

  const blocked = await page.context().newPage();
  const errors: string[] = [];
  blocked.on("pageerror", (error) => errors.push(error.message));
  try {
    await blocked.emulateMedia({ colorScheme: "light" });
    await blocked.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("Storage disabled", "SecurityError");
        },
      });
    });
    await blocked.goto(page.url());
    await checkTheme(blocked, "light", "sage");
    await blocked
      .getByRole("combobox", { name: "Theme style", exact: true })
      .selectOption("ocean");
    await checkTheme(blocked, "light", "ocean");
    await blocked
      .getByRole("button", { name: "dark theme", exact: true })
      .click();
    await checkTheme(blocked, "dark", "ocean");
    await blocked
      .getByRole("combobox", { name: "Theme style", exact: true })
      .selectOption("sand");
    await checkTheme(blocked, "dark", "sand");
    await blocked
      .getByRole("button", { name: "light theme", exact: true })
      .click();
    await checkTheme(blocked, "light", "sand");
    assert.deepEqual(
      errors,
      [],
      "Theme controls must work when storage is blocked",
    );
  } finally {
    await blocked.close();
  }
}

export async function checkMobileThemes(page: Page) {
  await page
    .getByRole("button", { name: "Toggle sidebar", exact: true })
    .click();
  const style = page.getByRole("combobox", { name: "Theme style", exact: true });
  assert.equal(await style.inputValue(), "violet");
  await checkTheme(page, "dark", "violet");
  await style.selectOption("ocean");
  await checkTheme(page, "dark", "ocean");
  await page.screenshot({
    path: "test-results/mobile-appearance.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 480 });
  await style.scrollIntoViewIfNeeded();
  await style.selectOption("sand");
  await checkTheme(page, "dark", "sand");
  const bounds = await style.boundingBox();
  assert(
    bounds && bounds.y >= 0 && bounds.y + bounds.height <= 480,
    "Theme controls should remain reachable in short viewports",
  );
  const file = page
    .getByRole("navigation", { name: "Markdown files", exact: true })
    .getByTitle("TODO.md", { exact: true });
  await file.scrollIntoViewIfNeeded();
  const fileBounds = await file.boundingBox();
  assert(
    fileBounds && fileBounds.y >= 0 && fileBounds.y + fileBounds.height <= 480,
    "Theme controls must leave file navigation reachable in short viewports",
  );
  await page.reload();
  await checkTheme(page, "dark", "sand");
}
