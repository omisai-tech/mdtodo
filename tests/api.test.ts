import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace } from "../src/server/workspace";
import { Events } from "../src/server/events";
import { createHandler, MAX_BODY_BYTES } from "../src/server/api";
import type { Document, MutationResult } from "../src/shared/models";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
async function setup(readonly = false) {
  const root = await mkdtemp(join(tmpdir(), "mdtodo-api-"));
  const path = join(root, "TODO.md");
  await writeFile(path, "# Inbox\n\n- [ ] First\n  - [ ] Child\n\n# Later\n");
  const workspace = new Workspace({ path, mode: "file", readonly });
  await workspace.initialize();
  const events = new Events();
  workspace.onChange = () => events.publish();
  const origin = "http://127.0.0.1:3456";
  const handle = createHandler(workspace, events, origin);
  const id = [...workspace.entries.keys()][0]!;
  const base = `/api/files/${id}`;
  const call = (
    route: string,
    method = "GET",
    data?: unknown,
    headers: Record<string, string> = {},
  ) =>
    handle(
      new Request(origin + route, {
        method,
        headers: {
          host: "127.0.0.1:3456",
          origin,
          "content-type": "application/json",
          "x-mdtodo-csrf": workspace.csrfToken,
          ...headers,
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      }),
    );
  cleanups.push(async () => {
    events.close();
    await workspace.queue.drain();
    await rm(root, { recursive: true, force: true });
  });
  return { root, path, workspace, events, id, base, call, handle };
}
describe("typed REST API", () => {
  test("creates and undoes a section, then creates tasks beneath its heading", async () => {
    const { call, base, path } = await setup();
    const original = (await (await call(base)).json()) as Document;
    const create = (expectedRevision: string) =>
      call(base + "/sections", "POST", {
        expectedRevision,
        title: "Next",
      });
    const response = await create(original.revision);
    expect(response.status).toBe(201);
    const result = (await response.json()) as MutationResult;
    expect(result.document.raw).toBe(original.raw + "\n# Next\n");
    expect(await Bun.file(path).text()).toBe(result.document.raw);
    const undone = await call(base + "/undo", "POST", {
      expectedRevision: result.document.revision,
      token: result.undoToken,
    });
    expect(undone.status).toBe(200);
    expect(await Bun.file(path).text()).toBe(original.raw);
    const recreated = (await (
      await create(original.revision)
    ).json()) as MutationResult;
    const task = await call(base + "/tasks", "POST", {
      expectedRevision: recreated.document.revision,
      sectionId: recreated.document.sections.at(-1)!.id,
      title: "Section task",
    });
    expect(task.status).toBe(201);
    const doc = ((await task.json()) as MutationResult).document;
    expect(doc.tasks.at(-1)?.sectionId).toBe(doc.sections.at(-1)!.id);
    expect(doc.raw).toBe(original.raw + "\n# Next\n\n- [ ] Section task\n");
    expect(
      (
        await call(base + "/undo", "POST", {
          expectedRevision: recreated.document.revision,
          token: recreated.undoToken,
        })
      ).status,
    ).toBe(409);
    expect(await Bun.file(path).text()).toBe(doc.raw);
  });
  test("section creation shares the file queue and rejects stale external revisions", async () => {
    const { call, base, path } = await setup();
    const doc = (await (await call(base)).json()) as Document;
    const results = await Promise.all([
      call(base + "/sections", "POST", {
        expectedRevision: doc.revision,
        title: "Next",
      }),
      call(base + "/tasks", "POST", {
        expectedRevision: doc.revision,
        title: "Concurrent task",
      }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    await writeFile(path, "# External edit\n");
    expect(
      (
        await call(base + "/sections", "POST", {
          expectedRevision: doc.revision,
          title: "Stale section",
        })
      ).status,
    ).toBe(409);
    expect(await Bun.file(path).text()).toBe("# External edit\n");
  });
  test("section creation validates input and rejects unsafe appends without writing", async () => {
    const { call, base, path } = await setup();
    const doc = (await (await call(base)).json()) as Document;
    for (const data of [
      { title: "" },
      { title: "Next\n# Injected" },
      { title: "\ud800" },
      { title: "Next", path: "/etc/passwd" },
    ])
      expect(
        (
          await call(base + "/sections", "POST", {
            expectedRevision: doc.revision,
            ...data,
          })
        ).status,
      ).toBe(400);
    expect(
      (await call(base + "/sections", "POST", {}, { "x-mdtodo-csrf": "wrong" }))
        .status,
    ).toBe(403);
    expect(await Bun.file(path).text()).toBe(doc.raw);
    await writeFile(path, "# Tasks\n\n```\nunfinished");
    const current = (await (await call(base)).json()) as Document;
    expect(
      (
        await call(base + "/sections", "POST", {
          expectedRevision: current.revision,
          title: "Next",
        })
      ).status,
    ).toBe(422);
    expect(await Bun.file(path).text()).toBe(current.raw);
  });
  test("create, edit, move, delete, raw save and revision-safe undo", async () => {
    const { call, base } = await setup();
    let doc = (await (await call(base)).json()) as Document;
    const created = await call(base + "/tasks", "POST", {
      expectedRevision: doc.revision,
      title: "New",
      sectionId: doc.sections[1]!.id,
    });
    expect(created.status).toBe(201);
    doc = ((await created.json()) as MutationResult).document;
    const task = doc.tasks.find((t) => t.title === "New")!;
    const edited = await call(
      `${base}/tasks/${encodeURIComponent(task.id)}`,
      "PATCH",
      { expectedRevision: doc.revision, title: "Edited", completed: true },
    );
    expect(edited.status).toBe(200);
    doc = ((await edited.json()) as MutationResult).document;
    const moved = await call(base + "/move", "POST", {
      expectedRevision: doc.revision,
      taskId: doc.tasks.find((t) => t.title === "Edited")!.id,
      sectionId: doc.sections[2]!.id,
    });
    expect(moved.status).toBe(200);
    doc = ((await moved.json()) as MutationResult).document;
    const deleted = await call(
      `${base}/tasks/${encodeURIComponent(doc.tasks.find((t) => t.title === "Edited")!.id)}`,
      "DELETE",
      { expectedRevision: doc.revision },
    );
    expect(deleted.status).toBe(200);
    const result = (await deleted.json()) as MutationResult;
    const undone = await call(base + "/undo", "POST", {
      expectedRevision: result.document.revision,
      token: result.undoToken,
    });
    expect(undone.status).toBe(200);
    doc = ((await undone.json()) as MutationResult).document;
    expect(doc.tasks.find((t) => t.title === "Edited")?.completed).toBe(true);
    const raw = await call(base + "/raw", "PUT", {
      expectedRevision: doc.revision,
      raw: "# Replaced\n",
    });
    expect(raw.status).toBe(200);
    expect((await (await call(base + "/raw")).json()).raw).toBe("# Replaced\n");
  });
  test("simultaneous writes: exactly one succeeds", async () => {
    const { call, base } = await setup();
    const doc = (await (await call(base)).json()) as Document;
    const send = () =>
      call(base + "/tasks", "POST", {
        expectedRevision: doc.revision,
        title: "One",
      });
    const results = await Promise.all([send(), send()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });
  test("stale mutations and undo never overwrite external edits", async () => {
    const { call, base, path } = await setup();
    const doc = (await (await call(base)).json()) as Document;
    const result = (await (
      await call(base + "/tasks", "POST", {
        expectedRevision: doc.revision,
        title: "New",
      })
    ).json()) as MutationResult;
    await writeFile(path, "external\n");
    expect(
      (
        await call(base + "/undo", "POST", {
          expectedRevision: result.document.revision,
          token: result.undoToken,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call(base + "/raw", "PUT", {
          expectedRevision: doc.revision,
          raw: "stale",
        })
      ).status,
    ).toBe(409);
    expect(await Bun.file(path).text()).toBe("external\n");
  });
  test("read-only mode is enforced by server", async () => {
    const { call, base } = await setup(true);
    const doc = (await (await call(base)).json()) as Document;
    expect(
      (
        await call(base + "/raw", "PUT", {
          expectedRevision: doc.revision,
          raw: "overwrite",
        })
      ).status,
    ).toBe(403);
    expect((await call("/api/health")).status).toBe(200);
  });
  test("rejects invalid body, unknown keys, IDs and oversized requests", async () => {
    const { call, base } = await setup();
    const doc = (await (await call(base)).json()) as Document;
    expect(
      (
        await call(base + "/tasks", "POST", {
          expectedRevision: doc.revision,
          title: "",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(base + "/tasks", "POST", {
          expectedRevision: doc.revision,
          title: "ok",
          path: "/etc/passwd",
        })
      ).status,
    ).toBe(400);
    expect((await call("/api/files/../../etc/passwd")).status).toBe(404);
    expect(
      (await call("/api/files/00000000-0000-0000-0000-000000000000")).status,
    ).toBe(404);
    expect(
      (
        await call(
          base + "/raw",
          "PUT",
          {},
          { "content-length": String(MAX_BODY_BYTES + 1) },
        )
      ).status,
    ).toBe(413);
  });
  test("host, origin, fetch metadata and CSRF checks", async () => {
    const { call, base } = await setup();
    expect(
      (
        await call("/api/workspace", "GET", undefined, {
          host: "evil.test:3456",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("/api/workspace", "GET", undefined, {
          origin: "https://evil.test",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("/api/workspace", "GET", undefined, {
          "sec-fetch-site": "cross-site",
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(base + "/tasks", "POST", {}, { "x-mdtodo-csrf": "wrong" }))
        .status,
    ).toBe(403);
    expect(
      (await call(base + "/tasks", "POST", {}, { origin: "" })).status,
    ).toBe(403);
    const health = await call("/api/health");
    expect(health.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(health.headers.has("access-control-allow-origin")).toBe(false);
  });
});

test("malformed JSON, malformed IDs, wrong content type and invalid Unicode fail safely", async () => {
  const { call, base, handle, workspace } = await setup();
  const malformed = await handle(
    new Request(`http://127.0.0.1:3456${base}/raw`, {
      method: "PUT",
      headers: {
        host: "127.0.0.1:3456",
        origin: "http://127.0.0.1:3456",
        "content-type": "application/json",
        "x-mdtodo-csrf": workspace.csrfToken,
      },
      body: "{invalid",
    }),
  );
  expect(malformed.status).toBe(400);
  expect((await malformed.json()).error.code).toBe("INVALID_JSON");
  expect((await call(base + "/tasks/%GG", "PATCH", {})).status).toBe(400);
  expect(
    (await call(base + "/raw", "PUT", {}, { "content-type": "text/plain" }))
      .status,
  ).toBe(415);
  const doc = (await (await call(base)).json()) as Document;
  expect(
    (
      await call(base + "/raw", "PUT", {
        expectedRevision: doc.revision,
        raw: "\ud800",
      })
    ).status,
  ).toBe(400);
});

test("deleted files produce a consistent error; fresh replacement is readable", async () => {
  const { call, base, path } = await setup();
  await rm(path);
  const gone = await call(base);
  expect(gone.status).toBe(404);
  expect((await gone.json()).error.code).toBe("FILE_NOT_FOUND");
  await writeFile(path, "- [ ] Recreated\n");
  expect(((await (await call(base)).json()) as Document).tasks[0]?.title).toBe(
    "Recreated",
  );
});

test("all mutation routes and direct service writes enforce read-only", async () => {
  const { call, base, workspace, id, path } = await setup(true);
  const original = await Bun.file(path).text();
  for (const [endpoint, method] of [
    ["sections", "POST"],
    ["tasks", "POST"],
    ["tasks/anything", "PATCH"],
    ["tasks/anything", "DELETE"],
    ["move", "POST"],
    ["raw", "PUT"],
    ["undo", "POST"],
  ]) {
    expect((await call(`${base}/${endpoint}`, method, {})).status).toBe(403);
  }
  await expect(
    workspace.mutate(id, "unused", () => "override"),
  ).rejects.toMatchObject({ code: "READ_ONLY" });
  expect(await Bun.file(path).text()).toBe(original);
});

test("deletion with nested content requires explicit confirmation", async () => {
  const { call, base } = await setup();
  const doc = (await (await call(base)).json()) as Document;
  const response = await call(
    `${base}/tasks/${encodeURIComponent(doc.tasks[0]!.id)}`,
    "DELETE",
    { expectedRevision: doc.revision },
  );
  expect(response.status).toBe(422);
  expect((await response.json()).error.code).toBe("CONFIRM_DELETE");
});

test("static assets are protected by Host and CSP validation too", async () => {
  const { workspace, events } = await setup();
  const handler = createHandler(
    workspace,
    events,
    "http://127.0.0.1:3456",
    new Map([
      ["/", { body: new Blob(["<html>Local</html>"]), type: "text/html" }],
    ]),
  );
  expect(
    (
      await handler(
        new Request("http://127.0.0.1:3456/", {
          headers: { host: "evil.test" },
        }),
      )
    ).status,
  ).toBe(403);
  const response = await handler(
    new Request("http://127.0.0.1:3456/", {
      headers: { host: "127.0.0.1:3456" },
    }),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-security-policy")).toContain(
    "script-src 'self'",
  );
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
});
