import { z } from "zod";
import { AppError } from "../shared/errors";
import { VERSION } from "../shared/version";
import {
  createSchema,
  createSectionSchema,
  patchSchema,
  deleteSchema,
  moveSchema,
  rawSchema,
  undoSchema,
  MAX_FILE_BYTES,
} from "../shared/schemas";
import {
  createTask,
  createSection,
  editTask,
  deleteTask,
  moveTask,
} from "../markdown/mutate";
import type { Workspace } from "./workspace";
import type { Events } from "./events";
import { securityHeaders, validateRequest } from "./security";

export const MAX_BODY_BYTES = MAX_FILE_BYTES * 6 + 4096; // JSON can escape each byte.
async function body<T extends z.ZodType>(
  req: Request,
  schema: T,
): Promise<z.infer<T>> {
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES)
    throw new AppError(413, "BODY_TOO_LARGE", "Request body is too large.");
  const reader = req.body?.getReader();
  if (!reader)
    throw new AppError(400, "INVALID_BODY", "A JSON request body is required.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new AppError(413, "BODY_TOO_LARGE", "Request body is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let json: unknown;
  try {
    json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AppError(
      400,
      "INVALID_JSON",
      "The request body must be valid JSON.",
    );
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success)
    throw new AppError(
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
        .join("; "),
    );
  return parsed.data;
}
export function errorResponse(error: unknown): Response {
  const app =
    error instanceof AppError
      ? error
      : new AppError(500, "INTERNAL_ERROR", "An unexpected error occurred.");
  if (!(error instanceof AppError)) console.error(error);
  return Response.json(
    {
      error: {
        code: app.code,
        message: app.message,
        ...(app.currentRevision
          ? { currentRevision: app.currentRevision }
          : {}),
      },
    },
    { status: app.status },
  );
}
export function secureResponse(response: Response): Response {
  for (const [key, value] of Object.entries(securityHeaders))
    response.headers.set(key, value);
  return response;
}
export function createHandler(
  workspace: Workspace,
  events: Events,
  origin: string,
  assets: Map<string, { body: Blob; type: string }> = new Map(),
) {
  const route = async (req: Request): Promise<Response> => {
    validateRequest(
      req,
      origin,
      workspace.csrfToken,
      workspace.options.readonly,
    );
    const path = new URL(req.url).pathname;
    if (req.method === "GET") {
      const asset = assets.get(path);
      if (asset)
        return new Response(asset.body, {
          headers: { "Content-Type": asset.type, "Cache-Control": "no-cache" },
        });
      if (path === "/api/health")
        return Response.json({ status: "ok", version: VERSION });
      if (path === "/api/workspace")
        return Response.json({
          name: workspace.name,
          mode: workspace.options.mode,
          readonly: workspace.options.readonly,
          files: await workspace.files(),
          csrfToken: workspace.csrfToken,
          warnings: [...workspace.warnings],
        });
      if (path === "/api/files") return Response.json(await workspace.files());
      if (path === "/api/events") return events.response(req.signal);
    }
    const match =
      /^\/api\/files\/([a-f0-9-]{36})(?:\/(raw|tasks|sections|move|undo)(?:\/([^/]+))?)?$/.exec(
        path,
      );
    if (!match) throw new AppError(404, "NOT_FOUND", "Endpoint not found.");
    const [, id, resource, encodedTaskId] = match;
    let taskId: string | undefined;
    try {
      taskId = encodedTaskId ? decodeURIComponent(encodedTaskId) : undefined;
    } catch {
      throw new AppError(400, "INVALID_ID", "Invalid task identifier.");
    }
    workspace.entry(id!);
    if (req.method === "GET" && !taskId && (!resource || resource === "raw")) {
      const doc = await workspace.document(id!);
      return Response.json(
        resource === "raw" ? { raw: doc.raw, revision: doc.revision } : doc,
      );
    }
    if (resource === "raw" && req.method === "PUT" && !taskId) {
      const data = await body(req, rawSchema);
      return Response.json(
        await workspace.mutate(id!, data.expectedRevision, () => data.raw),
      );
    }
    if (resource === "sections" && req.method === "POST" && !taskId) {
      const data = await body(req, createSectionSchema);
      return Response.json(
        await workspace.mutate(id!, data.expectedRevision, (doc) =>
          createSection(doc, data),
        ),
        { status: 201 },
      );
    }
    if (resource === "tasks" && req.method === "POST" && !taskId) {
      const data = await body(req, createSchema);
      return Response.json(
        await workspace.mutate(id!, data.expectedRevision, (doc) =>
          createTask(doc, data),
        ),
        { status: 201 },
      );
    }
    if (resource === "tasks" && req.method === "PATCH" && taskId) {
      const data = await body(req, patchSchema);
      return Response.json(
        await workspace.mutate(id!, data.expectedRevision, (doc) =>
          editTask(doc, taskId, data),
        ),
      );
    }
    if (resource === "tasks" && req.method === "DELETE" && taskId) {
      const data = await body(req, deleteSchema);
      return Response.json(
        await workspace.mutate(id!, data.expectedRevision, (doc) =>
          deleteTask(doc, taskId, data.confirmChildren),
        ),
      );
    }
    if (resource === "move" && req.method === "POST" && !taskId) {
      const data = await body(req, moveSchema);
      return Response.json(
        await workspace.mutate(id!, data.expectedRevision, (doc) =>
          moveTask(doc, data),
        ),
      );
    }
    if (resource === "undo" && req.method === "POST" && !taskId) {
      const data = await body(req, undoSchema);
      return Response.json(
        await workspace.undo(id!, data.expectedRevision, data.token),
      );
    }
    throw new AppError(
      405,
      "METHOD_NOT_ALLOWED",
      "Method not allowed for this endpoint.",
    );
  };
  return async (req: Request): Promise<Response> => {
    let response: Response;
    try {
      response = await route(req);
    } catch (error) {
      response = errorResponse(error);
    }
    if (new URL(req.url).pathname.startsWith("/api/"))
      response.headers.set("Cache-Control", "no-store");
    return secureResponse(response);
  };
}
