import { writeFile } from "node:fs/promises";
import { parseArgs, USAGE } from "../cli-options";
import { VERSION } from "../shared/version";
import type { Assets } from "./assets";
import { Workspace } from "./workspace";
import { Events } from "./events";
import { createHandler, MAX_BODY_BYTES } from "./api";
import { WorkspaceWatcher } from "./watch";

export async function runCLI(
  loadAssets: () => Assets | Promise<Assets>,
): Promise<void> {
  let workspace: Workspace | undefined;
  let events: Events | undefined;
  let watcher: WorkspaceWatcher | undefined;
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      console.log(USAGE);
      return;
    }
    if (options.version) {
      console.log(VERSION);
      return;
    }
    if (options.init)
      await writeFile(options.path, "# Tasks\n\n", { flag: "wx" });
    workspace = new Workspace(options);
    await workspace.initialize();
    events = new Events();
    const origin = `http://127.0.0.1:${options.port}`;
    const assets = await loadAssets();
    const handler = createHandler(workspace, events, origin, assets);
    if (options.check) {
      const request = (path: string) =>
        handler(
          new Request(origin + path, {
            headers: { host: `127.0.0.1:${options.port}` },
          }),
        );
      const page = await request("/");
      if (!page.ok) throw new Error("Bundled frontend is missing.");
      const html = await page.text();
      const links = [
        ...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
      ].map((match) => new URL(match[1]!, origin).pathname);
      if (links.length < 2)
        throw new Error("Expected bundled JavaScript and CSS.");
      for (const path of links) {
        const response = await request(path);
        if (!response.ok || (await response.text()).length < 100)
          throw new Error(`Bundled asset is unreadable: ${path}`);
      }
      events.close();
      console.log(
        `PASS: ${workspace.entries.size} registered file(s), HTML and ${links.length} bundled assets verified through the request handler.`,
      );
      return;
    }
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: options.port,
      development: false,
      maxRequestBodySize: MAX_BODY_BYTES,
      fetch(req, server) {
        if (new URL(req.url).pathname === "/api/events") server.timeout(req, 0);
        return handler(req);
      },
    });
    watcher = new WorkspaceWatcher(workspace, () => events!.publish());
    workspace.onChange = () => {
      events!.publish();
      watcher!.schedule();
    };
    await watcher.start();
    console.log(
      `mdtodo ${VERSION}\nWorkspace: ${options.path}\nFiles: ${workspace.entries.size}\nURL: ${origin}\nMode: ${options.readonly ? "read-only" : "read/write"}`,
    );
    if (options.open) {
      const command =
        process.platform === "darwin"
          ? ["open", origin]
          : process.platform === "win32"
            ? ["rundll32", "url.dll,FileProtocolHandler", origin]
            : ["xdg-open", origin];
      try {
        const browser = Bun.spawn(command, {
          stdout: "ignore",
          stderr: "ignore",
        });
        void browser.exited.then((code) => {
          if (code) console.warn(`Could not open the browser. Visit ${origin}`);
        });
      } catch {
        console.warn(`Could not open the browser. Visit ${origin}`);
      }
    }
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      await watcher!.close();
      events!.close();
      await workspace!.queue.drain();
      await server.stop(true);
      process.exit(0);
    };
    process.once("SIGINT", () => void stop());
    process.once("SIGTERM", () => void stop());
  } catch (error) {
    await watcher?.close();
    events?.close();
    const code = (error as NodeJS.ErrnoException).code;
    const message =
      code === "EADDRINUSE"
        ? "Port is already in use. Choose another with --port."
        : code === "EEXIST"
          ? "File already exists; --init never overwrites an existing file."
          : error instanceof Error
            ? error.message
            : String(error);
    console.error(`mdtodo: ${message}`);
    if (
      code === "ENOENT" ||
      (error as { code?: string }).code === "FILE_NOT_FOUND"
    )
      console.error(
        "For a new Markdown file, use: mdtodo --init --file ./TODO.md",
      );
    process.exitCode = 1;
  }
}
