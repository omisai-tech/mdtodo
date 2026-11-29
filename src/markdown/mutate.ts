import type { Document, Task, Section } from "../shared/models";
import type {
  CreateInput,
  CreateSectionInput,
  PatchInput,
  MoveInput,
} from "../shared/schemas";
import { title as titleSchema } from "../shared/schemas";
import { AppError, unsafe } from "../shared/errors";
import { newlineOf, parseMarkdown } from "./parse";

export function getTask(doc: Document, id: string): Task {
  const task = doc.tasks.find((t) => t.id === id);
  if (!task)
    throw new AppError(
      404,
      "TASK_NOT_FOUND",
      "Task no longer exists in this revision.",
    );
  if (
    !/[ xX]/.test(doc.raw[task.checkbox] ?? "!") ||
    doc.raw[task.checkbox - 1] !== "[" ||
    doc.raw[task.checkbox + 1] !== "]"
  )
    unsafe("Task source range is no longer valid.");
  return task;
}
function getSection(doc: Document, id?: string): Section {
  const section = id ? doc.sections.find((s) => s.id === id) : doc.sections[0];
  if (!section)
    throw new AppError(
      404,
      "SECTION_NOT_FOUND",
      "Section no longer exists in this revision.",
    );
  return section;
}
function splice(raw: string, start: number, end: number, text: string): string {
  return raw.slice(0, start) + text + raw.slice(end);
}
function requireStructural(task: Task): void {
  if (!task.structural)
    unsafe(
      "This task's indentation or container is ambiguous. Edit it in Markdown view.",
    );
}
function insertBlock(
  raw: string,
  at: number,
  block: string,
  eol: string,
  separated: boolean,
): string {
  const before = raw.slice(0, at);
  const after = raw.slice(at);
  let prefix = before && !before.endsWith("\n") ? eol : "";
  if (separated && before && !(before + prefix).endsWith(eol + eol))
    prefix += eol;
  let suffix = after && !block.endsWith("\n") ? eol : "";
  if (
    separated &&
    after &&
    !(block + suffix).endsWith(eol + eol) &&
    !after.startsWith(eol)
  )
    suffix += eol;
  return before + prefix + block + suffix + after;
}
function validateStructure(
  before: Document,
  raw: string,
  expectedTasks: number,
): string {
  const after = parseMarkdown(raw);
  if (
    after.tasks.length !== expectedTasks ||
    after.sections.length !== before.sections.length
  )
    unsafe(
      "The edit would change Markdown structure unexpectedly. Use Markdown view to resolve it.",
    );
  return raw;
}

export function editTask(
  doc: Document,
  id: string,
  input: Pick<PatchInput, "title" | "completed">,
): string {
  const task = getTask(doc, id);
  let raw = doc.raw;
  if (input.title !== undefined)
    raw = splice(
      raw,
      task.titleStart,
      task.titleEnd,
      titleSchema.parse(input.title),
    );
  if (input.completed !== undefined && input.completed !== task.completed)
    raw = splice(
      raw,
      task.checkbox,
      task.checkbox + 1,
      input.completed ? "x" : " ",
    );
  return validateStructure(doc, raw, doc.tasks.length);
}

export function createTask(
  doc: Document,
  input: Pick<CreateInput, "title" | "parentId" | "sectionId">,
): string {
  const title = titleSchema.parse(input.title);
  const eol = newlineOf(doc.raw);
  let raw: string;
  if (input.parentId) {
    const parent = getTask(doc, input.parentId);
    requireStructural(parent);
    if (input.sectionId && input.sectionId !== parent.sectionId)
      unsafe("A subtask must belong to its parent's section.");
    const indent = " ".repeat(parent.contentIndent);
    raw = insertBlock(
      doc.raw,
      parent.end,
      `${indent}- [ ] ${title}${eol}`,
      eol,
      false,
    );
    const parsed = parseMarkdown(raw);
    const insertionStart =
      parent.end +
      (doc.raw.slice(0, parent.end).endsWith("\n") ? 0 : eol.length);
    const added = parsed.tasks.find(
      (t) =>
        t.start === insertionStart &&
        t.title === title &&
        t.depth === parent.depth + 1 &&
        parsed.tasks.find((candidate) => candidate.id === t.parentId)?.start ===
          parent.start,
    );
    if (!added)
      unsafe(
        "Cannot safely append a subtask to this block. Use Markdown view.",
      );
  } else {
    const section = getSection(doc, input.sectionId);
    // Insert before existing content, after frontmatter / heading, with a block
    // boundary so fenced code, tables and indented continuations stay intact.
    raw = insertBlock(
      doc.raw,
      section.contentStart,
      `- [ ] ${title}${eol}`,
      eol,
      true,
    );
  }
  return validateStructure(doc, raw, doc.tasks.length + 1);
}

