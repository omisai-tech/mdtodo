import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Document,
  MutationResult,
  WorkspaceState,
} from "../../shared/models";
import { request, ApiError } from "../lib/api";

export function useWorkspace() {
  const [workspace, setWorkspace] = useState<WorkspaceState>();
  const [documents, setDocuments] = useState<Record<string, Document>>({});
  const [error, setError] = useState<{ message: string; conflict: boolean }>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<"loading" | "ready" | "offline">(
    "loading",
  );
  const [live, setLive] = useState(false);
  const [undo, setUndo] = useState<{
    fileId: string;
    revision: string;
    token: string;
  }>();
  const cache = useRef<Record<string, Document>>({});
  const generation = useRef(0);
  const lock = useRef(false);
  const report = useCallback(
    (value: unknown) =>
      setError({
        message:
          value instanceof Error ? value.message : "Unable to reach mdtodo.",
        conflict: value instanceof ApiError && value.status === 409,
      }),
    [],
  );
  const refresh = useCallback(async () => {
    const epoch = ++generation.current;
    try {
      const next = await request<WorkspaceState>("/api/workspace");
      const docs: Record<string, Document> = {};
      // Small batches avoid flooding the local server in large workspaces.
      for (let at = 0; at < next.files.length; at += 8) {
        await Promise.all(
          next.files
            .slice(at, at + 8)
            .filter((file) => !file.error)
            .map(async (file) => {
              const old = cache.current[file.id];
              try {
                docs[file.id] =
                  old?.revision === file.revision
                    ? old
                    : await request<Document>(`/api/files/${file.id}`);
              } catch (error) {
                file.error =
                  error instanceof Error
                    ? error.message
                    : "Unable to load file.";
              }
            }),
        );
      }
      if (generation.current !== epoch) return;
      cache.current = docs;
      setDocuments(docs);
      setWorkspace(next);
      setConnection("ready");
    } catch (error) {
      if (generation.current === epoch) {
        report(error);
        setConnection("offline");
      }
    } finally {
      if (generation.current === epoch) setLoading(false);
    }
  }, [report]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const events = new EventSource("/api/events");
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 80);
    };
    const ready = () => {
      setLive(true);
      update();
    };
    events.addEventListener("ready", ready);
    events.addEventListener("change", update);
    events.onerror = () => setLive(false);
    // Full refresh after reconnect or returning to a suspended tab. Polling also
    // covers browsers/proxies that cannot keep SSE streams open.
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 10_000);
    const focus = () => {
      if (document.visibilityState === "visible") update();
    };
    document.addEventListener("visibilitychange", focus);
    return () => {
      events.close();
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [refresh]);
  const mutate = useCallback(
    async (
      doc: Pick<Document, "id" | "revision">,
      endpoint: string,
      method: string,
      data: object,
    ): Promise<MutationResult | undefined> => {
      if (lock.current || workspace?.readonly) return;
      lock.current = true;
      setBusy(true);
      setError(undefined);
      try {
        const result = await request<MutationResult>(
          `/api/files/${doc.id}/${endpoint}`,
          {
            method,
            headers: {
              "Content-Type": "application/json",
              "X-Mdtodo-CSRF": workspace?.csrfToken ?? "",
            },
            body: JSON.stringify({ ...data, expectedRevision: doc.revision }),
          },
        );
        generation.current++;
        cache.current = { ...cache.current, [doc.id]: result.document };
        setDocuments(cache.current);
        if (result.undoToken)
          setUndo({
            fileId: doc.id,
            revision: result.document.revision,
            token: result.undoToken,
          });
        else if (endpoint === "undo") setUndo(undefined);
        await refresh();
        return result;
      } catch (error) {
        report(error);
        if (error instanceof ApiError && error.status === 409) await refresh();
        return undefined;
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [workspace, refresh, report],
  );
  const undoLast = useCallback(async () => {
    if (undo)
      await mutate(
        { id: undo.fileId, revision: undo.revision },
        "undo",
        "POST",
        { token: undo.token },
      );
  }, [undo, mutate]);
  return {
    workspace,
    documents,
    error,
    loading,
    busy,
    connection,
    live,
    undo,
    undoLast,
    mutate,
    refresh,
    report,
    dismissError: () => setError(undefined),
  };
}
