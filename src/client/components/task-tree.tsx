import type { ReactNode, Dispatch, SetStateAction } from "react";
import {
  ChevronRight,
  ChevronDown,
  MoreHorizontal,
  Pencil,
  CornerDownRight,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  Trash2,
} from "lucide-react";
import type { Document, Task } from "../../shared/models";
import type { EditDraft, Filter } from "../types";
import type { useWorkspace } from "../hooks/use-workspace";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";
import { DraggableTask } from "./drag";
import { cn } from "../lib/utils";
interface Props {
  doc: Document;
  task: Task;
  visible: Set<string>;
  collapsed: Set<string>;
  setCollapsed: Dispatch<SetStateAction<Set<string>>>;
  query: string;
  filter: Filter;
  view: "list" | "board" | "raw";
  disabled: boolean;
  matches: (task: Task) => boolean;
  editing?: EditDraft;
  editForm: () => ReactNode;
  beginEdit: (doc: Document, task: Task) => void;
  add: (doc: Document, sectionId: string, parentId: string) => void;
  moveRelative: (doc: Document, task: Task, direction: number) => void;
  deleteOne: (doc: Document, task: Task) => Promise<void>;
  mutate: ReturnType<typeof useWorkspace>["mutate"];
}
export function TaskTree(props: Props) {
  const {
    doc,
    task,
    visible,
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
  } = props;
  if (!visible.has(task.id)) return null;
  const children = task.children
    .map((id) => doc.tasks.find((t) => t.id === id)!)
    .filter(Boolean);
  const key = `${doc.id}:${task.start}`;
  const closed = collapsed.has(key) && !query && filter === "all";
  return (
    <DraggableTask
      key={task.start}
      doc={doc}
      task={task}
      disabled={disabled}
      card={view === "board" && !task.parentId}
    >
      {(handle) => (
        <>
          <div className={cn("task-row group", !matches(task) && "opacity-65")}>
            {handle}
            {children.length > 0 ? (
              <button
                className="collapse-control"
                aria-label={`${closed ? "Expand" : "Collapse"} ${task.title}`}
                aria-expanded={!closed}
                onClick={() =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    next.has(key) ? next.delete(key) : next.add(key);
                    return next;
                  })
                }
              >
                {closed ? <ChevronRight /> : <ChevronDown />}
              </button>
            ) : (
              <span className="w-5 shrink-0" />
            )}
            <Checkbox
              aria-label={`${task.completed ? "Uncomplete" : "Complete"} ${task.title}`}
              checked={task.completed}
              disabled={disabled}
              onCheckedChange={(checked) =>
                void mutate(
                  doc,
                  `tasks/${encodeURIComponent(task.id)}`,
                  "PATCH",
                  { completed: checked === true },
                )
              }
            />
            {editing?.taskId === task.id && editing.fileId === doc.id ? (
              editForm()
            ) : (
              <button
                className={cn(
                  "task-title",
                  task.completed && "text-muted-foreground line-through",
                )}
                disabled={disabled}
                onClick={() => beginEdit(doc, task)}
                title="Edit title"
              >
                {task.title || "Untitled task"}
              </button>
            )}
            {children.length > 0 && (
              <span className="shrink-0 text-xs text-muted-foreground">
                {children.filter((t) => t.completed).length}/{children.length}
              </span>
            )}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 text-muted-foreground"
                  aria-label={`Actions for ${task.title}`}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={disabled}
                  onSelect={() => beginEdit(doc, task)}
                >
                  <Pencil /> Edit title
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={disabled || !task.structural}
                  onSelect={() => add(doc, task.sectionId, task.id)}
                >
                  <CornerDownRight /> Add subtask
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={
                    disabled ||
                    !task.structural ||
                    !doc.tasks.some(
                      (t) =>
                        t.parentId === task.parentId &&
                        t.sectionId === task.sectionId &&
                        t.start < task.start,
                    )
                  }
                  onSelect={() => moveRelative(doc, task, -1)}
                >
                  <ArrowUp /> Move up
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={
                    disabled ||
                    !task.structural ||
                    !doc.tasks.some(
                      (t) =>
                        t.parentId === task.parentId &&
                        t.sectionId === task.sectionId &&
                        t.start > task.start,
                    )
                  }
                  onSelect={() => moveRelative(doc, task, 1)}
                >
                  <ArrowDown /> Move down
                </DropdownMenuItem>
                {!task.parentId &&
                  doc.sections
                    .filter((section) => section.id !== task.sectionId)
                    .map((section) => (
                      <DropdownMenuItem
                        key={section.id}
                        disabled={disabled || !task.structural}
                        onSelect={() =>
                          void mutate(doc, "move", "POST", {
                            taskId: task.id,
                            sectionId: section.id,
                          })
                        }
                      >
                        <ArrowUpRight /> Move to {section.title}
                      </DropdownMenuItem>
                    ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive"
                  disabled={disabled || !task.structural}
                  onSelect={() => void deleteOne(doc, task)}
                >
                  <Trash2 /> Delete task
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          {!closed && children.length > 0 && (
            <ul className="nested-tasks">
              {children.map((child) => (
                <TaskTree key={child.start} {...props} task={child} />
              ))}
            </ul>
          )}
        </>
      )}
    </DraggableTask>
  );
}
