import { useEffect, useRef, useState } from "react";
import {
  CheckCheck,
  Search,
  Plus,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  RefreshCw,
  LockKeyhole,
  X,
  Undo2,
  ArrowUpRight,
  Check,
  ListTodo,
  AlertCircle,
  Code2,
  Columns3,
  ListPlus,
} from "lucide-react";
import type { Document, Task } from "../shared/models";
import { Button } from "./components/ui/button";
import { useWorkspace } from "./hooks/use-workspace";
import { usePreference } from "./hooks/use-preference";
import { cn } from "./lib/utils";
import { RawEditor } from "./components/raw-editor";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  DroppableSection,
  collisionDetection,
  keyboardCoordinates,
  type DragData,
} from "./components/drag";
import { ApiError } from "./lib/api";

import type {
  Filter,
  EditDraft,
  CreateDraft,
  CreateSectionDraft,
} from "./types";
import { TaskTree } from "./components/task-tree";
import { Sidebar } from "./components/sidebar";
import { TaskComposer } from "./components/task-composer";
import { SectionComposer } from "./components/section-composer";

export function App() {
  const data = useWorkspace();
  const {
    workspace,
    documents,
    busy,
    loading,
    error,
    connection,
    mutate,
    refresh,
  } = data;
  const [selected, setSelected] = useState<string>("all");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [sidebar, setSidebar] = useState(
    () => typeof window === "undefined" || window.innerWidth > 640,
  );
  const [view, setView] = usePreference("mdtodo.view", "list", [
    "list",
    "board",
    "raw",
  ] as const);
  const [theme, setTheme] = usePreference("mdtodo.theme", "system", [
    "light",
    "dark",
    "system",
  ] as const);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<EditDraft>();
  const [creating, setCreating] = useState<CreateDraft>();
  const [creatingSection, setCreatingSection] = useState<CreateSectionDraft>();
  const [rawDirty, setRawDirty] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearch = () => {
    if (view === "raw") setView("list");
    requestAnimationFrame(() => searchRef.current?.focus());
  };
  const initialized = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: keyboardCoordinates }),
  );
  const dragEnd = async ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const source = active.data.current as DragData;
    const target = over.data.current as DragData;
    const doc = documents[source.fileId];
    if (
      !doc ||
      doc.revision !== source.revision ||
      target.revision !== doc.revision
    ) {
      data.report(
        new ApiError(
          409,
          "CONFLICT",
          "The file changed during the drag. Try again using the latest tasks.",
        ),
      );
      return;
    }
    const task = doc.tasks.find((t) => t.id === source.taskId);
    const anchor = doc.tasks.find((t) => t.id === target.taskId);
    if (!task || source.fileId !== target.fileId) return;
    const position = anchor
      ? task.sectionId === anchor.sectionId && task.start < anchor.start
        ? { afterTaskId: anchor.id }
        : { beforeTaskId: anchor.id }
      : {};
    await mutate(doc, "move", "POST", {
      taskId: task.id,
      sectionId: target.sectionId,
      ...position,
    });
  };
  const moveRelative = (doc: Document, task: Task, direction: number) => {
    const siblings = doc.tasks.filter(
      (t) => t.parentId === task.parentId && t.sectionId === task.sectionId,
    );
    const target =
      siblings[siblings.findIndex((t) => t.id === task.id) + direction];
    if (target)
      void mutate(doc, "move", "POST", {
        taskId: task.id,
        sectionId: task.sectionId,
        ...(direction < 0
          ? { beforeTaskId: target.id }
          : { afterTaskId: target.id }),
      });
  };
  useEffect(() => {
    if (workspace && !initialized.current) {
      initialized.current = true;
      if (workspace.mode === "file")
        setSelected(workspace.files[0]?.id ?? "all");
    }
  }, [workspace]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && media.matches),
      );
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  const docs = Object.values(documents)
    .filter((doc) => selected === "all" || doc.id === selected)
    .sort((a, b) => a.path.localeCompare(b.path));
  const tasks = docs.flatMap((doc) => doc.tasks);
  const completed = tasks.filter((task) => task.completed).length;
  const total = tasks.length;
  const percent = total ? Math.round((completed / total) * 100) : 0;
  const disabled = !!workspace?.readonly || busy || connection === "offline";
  const title =
    selected === "all"
      ? "All tasks"
      : (docs[0]?.path ??
        workspace?.files.find((file) => file.id === selected)?.path ??
        "Document unavailable");
  const matches = (task: Task) =>
    (!query ||
      task.title.toLocaleLowerCase().includes(query.toLocaleLowerCase())) &&
    (filter === "all" || (filter === "completed") === task.completed);
  const matched = tasks.filter(matches).length;
  const add = (doc = docs[0], sectionId?: string, parentId?: string) => {
    if (!doc || disabled) return;
    setCreating({
      fileId: doc.id,
      sectionId:
        sectionId ??
        doc.sections.find((section) => section.level > 0)?.id ??
        doc.sections[0]!.id,
      parentId,
      revision: doc.revision,
      value: "",
    });
  };
  const addSection = () => {
    const doc = docs[0];
    if (!doc || disabled) return;
    setCreatingSection((draft) =>
      draft ?? { fileId: doc.id, revision: doc.revision, value: "" },
    );
  };
  const sectionCreated = (doc: Document) => {
    setCreatingSection(undefined);
    setFilter("all");
    setQuery("");
    if (view === "raw") setView("list");
    if (selected !== "all") setSelected(doc.id);
    requestAnimationFrame(() => {
      document
        .getElementById(`section:${doc.id}:${doc.sections.at(-1)!.id}`)
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus();
    });
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        focusSearch();
        return;
      }
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable
      )
        return;
      if (event.key === "/") {
        event.preventDefault();
        focusSearch();
      }
      if (
        event.key === "n" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        add();
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        void data.undoLast();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (editing || creating?.value || creatingSection?.value) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [editing, creating, creatingSection]);
  const beginEdit = (doc: Document, task: Task) =>
    setEditing({
      fileId: doc.id,
      taskId: task.id,
      revision: doc.revision,
      value: task.title,
    });
  const saveEdit = async () => {
    if (!editing) return;
    if (
      await mutate(
        { id: editing.fileId, revision: editing.revision },
        `tasks/${encodeURIComponent(editing.taskId)}`,
        "PATCH",
        { title: editing.value },
      )
    )
      setEditing(undefined);
  };
  const deleteOne = async (doc: Document, task: Task) => {
    const nested = doc.tasks.filter(
      (t) => t.start > task.start && t.end <= task.end,
    ).length;
    const message =
      nested || task.hasContent
        ? `Delete “${task.title}” and its entire Markdown block, including ${nested} subtask${nested === 1 ? "" : "s"} and continuation content?`
        : `Delete “${task.title}”? You can undo this until the file changes again.`;
    if (window.confirm(message))
      await mutate(doc, `tasks/${encodeURIComponent(task.id)}`, "DELETE", {
        confirmChildren: true,
      });
  };
  const editForm = (conflicted = false) =>
    editing && (
      <form
        className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void saveEdit();
        }}
      >
        <input
          autoFocus
          aria-label="Edit task title"
          readOnly={disabled}
          className="field min-w-40 flex-1"
          value={editing.value}
          onChange={(event) =>
            setEditing({ ...editing, value: event.target.value })
          }
          onKeyDown={(event) => {
            if (event.key === "Escape") setEditing(undefined);
          }}
        />
        {!conflicted && (
          <Button
            size="sm"
            disabled={disabled || !editing.value.trim()}
            type="submit"
          >
            Save
          </Button>
        )}
        {conflicted && (
          <Button
            size="sm"
            type="button"
            variant="outline"
            onClick={() =>
              void navigator.clipboard
                .writeText(editing.value)
                .catch(data.report)
            }
          >
            Copy draft
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setEditing(undefined)}
        >
          Cancel
        </Button>
      </form>
    );
  const treeProps = {
    collapsed,
    setCollapsed,
    query,
    filter,
    view,
    disabled,
    matches,
    editing,
    editForm,
    beginEdit,
    add,
    moveRelative,
    deleteOne,
    mutate,
  };
  return (
    <div className="app-shell">
      <Sidebar
        workspace={workspace}
        sidebar={sidebar}
        setSidebar={setSidebar}
        selected={selected}
        setSelected={setSelected}
        filter={filter}
        setFilter={(value) => {
          setFilter(value);
          if (view === "raw") setView("list");
        }}
        theme={theme}
        setTheme={setTheme}
        focusSearch={focusSearch}
      />
      <div className="main-shell">
        <header className="topbar">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle sidebar"
            aria-expanded={sidebar}
            aria-controls="sidebar-nav"
            onClick={() => setSidebar(!sidebar)}
          >
            {sidebar ? <PanelLeftClose /> : <PanelLeftOpen />}
          </Button>
          <span className="text-muted-foreground">Workspace</span>
          <ChevronRight className="size-3 text-muted-foreground" />
          <span className="min-w-0 truncate">
            {selected === "all" ? "Overview" : title}
          </span>
          <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
            {workspace?.readonly && (
              <span className="status-badge">
                <LockKeyhole className="size-3" /> Read-only
              </span>
            )}
            <span
              className={cn(
                "size-1.5 rounded-full",
                connection === "ready"
                  ? "bg-primary"
                  : connection === "offline"
                    ? "bg-destructive"
                    : "bg-muted-foreground animate-pulse",
              )}
            />
            <span className="hidden sm:inline">
              {connection === "ready"
                ? data.live
                  ? "Live sync"
                  : "Polling · reconnecting"
                : connection === "offline"
                  ? "Disconnected"
                  : "Connecting"}
            </span>
          </div>
        </header>
        <main className="main-content" id="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span className="h-px w-6 bg-primary" /> A LITTLE MORE CLEAR
                SPACE
              </div>
              <h1>{title}</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {total
                  ? `${total - completed} open tasks. One thing at a time.`
                  : "A fresh page for what comes next."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={disabled || !docs.length}
                onClick={addSection}
              >
                <ListPlus /> Add section
              </Button>
              <Button disabled={disabled || !docs.length} onClick={() => add()}>
                <Plus /> Add task{" "}
                <kbd className="ml-2 hidden opacity-60 sm:inline">N</kbd>
              </Button>
            </div>
          </div>
          <div className="overview-card">
            <div className="flex items-center gap-3">
              <div className="progress-icon">
                <CheckCheck />
              </div>
              <div>
                <strong className="text-sm font-medium">
                  Making room for progress
                </strong>
                <p className="mt-1 text-xs text-muted-foreground">
                  {completed} of {total} tasks completed
                </p>
              </div>
            </div>
            <div className="flex min-w-32 items-center gap-4 sm:w-1/3">
              <progress
                aria-label="Completion progress"
                value={completed}
                max={total || 1}
              />
              <span className="text-sm font-medium tabular-nums">
                {percent}%
              </span>
            </div>
          </div>
          <div className="toolbar">
            <div className="view-tabs">
              <button
                className={cn(view === "list" && "selected")}
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <ListTodo className="size-4" /> List
              </button>
              <button
                className={cn(view === "board" && "selected")}
                aria-pressed={view === "board"}
                onClick={() => setView("board")}
              >
                <Columns3 className="size-4" /> Board
              </button>
              <button
                className={cn(view === "raw" && "selected")}
                aria-pressed={view === "raw"}
                onClick={() => setView("raw")}
              >
                <Code2 className="size-4" /> Markdown
              </button>
            </div>
            <div
              className="toolbar-controls"
              style={view === "raw" ? { display: "none" } : undefined}
            >
              <label className="search-field">
                <Search className="size-4 text-muted-foreground" />
                <input
                  ref={searchRef}
                  placeholder="Search tasks…"
                  aria-label="Search tasks"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query && (
                  <button
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </label>
              <select
                className="filter-select"
                aria-label="Filter tasks"
                value={filter}
                onChange={(event) => setFilter(event.target.value as Filter)}
              >
                <option value="all">All tasks</option>
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>
          {error && (
            <div role="alert" className="notice error">
              <AlertCircle className="size-4 shrink-0" />
              <p className="flex-1">
                {error.conflict ? "Edit conflict. " : ""}
                {error.message}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void refresh()}
              >
                Reload
              </Button>
              <button aria-label="Dismiss error" onClick={data.dismissError}>
                <X className="size-4" />
              </button>
            </div>
          )}
          {workspace?.warnings.map((warning) => (
            <p key={warning} className="notice">
              {warning}
            </p>
          ))}
          {workspace?.files
            .filter(
              (file) =>
                file.error && (selected === "all" || file.id === selected),
            )
            .map((file) => (
              <p key={file.id} role="alert" className="notice error">
                {file.path}: {file.error}
              </p>
            ))}
          {editing &&
            documents[editing.fileId]?.revision !== editing.revision && (
              <div className="notice flex-wrap">
                <p className="w-full">
                  The file changed while you were editing. Your draft is
                  preserved. Copy it, then choose the task again to reapply it.
                </p>
                {editForm(true)}
              </div>
            )}
          {creating && (
            <TaskComposer
              creating={creating}
              setCreating={setCreating}
              documents={documents}
              disabled={disabled}
              mutate={mutate}
            />
          )}
          {creatingSection && (
            <SectionComposer
              creating={creatingSection}
              setCreating={setCreatingSection}
              documents={documents}
              disabled={disabled}
              mutate={mutate}
              onCreated={sectionCreated}
            />
          )}
          <RawEditor
            documents={documents}
            selected={selected}
            active={view === "raw"}
            disabled={disabled}
            readonly={!!workspace?.readonly}
            onDirtyChange={setRawDirty}
            mutate={mutate}
            report={data.report}
          />
          <div hidden={view === "raw"}>
            <DndContext
              sensors={sensors}
              collisionDetection={collisionDetection}
              onDragEnd={(event) => void dragEnd(event)}
              accessibility={{
                screenReaderInstructions: {
                  draggable:
                    "Press Space to pick up a task. Use up and down arrows to reorder, left and right arrows for board columns. Press Space to drop or Escape to cancel. Task menus also provide move actions.",
                },
                announcements: {
                  onDragStart: ({ active }) =>
                    `Picked up ${(active.data.current as DragData).title}.`,
                  onDragOver: ({ over }) =>
                    over
                      ? `Move to ${(over.data.current as DragData).title}.`
                      : "Outside a valid destination.",
                  onDragEnd: ({ over }) =>
                    over
                      ? "Move requested. Waiting for the Markdown file to save."
                      : "Move canceled.",
                  onDragCancel: () => "Move canceled.",
                },
              }}
            >
              {loading ? (
                <div className="empty-state">
                  <RefreshCw className="animate-spin" />
                  <h2>Opening your workspace</h2>
                  <p>Reading the Markdown on your disk.</p>
                </div>
              ) : (
                docs.map((doc) => {
                  const visible = new Set<string>();
                  for (const task of doc.tasks.filter(matches)) {
                    visible.add(task.id);
                    let parent = task.parentId;
                    while (parent) {
                      visible.add(parent);
                      parent =
                        doc.tasks.find((t) => t.id === parent)?.parentId ??
                        null;
                    }
                  }
                  return (
                    <div className="document-group" key={doc.id}>
                      {selected === "all" && (
                        <button
                          className="document-label"
                          onClick={() => setSelected(doc.id)}
                        >
                          <FileText className="size-3.5" />
                          {doc.path}
                          <ArrowUpRight className="size-3" />
                        </button>
                      )}
                      {doc.warnings.map((warning) => (
                        <p key={warning} className="notice">
                          {warning}
                        </p>
                      ))}
                      <div className={view === "board" ? "board" : ""}>
                        {doc.sections
                          .filter(
                            (section) =>
                              view === "board" ||
                              (filter === "all" &&
                                !query &&
                                section.level > 0) ||
                              doc.tasks.some(
                                (task) =>
                                  task.sectionId === section.id &&
                                  visible.has(task.id),
                              ),
                          )
                          .map((section) => {
                            const roots = doc.tasks.filter(
                              (task) =>
                                task.sectionId === section.id && !task.parentId,
                            );
                            return (
                              <DroppableSection
                                key={section.id}
                                doc={doc}
                                section={section}
                                disabled={disabled}
                                board={view === "board"}
                              >
                                <div className="section-heading">
                                  <span className="section-dot" />
                                  <h2>{section.title}</h2>
                                  <span className="section-count">
                                    {
                                      doc.tasks.filter(
                                        (t) =>
                                          t.sectionId === section.id &&
                                          matches(t),
                                      ).length
                                    }
                                  </span>
                                  <Button
                                    disabled={disabled}
                                    variant="ghost"
                                    size="icon"
                                    className="ml-auto size-7 text-muted-foreground"
                                    aria-label={`Add task to ${section.title}`}
                                    onClick={() => add(doc, section.id)}
                                  >
                                    <Plus />
                                  </Button>
                                </div>
                                <ul>
                                  {roots.map((task) => (
                                    <TaskTree
                                      key={task.start}
                                      {...treeProps}
                                      doc={doc}
                                      task={task}
                                      visible={visible}
                                    />
                                  ))}
                                </ul>
                                {roots.length === 0 &&
                                  !query &&
                                  filter === "all" && (
                                    <button
                                      disabled={disabled}
                                      className="empty-section"
                                      onClick={() => add(doc, section.id)}
                                    >
                                      <Plus className="size-3.5" /> Add a task
                                      to this section
                                    </button>
                                  )}
                              </DroppableSection>
                            );
                          })}
                      </div>
                    </div>
                  );
                })
              )}
              {!loading && matched === 0 && (
                <div className="empty-state">
                  <div className="empty-icon">
                    {query ? <Search /> : <CheckCheck />}
                  </div>
                  <h2>
                    {query
                      ? "No matching tasks"
                      : filter === "pending" && total
                        ? "A little breathing room"
                        : "Start with one small thing"}
                  </h2>
                  <p>
                    {query
                      ? "Try a different search or change your filter."
                      : workspace?.files.length === 0
                        ? "Create a TODO.md file in your workspace. It will appear here when discovered."
                        : workspace?.readonly
                          ? "This workspace is read-only. Edit the Markdown file externally to add tasks."
                          : "Your next task is just a line of Markdown away."}
                  </p>
                  {!query && !workspace?.readonly && docs.length > 0 && (
                    <Button
                      variant="outline"
                      className="mt-5"
                      onClick={() => add()}
                    >
                      <Plus /> Add your first task
                    </Button>
                  )}
                </div>
              )}
            </DndContext>
          </div>
          {data.undo && (
            <div className="undo-bar" role="status">
              <Check className="size-4 text-primary" />
              <span>Saved to Markdown</span>
              <Button
                size="sm"
                variant="ghost"
                disabled={disabled}
                onClick={() => void data.undoLast()}
              >
                <Undo2 /> Undo
              </Button>
            </div>
          )}
        </main>
        <footer className="statusbar" role="status">
          <FileText className="size-3" />
          <span className="max-w-[50%] truncate">
            {selected === "all"
              ? `${workspace?.files.length ?? 0} Markdown files`
              : title}
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            {busy ? (
              <>
                <RefreshCw className="size-3 animate-spin" /> Saving to disk…
              </>
            ) : connection === "offline" ? (
              "Server unavailable"
            ) : connection === "loading" ? (
              "Opening workspace…"
            ) : rawDirty ||
              editing ||
              creating?.value ||
              creatingSection?.value ? (
              "Unsaved draft in this tab"
            ) : (
              <>
                <Check className="size-3" />{" "}
                {workspace?.readonly ? "Read-only" : "Changes saved to disk"}
              </>
            )}
          </span>
        </footer>
      </div>
    </div>
  );
}
