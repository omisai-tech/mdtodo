import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { nextVersion } from "../scripts/release-version";

const releaseScript = fileURLToPath(
  new URL("../scripts/release-version.ts", import.meta.url),
);
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(
    temporary.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function directory() {
  const path = await mkdtemp(join(tmpdir(), "mdtodo-release-"));
  temporary.push(path);
  return path;
}

async function command(cwd: string, cmd: string[], env = {}) {
  const child = Bun.spawn(cmd, {
    cwd,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

async function applyVersion(cwd: string, type: string, version = "") {
  return command(cwd, [process.execPath, releaseScript], {
    RELEASE_TYPE: type,
    RELEASE_VERSION: version,
    GITHUB_OUTPUT: join(cwd, "release-output.txt"),
  });
}

describe("release versions", () => {
  test.each([
    ["1.2.3", "major", "2.0.0"],
    ["1.2.3", "minor", "1.3.0"],
    ["1.2.3", "patch", "1.2.4"],
    ["0.0.0", "major", "1.0.0"],
    ["1.9.9", "minor", "1.10.0"],
  ])("bumps %s with %s to %s", (current, type, expected) => {
    expect(nextVersion(current, type)).toBe(expected!);
  });

  test("accepts custom versions, including an initial release at the current version", () => {
    expect(nextVersion("1.2.3", "custom", "  v2.0.0  ")).toBe("2.0.0");
    expect(nextVersion("1.2.3", "custom", "1.2.3")).toBe("1.2.3");
    expect(nextVersion("1.2.3", "custom", "1.10.0")).toBe("1.10.0");
  });

  test.each([
    "",
    "latest",
    "1.2",
    "01.2.3",
    "1.02.3",
    "1.2.03",
    "-1.2.3",
    "1.2.4-beta",
    "1.2.4+build",
    "1.2.4\ntag=untrusted",
    "$(echo 1.2.4)",
  ])("rejects invalid custom version %j", (version) => {
    expect(() => nextVersion("1.2.3", "custom", version)).toThrow();
  });

  test("rejects downgrades and ambiguous or unknown inputs", () => {
    for (const version of ["0.9.9", "1.1.9", "1.2.2"])
      expect(() => nextVersion("1.2.3", "custom", version)).toThrow("older");
    expect(() => nextVersion("1.2.3", "minor", "2.0.0")).toThrow(
      "Select custom",
    );
    expect(() => nextVersion("1.2.3", "unknown")).toThrow("Release type");
    expect(() => nextVersion("1.2.3\n", "patch")).toThrow("Invalid version");
  });

  test("updates the shared version source and action outputs without changing dependencies", async () => {
    const cwd = await directory();
    const manifest = {
      name: "release-fixture",
      version: "1.2.3",
      dependencies: { example: "1.2.3" },
    };
    await Bun.write(join(cwd, "package.json"), JSON.stringify(manifest));
    await Bun.write(join(cwd, "bun.lock"), "unchanged lockfile\n");
    await Bun.write(
      join(cwd, "src/shared/version.ts"),
      await Bun.file(new URL("../src/shared/version.ts", import.meta.url)).text(),
    );
    expect(await applyVersion(cwd, "minor")).toMatchObject({ code: 0 });
    expect(await Bun.file(join(cwd, "package.json")).json()).toEqual({
      ...manifest,
      version: "1.3.0",
    });
    expect(await Bun.file(join(cwd, "bun.lock")).text()).toBe(
      "unchanged lockfile\n",
    );
    expect(await Bun.file(join(cwd, "release-output.txt")).text()).toBe(
      "version=1.3.0\ntag=v1.3.0\n",
    );
    expect(
      await command(cwd, [
        process.execPath,
        "-e",
        'import { VERSION } from "./src/shared/version.ts"; console.log(VERSION)',
      ]),
    ).toMatchObject({ code: 0, stdout: "1.3.0" });
  });

  test("invalid inputs leave the manifest untouched and produce no action outputs", async () => {
    const cwd = await directory();
    const original = '{ "name": "fixture", "version": "1.2.3" }\n';
    await Bun.write(join(cwd, "package.json"), original);
    expect((await applyVersion(cwd, "custom", "bad-version")).code).not.toBe(0);
    expect(await Bun.file(join(cwd, "package.json")).text()).toBe(original);
    expect(await Bun.file(join(cwd, "release-output.txt")).exists()).toBe(false);
  });
});

// The commit job runs on Ubuntu. Exercise its actual shell against local remotes.
describe.skipIf(process.platform !== "linux")("release commits", () => {
  async function git(cwd: string, ...args: string[]) {
    const result = await command(cwd, ["git", ...args]);
    if (result.code !== 0)
      throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout;
  }

  async function fixture() {
    const root = await directory();
    const remote = join(root, "remote.git");
    const author = join(root, "author");
    const publisher = join(root, "publisher");
    await git(root, "init", "--bare", remote);
    await git(root, "init", "--initial-branch=main", author);
    await git(author, "config", "user.name", "Release test");
    await git(author, "config", "user.email", "release@example.test");
    await Bun.write(join(author, "package.json"), '{"version":"1.2.3"}\n');
    await Bun.write(join(author, "source.txt"), "original source\n");
    await git(author, "add", ".");
    await git(author, "commit", "-m", "Initial source");
    await git(author, "remote", "add", "origin", remote);
    await git(author, "push", "origin", "main");
    const base = await git(author, "rev-parse", "HEAD");
    await git(root, "clone", "--branch", "main", remote, publisher);
    await git(publisher, "checkout", "--detach", base);
    return { remote, author, publisher, base };
  }

  async function commit(cwd: string, tag = "v1.2.4") {
    const workflow = Bun.YAML.parse(
      await Bun.file(
        new URL("../.github/workflows/release.yml", import.meta.url),
      ).text(),
    ) as { jobs: { release: { steps: { id?: string; run?: string }[] } } };
    const script = workflow.jobs.release.steps.find(
      (step) => step.id === "commit",
    )?.run;
    if (!script) throw new Error("Missing release commit step");
    return command(cwd, ["bash", "-e", "-o", "pipefail", "-c", script], {
      BRANCH: "main",
      TAG: tag,
    });
  }

  test("pushes matching version commit and tag, and safely retries publishing", async () => {
    const { remote, publisher, base } = await fixture();
    expect((await applyVersion(publisher, "patch")).code).toBe(0);
    expect(await commit(publisher)).toMatchObject({ code: 0 });
    const released = await git(remote, "rev-parse", "refs/heads/main");
    expect(released).not.toBe(base);
    expect(await git(remote, "rev-parse", "refs/tags/v1.2.4")).toBe(released);
    expect(
      JSON.parse(await git(remote, "show", "main:package.json")).version,
    ).toBe("1.2.4");
    expect(await git(remote, "show", "main:source.txt")).toBe("original source");
    await git(publisher, "checkout", "--detach", base);
    expect((await applyVersion(publisher, "patch")).code).toBe(0);
    expect(await commit(publisher)).toMatchObject({ code: 0 });
    expect(await git(remote, "rev-parse", "refs/heads/main")).toBe(released);
    expect(await git(remote, "rev-parse", "refs/tags/v1.2.4")).toBe(released);
  });

  test("a concurrent branch update rejects both the commit and tag", async () => {
    const { remote, author, publisher } = await fixture();
    expect((await applyVersion(publisher, "patch")).code).toBe(0);
    await Bun.write(join(author, "source.txt"), "newer source\n");
    await git(author, "commit", "-am", "Concurrent change");
    await git(author, "push", "origin", "main");
    const advanced = await git(author, "rev-parse", "HEAD");
    expect((await commit(publisher)).code).not.toBe(0);
    expect(await git(remote, "rev-parse", "refs/heads/main")).toBe(advanced);
    expect(
      (await command(remote, [
        "git", "show-ref", "--verify", "refs/tags/v1.2.4",
      ])).code,
    ).not.toBe(0);
  });

  test("rejects an existing tag with different source", async () => {
    const { remote, author, publisher, base } = await fixture();
    await git(author, "tag", "v1.2.4");
    await git(author, "push", "origin", "refs/tags/v1.2.4");
    await git(publisher, "fetch", "--tags", "origin");
    expect((await applyVersion(publisher, "patch")).code).toBe(0);
    expect((await commit(publisher)).code).not.toBe(0);
    expect(await git(remote, "rev-parse", "refs/heads/main")).toBe(base);
    expect(await git(remote, "rev-parse", "refs/tags/v1.2.4")).toBe(base);
  });

  test("can release the current version without an empty commit", async () => {
    const { remote, publisher, base } = await fixture();
    expect((await applyVersion(publisher, "custom", "1.2.3")).code).toBe(0);
    expect(await commit(publisher, "v1.2.3")).toMatchObject({ code: 0 });
    expect(await git(remote, "rev-parse", "refs/heads/main")).toBe(base);
    expect(await git(remote, "rev-parse", "refs/tags/v1.2.3")).toBe(base);
  });
});
