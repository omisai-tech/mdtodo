import { useEffect, useState } from "react";
import { Copy, Save, X, AlertTriangle, FileText } from "lucide-react";
import { Button } from "./ui/button";
import type { Document, MutationResult } from "../../shared/models";

interface Draft {
  raw: string;
  baseRaw: string;
  revision: string;
  path: string;
}
interface Props {
  documents: Record<string, Document>;
  selected: string;
  active: boolean;
  disabled: boolean;
  readonly: boolean;
  onDirtyChange: (dirty: boolean) => void;
  mutate: (
    doc: Pick<Document, "id" | "revision">,
    endpoint: string,
    method: string,
    data: object,
  ) => Promise<MutationResult | undefined>;
  report: (error: unknown) => void;
}
export function RawEditor({
  documents,
  selected,
  active,
  disabled,
  readonly,
  onDirtyChange,
  mutate,
  report,
}: Props) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [fileId, setFileId] = useState("");
  const id =
    selected === "all" ? fileId || Object.keys(documents)[0] || "" : selected;
  const doc = documents[id];
  const draft = drafts[id];
  const raw = draft?.raw ?? doc?.raw ?? "";
  const dirty = !!draft && draft.raw !== draft.baseRaw;
  const conflict = dirty && (!doc || draft.revision !== doc.revision);
  useEffect(() => {
    onDirtyChange(
      Object.values(drafts).some((value) => value.raw !== value.baseRaw),
    );
  }, [drafts, onDirtyChange]);
  const discard = () => {
    if (
      dirty &&
      !confirm(
        "Discard this unsaved Markdown draft and reload the current file?",
      )
    )
      return;
    setDrafts((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };
  const save = async () => {
    if (!doc || !draft || !dirty || conflict || disabled) return;
    const result = await mutate(
      { id, revision: draft.revision },
      "raw",
      "PUT",
      { raw },
    );
    if (result)
      setDrafts((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
  };
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (Object.values(drafts).some((d) => d.raw !== d.baseRaw)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [drafts]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        active &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "s"
      ) {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  useEffect(() => {
    setDrafts((current) => {
      const next = { ...current };
      let changed = false;
      for (const [key, value] of Object.entries(next))
        if (value.raw === value.baseRaw) {
          delete next[key];
          changed = true;
        }
      return changed ? next : current;
    });
  }, [documents]);
  return (
    <section hidden={!active} aria-label="Raw Markdown editor">
      <div className="raw-toolbar">
        <FileText className="size-4 text-muted-foreground" />
        <select
          aria-label="Markdown document"
          className="filter-select mr-auto max-w-[45%]"
          value={id}
          onChange={(event) => setFileId(event.target.value)}
          disabled={selected !== "all"}
        >
          {Object.values(documents).map((file) => (
            <option key={file.id} value={file.id}>
              {file.path}
            </option>
          ))}
          {Object.entries(drafts)
            .filter(([key]) => !documents[key])
            .map(([key, value]) => (
              <option key={key} value={key}>
                {value.path} (deleted; draft retained)
              </option>
            ))}
        </select>
        <span className="text-xs text-muted-foreground" role="status">
          {dirty ? "Unsaved changes" : "Saved"}
        </span>
        <Button
          variant="ghost"
          size="icon"
          title="Copy Markdown"
          aria-label="Copy Markdown"
          onClick={() => void navigator.clipboard.writeText(raw).catch(report)}
        >
          <Copy />
        </Button>
        <Button size="sm" variant="outline" disabled={!dirty} onClick={discard}>
          <X /> Cancel
        </Button>
        <Button
          size="sm"
          disabled={!dirty || conflict || disabled}
          onClick={() => void save()}
        >
          <Save /> Save
        </Button>
      </div>
      {conflict && (
        <div className="notice error flex-wrap" role="alert">
          <AlertTriangle className="size-4" />
          <p className="flex-1">
            The file changed externally. Your unsaved draft is preserved below.
            Compare it with the latest file before reapplying.
          </p>
          <Button size="sm" variant="outline" onClick={discard}>
            Reload file
          </Button>
          {doc && (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                if (
                  confirm(
                    "Use the latest revision as the base for your draft? The next Save will replace the whole file with your draft. Review both versions first.",
                  )
                )
                  setDrafts((current) => ({
                    ...current,
                    [id]: {
                      ...draft!,
                      baseRaw: doc.raw,
                      revision: doc.revision,
                    },
                  }));
              }}
            >
              Reapply draft
            </Button>
          )}
        </div>
      )}
      {conflict && doc && (
        <details className="mb-4 rounded-lg border p-3" open>
          <summary className="mb-2 cursor-pointer text-xs font-medium">
            Latest file on disk · compare with your draft
          </summary>
          <textarea
            className="raw-editor h-52"
            aria-label="Latest Markdown on disk"
            readOnly
            value={doc.raw}
            spellCheck={false}
          />
        </details>
      )}
      {!doc && !draft ? (
        <div className="empty-state">
          <h2>Select a Markdown file</h2>
          <p>The raw editor shows exactly what is on disk.</p>
        </div>
      ) : (
        <textarea
          className="raw-editor min-h-[420px]"
          aria-label="Markdown source"
          readOnly={readonly || disabled || !doc}
          value={raw}
          spellCheck={false}
          onChange={(event) => {
            const base = draft ?? {
              raw: doc!.raw,
              baseRaw: doc!.raw,
              revision: doc!.revision,
              path: doc!.path,
            };
            const value = base.baseRaw.includes("\r\n")
              ? event.target.value.replace(/\r?\n/g, "\r\n")
              : event.target.value;
            setDrafts((current) => ({
              ...current,
              [id]: { ...base, raw: value },
            }));
          }}
        />
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {readonly ? "Read-only workspace" : "Ctrl/Cmd + S to save"} · UTF-8 ·{" "}
        {raw.includes("\r\n") ? "CRLF" : "LF"} · Drafts stay in this tab's
        memory.
      </p>
    </section>
  );
}
