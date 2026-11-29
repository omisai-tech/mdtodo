import { mkdtemp, copyFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
  Document,
  MutationResult,
  WorkspaceState,
} from "../src/shared/models";

const platform = process.platform === "win32" ? "windows" : process.platform;
const args = process.argv.slice(2);
const checkOnly = args.includes("--check-only");
const source = args.find((arg) => !arg.startsWith("--"));
const binary = resolve(
  source ??
    `dist/mdtodo-${platform}-${process.arch}${platform === "windows" ? ".exe" : ""}`,
);
const temp = await mkdtemp(join(tmpdir(), "mdtodo-smoke-"));
const executable = join(temp, platform === "windows" ? "mdtodo.exe" : "mdtodo");
let child: ReturnType<typeof Bun.spawn> | undefined;
try {
  await copyFile(binary, executable);
  await chmod(executable, 0o755);
  await Bun.write(
    join(temp, "TODO.md"),
    "# Smoke\n\n- [ ] Embedded assets work\n",
  );
  // No runtime or browser opener can be resolved through PATH. Runtime config
  // loading is disabled by the compiler as well.
  const env = { PATH: temp, SystemRoot: process.env.SystemRoot ?? "" };
  const check = Bun.spawn([executable, "--check"], {
    cwd: temp,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const checkOutput = await new Response(check.stdout).text();
  if (await check.exited)
    throw new Error(await new Response(check.stderr).text());
  console.log(checkOutput.trim());
  const existing = Bun.spawn([executable, "--init", "--check"], {
    cwd: temp,
    env,
    stdout: "ignore",
    stderr: "pipe",
  });
  if (
    (await existing.exited) === 0 ||
    !(await Bun.file(join(temp, "TODO.md")).text()).includes(
      "Embedded assets work",
    )
  )
    throw new Error("Initialization overwrote an existing file");
  const initialize = Bun.spawn(
    [executable, "--init", "--check", "--file", "new.md"],
    { cwd: temp, env, stdout: "ignore", stderr: "pipe" },
  );
  if (
    (await initialize.exited) !== 0 ||
    (await Bun.file(join(temp, "new.md")).text()) !== "# Tasks\n\n"
  )
    throw new Error("Exclusive file initialization failed");
  console.log(
    "PASS: initialization creates missing Markdown files and refuses existing files.",
  );
  if (!checkOnly) {
    const port = 18000 + Math.floor(Math.random() * 20000);
    child = Bun.spawn([executable, "--port", String(port)], {
      cwd: temp,
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const url = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let i = 0; i < 80; i++) {
      if (child.exitCode !== null)
        throw new Error(
          `Executable exited before listening: ${await new Response(child.stderr as ReadableStream).text()}`,
        );
      try {
        if ((await fetch(`${url}/api/health`)).ok) {
          ready = true;
          break;
        }
      } catch {
        /* startup */
      }
      await Bun.sleep(100);
    }
    if (!ready) throw new Error("Executable failed to start in 8 seconds");
    const response = await fetch(url);
    if (!response.headers.get("content-security-policy"))
      throw new Error("Missing CSP");
    const html = await response.text();
    if (!html.includes("mdtodo") || /src="[^"]+\.tsx?"/.test(html))
      throw new Error("Frontend is not compiled");
    const assets = [
      ...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
    ].map((match) => new URL(match[1]!, url));
    if (assets.length < 2) throw new Error("Missing bundled JS or CSS");
    for (const asset of assets) {
      const result = await fetch(asset);
      if (!result.ok || (await result.text()).length < 100)
        throw new Error(`Missing embedded asset: ${asset}`);
    }
    const workspace = (await (
      await fetch(`${url}/api/workspace`)
    ).json()) as WorkspaceState;
    const id = workspace.files[0]!.id;
    const doc = (await (
      await fetch(`${url}/api/files/${id}`)
    ).json()) as Document;
    const changed = await fetch(
      `${url}/api/files/${id}/tasks/${encodeURIComponent(doc.tasks[0]!.id)}`,
      {
        method: "PATCH",
        headers: {
          Origin: url,
          "Content-Type": "application/json",
          "X-Mdtodo-CSRF": workspace.csrfToken,
        },
        body: JSON.stringify({
          expectedRevision: doc.revision,
          completed: true,
        }),
      },
    );
    if (
      !changed.ok ||
      !((await changed.json()) as MutationResult).document.tasks[0]!.completed
    )
      throw new Error("Compiled API mutation failed");
    if (!(await Bun.file(join(temp, "TODO.md")).text()).includes("[x]"))
      throw new Error("Mutation did not reach disk");
    console.log(
      `PASS: isolated ${platform}/${process.arch} HTTP server, embedded assets and Markdown mutation with empty runtime PATH.`,
    );
    if (args.includes("--record"))
      await Bun.write(
        `${binary}.verification.json`,
        JSON.stringify(
          {
            platform,
            architecture: process.arch,
            bun: Bun.version,
            executedAt: new Date().toISOString(),
            checks: [
              "isolated-executable",
              "embedded-assets",
              "http-server",
              "markdown-mutation",
            ],
            httpExecuted: true,
          },
          null,
          2,
        ) + "\n",
      );
  } else
    console.log(
      `PASS: isolated ${platform}/${process.arch} executable asset check. HTTP listening was not tested.`,
    );
} finally {
  if (child) {
    child.kill();
    await child.exited;
  }
  await rm(temp, { recursive: true, force: true });
}
