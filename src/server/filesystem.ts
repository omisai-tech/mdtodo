import { constants } from "node:fs";
import { open, realpath, rename, unlink, chmod } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
import { AppError, conflict } from "../shared/errors";
import { MAX_FILE_BYTES } from "../shared/schemas";
import { revisionOf } from "../markdown/parse";

export interface FileState {
  raw: string;
  revision: string;
  mode: number;
}
export function isWithin(root: string, path: string): boolean {
  const rel = relative(root, path);
  return (
    rel === "" ||
    (rel !== ".." &&
      !rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) &&
      !isAbsolute(rel))
  );
}
export function fileError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT")
    return new AppError(
      404,
      "FILE_NOT_FOUND",
      "The Markdown file was deleted or renamed.",
    );
  if (["EACCES", "EPERM", "EROFS"].includes(code ?? ""))
    return new AppError(
      403,
      "PERMISSION_DENIED",
      "Permission denied. Check the file and directory permissions.",
    );
  if (code === "ELOOP")
    return new AppError(
      403,
      "UNSAFE_PATH",
      "Symbolic links cannot be used for registered files.",
    );
  return new AppError(
    500,
    "FILESYSTEM_ERROR",
    "Unable to read or safely write the Markdown file.",
  );
}

export async function assertSafePath(
  root: string,
  path: string,
): Promise<void> {
  const resolved = resolve(path);
  if (!isWithin(root, resolved))
    throw new AppError(403, "UNSAFE_PATH", "File is outside the workspace.");
  const actual = await realpath(resolved);
  const equal =
    process.platform === "win32"
      ? actual.toLowerCase() === resolved.toLowerCase()
      : actual === resolved;
  if (!equal || !isWithin(root, actual))
    throw new AppError(
      403,
      "UNSAFE_PATH",
      "The registered file path changed or became a symbolic link.",
    );
}

export async function readFileState(
  root: string,
  path: string,
): Promise<FileState> {
  try {
    await assertSafePath(root, path);
    const handle = await open(
      path,
      constants.O_RDONLY |
        (process.platform === "win32" ? 0 : (constants.O_NOFOLLOW ?? 0)),
    );
    try {
      const info = await handle.stat();
      if (!info.isFile())
        throw new AppError(
          403,
          "UNSAFE_PATH",
          "Only regular Markdown files are allowed.",
        );
      if (info.size > MAX_FILE_BYTES)
        throw new AppError(
          413,
          "FILE_TOO_LARGE",
          "Markdown files are limited to 2 MiB.",
        );
      const buffer = await handle.readFile();
      if (buffer.length > MAX_FILE_BYTES)
        throw new AppError(
          413,
          "FILE_TOO_LARGE",
          "Markdown files are limited to 2 MiB.",
        );
      const raw = buffer.toString("utf8");
      if (!Buffer.from(raw).equals(buffer))
        throw new AppError(
          422,
          "INVALID_ENCODING",
          "The file must contain valid UTF-8. No changes were made.",
        );
      return { raw, revision: revisionOf(buffer), mode: info.mode };
    } finally {
      await handle.close();
    }
  } catch (error) {
    throw fileError(error);
  }
}

export async function atomicWrite(
  root: string,
  path: string,
  before: FileState,
  raw: string,
): Promise<void> {
  if (Buffer.byteLength(raw) > MAX_FILE_BYTES)
    throw new AppError(
      413,
      "FILE_TOO_LARGE",
      "Markdown files are limited to 2 MiB.",
    );
  if (process.platform !== "win32" && !(before.mode & 0o222))
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "The Markdown file has no write permission.",
    );
  const temporary = join(dirname(path), `.mdtodo-${randomUUID()}.tmp`);
  let created = false;
  try {
    await assertSafePath(root, path);
    const handle = await open(temporary, "wx", before.mode & 0o777);
    created = true;
    try {
      await handle.writeFile(raw, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await chmod(temporary, before.mode & 0o777);
    const current = await readFileState(root, path);
    if (current.revision !== before.revision) conflict(current.revision);
    if (current.mode !== before.mode)
      throw new AppError(
        409,
        "CONFLICT",
        "File permissions changed during the edit. Reload before trying again.",
        current.revision,
      );
    // External writers cannot participate in our queue. This final check narrows,
    // but cannot eliminate, the portable filesystem check-to-rename race.
    await rename(temporary, path);
    created = false;
    if (process.platform !== "win32") {
      const directory = await open(dirname(path), "r").catch(() => null);
      if (directory) {
        try {
          await directory.sync();
        } catch {
          /* some filesystems cannot fsync directories */
        } finally {
          await directory.close();
        }
      }
    }
  } catch (error) {
    throw fileError(error);
  } finally {
    if (created) await unlink(temporary).catch(() => {});
  }
}

export class FileQueue {
  private queues = new Map<string, Promise<unknown>>();
  run<T>(id: string, operation: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(operation);
    this.queues.set(id, next);
    void next
      .finally(() => {
        if (this.queues.get(id) === next) this.queues.delete(id);
      })
      .catch(() => {});
    return next;
  }
  async drain(): Promise<void> {
    await Promise.allSettled(this.queues.values());
  }
}
