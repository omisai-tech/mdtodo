import type { Dispatch, SetStateAction } from "react";
import type { Document } from "../../shared/models";
import type { CreateSectionDraft } from "../types";
import type { useWorkspace } from "../hooks/use-workspace";
import { Button } from "./ui/button";

interface Props {
  creating: CreateSectionDraft;
  setCreating: Dispatch<SetStateAction<CreateSectionDraft | undefined>>;
  documents: Record<string, Document>;
  disabled: boolean;
  mutate: ReturnType<typeof useWorkspace>["mutate"];
  onCreated: (doc: Document) => void;
}

export function SectionComposer({
  creating,
  setCreating,
  documents,
  disabled,
  mutate,
  onCreated,
}: Props) {
  const current = documents[creating.fileId];
  const conflicted = current?.revision !== creating.revision;
  const canSubmit = !disabled && !conflicted && !!creating.value.trim();
  return (
    <form
      className="composer"
      aria-label="New section"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!canSubmit) return;
        const result = await mutate(
          { id: creating.fileId, revision: creating.revision },
          "sections",
          "POST",
          { title: creating.value },
        );
        if (result) onCreated(result.document);
      }}
    >
      <label
        className="text-xs font-medium text-muted-foreground"
        htmlFor="new-section"
      >
        NEW SECTION
      </label>
      <input
        id="new-section"
        readOnly={disabled}
        autoFocus
        className="field mt-2 w-full"
        placeholder="Name your section"
        value={creating.value}
        onChange={(event) =>
          setCreating({ ...creating, value: event.target.value })
        }
        onKeyDown={(event) => {
          if (event.key === "Escape") setCreating(undefined);
        }}
        maxLength={2000}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          className="filter-select max-w-full sm:max-w-60"
          aria-label="Section destination"
          value={conflicted ? "" : creating.fileId}
          disabled={disabled}
          onChange={(event) => {
            const doc = documents[event.target.value];
            if (doc)
              setCreating({
                ...creating,
                fileId: doc.id,
                revision: doc.revision,
              });
          }}
        >
          <option value="" disabled>
            Choose a current destination
          </option>
          {Object.values(documents)
            .sort((a, b) => a.path.localeCompare(b.path))
            .map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.path}
              </option>
            ))}
        </select>
        <span className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setCreating(undefined)}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!canSubmit}>
          Create section
        </Button>
      </div>
      {conflicted && (
        <p role="status" className="mt-3 text-sm text-destructive">
          The file changed. Your section draft is preserved. Choose a current
          destination to reapply it.
        </p>
      )}
    </form>
  );
}
