import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdtemp,
  rm,
  writeFile,
  chmod,
  readdir,
  symlink,
  realpath,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  atomicWrite,
  readFileState,
  FileQueue,
  isWithin,
} from "../src/server/filesystem";
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});
async function setup() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "mdtodo-fs-")));
  dirs.push(root);
  const path = join(root, "TODO.md");
  await writeFile(path, "- [ ] Task\r\n", { mode: 0o640 });
  return { root, path };
}
describe("safe filesystem", () => {
  test("atomic write preserves mode and cleans temporary files", async () => {
    const { root, path } = await setup();
    const before = await readFileState(root, path);
    await atomicWrite(root, path, before, "- [x] Task\r\n");
    const after = await readFileState(root, path);
    expect(after.raw).toBe("- [x] Task\r\n");
    if (process.platform !== "win32") expect(after.mode & 0o777).toBe(0o640);
    expect(await readdir(root)).toEqual(["TODO.md"]);
  });
  test("rejects external changes and deletion before replace", async () => {
    const { root, path } = await setup();
    const before = await readFileState(root, path);
    await writeFile(path, "external");
    await expect(
      atomicWrite(root, path, before, "overwrite"),
    ).rejects.toMatchObject({ status: 409 });
    expect(await readdir(root)).toEqual(["TODO.md"]);
    await rm(path);
    await expect(
      atomicWrite(root, path, before, "overwrite"),
    ).rejects.toMatchObject({ status: 404 });
  });
  test("queue serializes writes and recovers from failure", async () => {
    const queue = new FileQueue();
    const order: number[] = [];
    const first = queue.run("file", async () => {
      await Bun.sleep(10);
      order.push(1);
      throw new Error("failure");
    });
    const second = queue.run("file", async () => {
      order.push(2);
      return 2;
    });
    await expect(first).rejects.toThrow();
    expect(await second).toBe(2);
    expect(order).toEqual([1, 2]);
  });
  test("rejects invalid UTF-8 and readonly file permissions", async () => {
    const { root, path } = await setup();
    const before = await readFileState(root, path);
    if (process.platform !== "win32") {
      await chmod(path, 0o444);
      await expect(
        atomicWrite(root, path, { ...before, mode: 0o444 }, "x"),
      ).rejects.toMatchObject({ status: 403 });
      await chmod(path, 0o640);
    }
    await writeFile(path, Buffer.from([0xff, 0xfe]));
    await expect(readFileState(root, path)).rejects.toMatchObject({
      code: "INVALID_ENCODING",
    });
  });
  test("blocks traversal and symlink escapes", async () => {
    const { root, path } = await setup();
    expect(isWithin(root, join(root, "..", "escape"))).toBe(false);
    await expect(
      readFileState(root, join(root, "..", "escape")),
    ).rejects.toMatchObject({ status: 403 });
    if (process.platform !== "win32") {
      await symlink(path, join(root, "link.md"));
      await expect(
        readFileState(root, join(root, "link.md")),
      ).rejects.toMatchObject({ status: 403 });
    }
  });
});
