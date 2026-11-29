import { watch, type FSWatcher } from "node:fs";
import type { Workspace } from "./workspace";

export class WorkspaceWatcher {
  private watchers = new Map<string, FSWatcher>();
  private debounce?: ReturnType<typeof setTimeout>;
  private fallback?: ReturnType<typeof setInterval>;
  private signature = "";
  private pending = false;
  private running?: Promise<void>;
  private closed = false;
  constructor(
    private workspace: Workspace,
    private changed: () => void,
    private interval = 2500,
  ) {}
  async start(): Promise<void> {
    await this.check();
    this.fallback = setInterval(() => void this.check(), this.interval);
    this.fallback.unref();
  }
  schedule(): void {
    if (this.closed) return;
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.check(), 100);
  }
  check(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.running) {
      this.pending = true;
      return this.running;
    }
    this.running = this.scan()
      .catch((error) => {
        const warning =
          error instanceof Error ? error.message : "Unable to scan workspace.";
        this.workspace.warnings.add(warning);
        this.changed();
      })
      .finally(() => {
        this.running = undefined;
        if (this.pending) {
          this.pending = false;
          this.schedule();
        }
      });
    return this.running;
  }
  private async scan(): Promise<void> {
    await this.workspace.scan();
    if (this.closed) return;
    for (const [dir, watcher] of this.watchers)
      if (!this.workspace.directories.has(dir)) {
        watcher.close();
        this.watchers.delete(dir);
      }
    for (const dir of this.workspace.directories)
      if (!this.watchers.has(dir)) {
        try {
          const watcher = watch(dir, (_, filename) => {
            if (!String(filename ?? "").startsWith(".mdtodo-")) this.schedule();
          });
          watcher.on("error", () => {
            watcher.close();
            this.watchers.delete(dir);
            this.schedule();
          });
          this.watchers.set(dir, watcher);
        } catch {
          this.workspace.warnings.add(
            "Native watching is unavailable for some directories. Automatic rescans remain active.",
          );
        }
      }
    const next = JSON.stringify({
      files: await this.workspace.files(),
      warnings: [...this.workspace.warnings],
    });
    if (next !== this.signature) {
      this.signature = next;
      this.changed();
    }
  }
  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.debounce);
    clearInterval(this.fallback);
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
    await this.running;
  }
}
