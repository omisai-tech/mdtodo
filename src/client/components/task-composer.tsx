import type { Dispatch, SetStateAction } from "react";
import type { Document } from "../../shared/models";
import type { CreateDraft } from "../types";
import type { useWorkspace } from "../hooks/use-workspace";
import { Button } from "./ui/button";
interface Props {
  creating: CreateDraft;
  setCreating: Dispatch<SetStateAction<CreateDraft | undefined>>;
  documents: Record<string, Document>;
  disabled: boolean;
  mutate: ReturnType<typeof useWorkspace>["mutate"];
}
export function TaskComposer({
  creating,
  setCreating,
  documents,
  disabled,
  mutate,
}: Props) {
  return (
    <form
      className="composer"
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          await mutate(
            { id: creating.fileId, revision: creating.revision },
            "tasks",
            "POST",
            {
              title: creating.value,
              sectionId: creating.sectionId,
              ...(creating.parentId ? { parentId: creating.parentId } : {}),
            },
          )
        )
          setCreating(undefined);
      }}
    >
      <label
        className="text-xs font-medium text-muted-foreground"
        htmlFor="new-task"
      >
        {creating.parentId ? "NEW SUBTASK" : "NEW TASK"}
      </label>
      <input
        id="new-task"
        readOnly={disabled}
        autoFocus
        className="field mt-2 w-full"
        placeholder="What would you like to get done?"
        value={creating.value}
        onChange={(event) =>
          setCreating({ ...creating, value: event.target.value })
        }
        maxLength={2000}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          className="filter-select max-w-60"
          aria-label="Task destination"
          value={
            documents[creating.fileId]?.revision === creating.revision
              ? `${creating.fileId}|${creating.sectionId}`
              : ""
          }
          disabled={!!creating.parentId}
          onChange={(event) => {
            const [fileId, sectionId] = event.target.value.split("|");
            const doc = documents[fileId!]!;
            setCreating({
              ...creating,
              fileId: fileId!,
              sectionId: sectionId!,
              revision: doc.revision,
            });
          }}
        >
          <option value="" disabled>
            Choose a current destination
          </option>
          {Object.values(documents).flatMap((doc) =>
            doc.sections.map((section) => (
              <option
                key={`${doc.id}|${section.id}`}
                value={`${doc.id}|${section.id}`}
              >
                {doc.path} · {section.title}
              </option>
            )),
          )}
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
        <Button
          type="submit"
          size="sm"
          disabled={
            disabled ||
            !creating.value.trim() ||
            documents[creating.fileId]?.revision !== creating.revision
          }
        >
          Create task
        </Button>
      </div>
      {documents[creating.fileId]?.revision !== creating.revision && (
        <p className="mt-3 text-sm text-destructive">
          The file changed. Your draft is preserved.{" "}
          {creating.parentId
            ? "Copy your text and choose the parent task again."
            : "Choose a current destination to reapply it."}
        </p>
      )}
    </form>
  );
}