export function createSection(
  doc: Document,
  input: Pick<CreateSectionInput, "title">,
): string {
  const title = titleSchema.parse(input.title);
  const level = doc.sections.at(-1)?.level || 2;
  const eol = newlineOf(doc.raw);
  // Section names are plain text, including Markdown punctuation and entities.
  const escapedTitle = title.replace(/[\\`*_[\]<>#~&]/g, "\\$&");
  const raw = insertBlock(
    doc.raw,
    doc.raw.length,
    `${"#".repeat(level)} ${escapedTitle}${eol}`,
    eol,
    true,
  );
  const after = parseMarkdown(raw);
  const added = after.sections.at(-1)!;
  if (
    after.sections.length !== doc.sections.length + 1 ||
    after.tasks.length !== doc.tasks.length ||
    added.start < doc.raw.length ||
    added.title !== title ||
    after.tasks.some((task, index) => {
      const original = doc.tasks[index]!;
      const end =
        original.end === doc.raw.length && !doc.raw.endsWith("\n")
          ? original.end + eol.length
          : original.end;
      return (
        task.start !== original.start ||
        task.end !== end ||
        task.depth !== original.depth
      );
    })
  )
    unsafe(
      "Cannot safely append a section to this Markdown. Check for unclosed code or HTML blocks in Markdown view.",
    );
  return raw;
}

export function deleteTask(
  doc: Document,
  id: string,
  confirmChildren = false,
): string {
  const task = getTask(doc, id);
  requireStructural(task);
  if ((task.children.length || task.hasContent) && !confirmChildren)
    throw new AppError(
      422,
      "CONFIRM_DELETE",
      "This task includes subtasks or continuation content. Confirm deleting the entire block.",
    );
  const removed = doc.tasks.filter(
    (t) => t.start >= task.start && t.end <= task.end,
  ).length;
  return validateStructure(
    doc,
    splice(doc.raw, task.start, task.end, ""),
    doc.tasks.length - removed,
  );
}

export function moveTask(
  doc: Document,
  input: Omit<MoveInput, "expectedRevision">,
): string {
  const task = getTask(doc, input.taskId);
  requireStructural(task);
  const section = getSection(doc, input.sectionId);
  if (input.beforeTaskId && input.afterTaskId)
    unsafe("Choose one destination anchor.");
  const anchorId = input.beforeTaskId ?? input.afterTaskId;
  const anchor = anchorId ? getTask(doc, anchorId) : undefined;
  if (anchor) requireStructural(anchor);
  if (anchor?.id === task.id) return doc.raw;
  if (anchor && anchor.start >= task.start && anchor.start < task.end)
    unsafe("Cannot move a task into its own subtree.");
  if (anchor && anchor.sectionId !== section.id)
    unsafe("Target task is in a different section.");
  if (
    anchor &&
    (anchor.parentId !== task.parentId || anchor.indent !== task.indent)
  )
    unsafe("Reorder siblings only. Nested tasks retain their parent.");
  if (task.parentId && section.id !== task.sectionId)
    unsafe("Move the parent to carry its subtasks to another section.");
  if (task.parentId && !anchor)
    unsafe("Use a sibling target when reordering subtasks.");
  const at = anchor
    ? input.afterTaskId
      ? anchor.end
      : anchor.start
    : section.contentStart;
  if (at >= task.start && at <= task.end) return doc.raw;
  const block = doc.raw.slice(task.start, task.end);
  const without = splice(doc.raw, task.start, task.end, "");
  const adjusted = at > task.start ? at - (task.end - task.start) : at;
  const raw = insertBlock(
    without,
    adjusted,
    block,
    newlineOf(doc.raw),
    !anchor,
  );
  const result = validateStructure(doc, raw, doc.tasks.length);
  const parsed = parseMarkdown(result);
  // Reject list-marker combinations that accidentally change task ancestry.
  const oldDepths = doc.tasks
    .map((t) => t.depth)
    .sort()
    .join(",");
  if (
    parsed.tasks
      .map((t) => t.depth)
      .sort()
      .join(",") !== oldDepths
  )
    unsafe("The move would change task nesting. Use Markdown view.");
  return result;
}
