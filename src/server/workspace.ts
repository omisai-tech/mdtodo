import { readdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { randomUUID } from "node:crypto";
import type { Options } from "../cli-options";
import type { Document, FileSummary, MutationResult } from "../shared/models";
import { AppError, conflict } from "../shared/errors";
import { parseMarkdown } from "../markdown/parse";
import { atomicWrite, readFileState, FileQueue, fileError } from "./filesystem";

const ignored = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "vendor",
  "target",
]);
interface Entry {
  id: string;
  absolute: string;
  path: string;
}
interface Snapshot {
  fileId: string;
  before: string;
  afterRevision: string;
  created: number;
}

export class Workspace {
  readonly queue = new FileQueue();
  readonly entries = new Map<string, Entry>();
  readonly directories = new Set<string>();
  readonly csrfToken = randomUUID();
  readonly warnings = new Set<string>();
  root = "";
  private snapshots = new Map<string, Snapshot>();
  private scanPromise?: Promise<boolean>;
  onChange: () => void = () => {};
  constructor(readonly options: Pick<Options, "path" | "mode" | "readonly">) {}

  async initialize(): Promise<void> {
    try {
      this.options.path = await realpath(this.options.path);
      const info = await stat(this.options.path);
      if (this.options.mode === "file" ? !info.isFile() : !info.isDirectory())
        throw new AppError(
          400,
          "INVALID_PATH",
          `Expected a ${this.options.mode}.`,
        );
      if (this.options.mode === "file" && !/\.md$/i.test(this.options.path))
        throw new AppError(
          400,
          "INVALID_PATH",
          "Choose a Markdown (.md) file.",
        );
      this.root =
        this.options.mode === "file"
          ? dirname(this.options.path)
          : this.options.path;
      await this.scan();
      if (this.options.mode === "file")
        await this.document(this.entries.values().next().value!.id);
    } catch (error) {
      throw fileError(error);
    }
  }
  get name(): string {
    return basename(this.options.path);
  }
  entry(id: string): Entry {
    const entry = this.entries.get(id);
    if (!entry)
      throw new AppError(
        404,
        "FILE_NOT_FOUND",
        "This file is not registered in the workspace.",
      );
    return entry;
  }
  async document(id: string): Promise<Document> {
    const entry = this.entry(id);
    const state = await readFileState(this.root, entry.absolute);
    return parseMarkdown(state.raw, id, entry.path);
  }
  async files(): Promise<FileSummary[]> {
    const files: FileSummary[] = [];
    for (const entry of this.entries.values()) {
      try {
        const doc = await this.document(entry.id);
        files.push({
          id: entry.id,
          path: entry.path,
          revision: doc.revision,
          total: doc.tasks.length,
          completed: doc.tasks.filter((t) => t.completed).length,
        });
      } catch (error) {
        files.push({
          id: entry.id,
          path: entry.path,
          revision: "",
          total: 0,
          completed: 0,
          error: fileError(error).message,
        });
      }
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  }

  scan(): Promise<boolean> {
    if (this.scanPromise) return this.scanPromise;
    this.scanPromise = this.scanNow().finally(() => {
      this.scanPromise = undefined;
    });
    return this.scanPromise;
  }
  private async scanNow(): Promise<boolean> {
    const found = new Set<string>();
    const dirs = new Set<string>();
    const scanWarnings: string[] = [];
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 64 || found.size >= 1000) {
        scanWarnings.push(
          "Workspace discovery is limited to 1,000 files and 64 directory levels.",
        );
        return;
      }
      // Never walk a directory that was swapped for a symlink after discovery.
      if ((await realpath(dir)) !== dir) return;
      dirs.add(dir);
      for (const item of await readdir(dir, { withFileTypes: true })) {
        if (item.isSymbolicLink() || item.name.startsWith(".")) continue;
        const full = join(dir, item.name);
        if (item.isDirectory() && !ignored.has(item.name.toLowerCase()))
          await walk(full, depth + 1).catch(() => {
            scanWarnings.push(`Cannot scan ${relative(this.root, full)}.`);
          });
        else if (
          item.isFile() &&
          item.name.toLowerCase() === "todo.md" &&
          found.size < 1000
        )
          found.add(full);
      }
    };
    if (this.options.mode === "directory") {
      await walk(this.root, 0).catch((error) => {
        throw fileError(error);
      });
    } else {
      dirs.add(this.root);
      // Keep the single-file registration when missing, allowing recovery when an
      // editor recreates the file and a useful deletion error in the UI.
      found.add(this.options.path);
    }
    let changed = false;
    const existing = new Map(
      [...this.entries.values()].map((entry) => [entry.absolute, entry]),
    );
    for (const path of found)
      if (!existing.has(path)) {
        const entry = {
          id: randomUUID(),
          absolute: path,
          path: relative(this.root, path).split("\\").join("/"),
        };
        this.entries.set(entry.id, entry);
        changed = true;
      }
    for (const entry of this.entries.values())
      if (!found.has(entry.absolute)) {
        this.entries.delete(entry.id);
        changed = true;
      }
    this.directories.clear();
    for (const dir of dirs) this.directories.add(dir);
    this.warnings.clear();
    for (const warning of scanWarnings) this.warnings.add(warning);
    return changed;
  }

  mutate(
    id: string,
    expected: string,
    transform: (doc: Document) => string,
    recordUndo = true,
  ): Promise<MutationResult> {
    if (this.options.readonly)
      return Promise.reject(
        new AppError(403, "READ_ONLY", "This workspace is read-only."),
      );
    return this.queue.run(id, async () => {
      const entry = this.entry(id);
      const before = await readFileState(this.root, entry.absolute);
      if (before.revision !== expected) conflict(before.revision);
      const doc = parseMarkdown(before.raw, id, entry.path);
      const raw = transform(doc);
      if (raw === before.raw) return { document: doc };
      await atomicWrite(this.root, entry.absolute, before, raw);
      const document = parseMarkdown(raw, id, entry.path);
      let undoToken: string | undefined;
      if (recordUndo) {
        for (const [token, snapshot] of this.snapshots)
          if (Date.now() - snapshot.created > 30 * 60_000)
            this.snapshots.delete(token);
        if (this.snapshots.size >= 30)
          this.snapshots.delete(this.snapshots.keys().next().value!);
        undoToken = randomUUID();
        this.snapshots.set(undoToken, {
          fileId: id,
          before: before.raw,
          afterRevision: document.revision,
          created: Date.now(),
        });
      }
      this.onChange();
      return { document, undoToken };
    });
  }
  async undo(
    id: string,
    expected: string,
    token: string,
  ): Promise<MutationResult> {
    const snapshot = this.snapshots.get(token);
    if (
      !snapshot ||
      snapshot.fileId !== id ||
      Date.now() - snapshot.created > 30 * 60_000
    )
      throw new AppError(
        410,
        "UNDO_EXPIRED",
        "Undo has expired. Snapshots are retained for 30 minutes during this server session.",
      );
    if (snapshot.afterRevision !== expected) conflict();
    const result = await this.mutate(
      id,
      expected,
      () => snapshot.before,
      false,
    );
    this.snapshots.delete(token);
    return result;
  }
}
