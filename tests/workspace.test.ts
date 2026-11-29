import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rename,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace } from "../src/server/workspace";
import { WorkspaceWatcher } from "../src/server/watch";
import { Events } from "../src/server/events";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
async function setup() {
  const root = await mkdtemp(join(tmpdir(), "mdtodo-workspace-"));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "TODO.md"), "- [ ] First\n");
  const workspace = new Workspace({
    path: root,
    mode: "directory",
    readonly: false,
  });
  await workspace.initialize();
  return { root, workspace };
}
async function until(predicate: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (await predicate()) return;
    await Bun.sleep(50);
  }
  throw new Error("Watcher did not converge in 3 seconds");
}
describe("workspaces and live synchronization", () => {
  test("case-insensitive discovery, ignored directories and opaque IDs", async () => {
    const { root, workspace } = await setup();
    for (const dir of [
      "project",
      ".git",
      ".hidden",
      "node_modules",
      "dist",
      "build",
      "vendor",
    ]) {
      await mkdir(join(root, dir));
      await writeFile(join(root, dir, "todo.MD"), "- [x] Nested\n");
    }
    await writeFile(join(root, "other.md"), "ignored");
    if (process.platform !== "win32") await symlink(root, join(root, "link"));
    await workspace.scan();
    const files = await workspace.files();
    expect(files.map((f) => f.path).sort()).toEqual([
      "TODO.md",
      "project/todo.MD",
    ]);
    expect(files.every((f) => /^[a-f0-9-]{36}$/.test(f.id))).toBe(true);
  });
  test("watches atomic replacements repeatedly and new/renamed/deleted files", async () => {
    const { root, workspace } = await setup();
    let changes = 0;
    const watcher = new WorkspaceWatcher(workspace, () => changes++, 200);
    cleanups.push(() => watcher.close());
    await watcher.start();
    const id = (await workspace.files())[0]!.id;
    for (const value of ["- [x] Replaced\n", "- [ ] Replaced again\n"]) {
      await writeFile(join(root, "save.tmp"), value);
      await rename(join(root, "save.tmp"), join(root, "TODO.md"));
      const previous = changes;
      await until(async () => changes > previous);
      expect((await workspace.document(id)).raw).toBe(value);
    }
    await mkdir(join(root, "new"));
    await writeFile(join(root, "new", "TODO.md"), "- [ ] Added\n");
    await until(async () => (await workspace.files()).length === 2);
    await rename(join(root, "new"), join(root, "renamed"));
    await until(async () =>
      (await workspace.files()).some((file) => file.path === "renamed/TODO.md"),
    );
    await rm(join(root, "renamed"), { recursive: true });
    await until(async () => (await workspace.files()).length === 1);
  });
  test("rescans see changes even without native notifications", async () => {
    const { root, workspace } = await setup();
    const watcher = new WorkspaceWatcher(workspace, () => {});
    cleanups.push(() => watcher.close());
    await watcher.check();
    await writeFile(join(root, "TODO.md"), "external");
    await watcher.check();
    expect((await workspace.files())[0]!.total).toBe(0);
  });
  test("registered path swapped to symlink is rejected", async () => {
    if (process.platform === "win32") return;
    const { root, workspace } = await setup();
    const id = (await workspace.files())[0]!.id;
    await writeFile(join(root, "outside.md"), "private");
    await rm(join(root, "TODO.md"));
    await symlink(join(root, "outside.md"), join(root, "TODO.md"));
    await expect(workspace.document(id)).rejects.toMatchObject({ status: 403 });
  });
  test("SSE ready, updates and cancellation", async () => {
    const events = new Events();
    cleanups.push(async () => events.close());
    const abort = new AbortController();
    const response = events.response(abort.signal);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toContain(
      "event: ready",
    );
    events.publish();
    expect(decoder.decode((await reader.read()).value)).toContain(
      "event: change",
    );
    abort.abort();
    expect((await reader.read()).done).toBe(true);
  });
});
