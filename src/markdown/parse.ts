import { createHash } from "node:crypto";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Root, RootContent, ListItem, Nodes } from "mdast";
import type { Document, Task, Section } from "../shared/models";

const parser = unified().use(remarkParse).use(remarkGfm);
export const revisionOf = (raw: string | Uint8Array): string =>
  createHash("sha256").update(raw).digest("hex");
export const lineStart = (raw: string, at: number): number =>
  raw.lastIndexOf("\n", at - 1) + 1;
export function lineEnd(raw: string, at: number): number {
  const end = raw.indexOf("\n", at);
  return end < 0 ? raw.length : end + 1;
}
export const newlineOf = (raw: string): string =>
  raw.includes("\r\n") ? "\r\n" : "\n";

function frontmatterEnd(raw: string): number {
  const match = /^(?:\uFEFF)?(---|\+\+\+)[ \t]*\r?\n/.exec(raw);
  if (!match) return 0;
  const delimiter =
    match[1] === "---" ? /^(?:---|\.\.\.)[ \t]*\r?$/m : /^\+\+\+[ \t]*\r?$/m;
  const close = delimiter.exec(raw.slice(match[0].length));
  return close ? lineEnd(raw, match[0].length + close.index) : 0;
}
function plain(node: Nodes): string {
  if ("value" in node) return node.value;
  if ("children" in node)
    return node.children.map((child) => plain(child as Nodes)).join("");
  if ("alt" in node) return node.alt ?? "";
  return "";
}

export function parseMarkdown(raw: string, id = "", path = ""): Document {
  const revision = revisionOf(raw);
  const prefix = revision.slice(0, 16);
  const frontEnd = frontmatterEnd(raw);
  const masked =
    raw.slice(0, frontEnd).replace(/[^\r\n]/g, " ") + raw.slice(frontEnd);
  const tree = parser.parse(masked) as Root;
  const sections: Section[] = [
    {
      id: `${prefix}:s0`,
      title: "Unsectioned",
      level: 0,
      start: 0,
      contentStart: frontEnd,
      end: raw.length,
    },
  ];
  for (const node of tree.children) {
    if (node.type !== "heading") continue;
    const start = node.position!.start.offset!;
    sections[sections.length - 1]!.end = lineStart(raw, start);
    sections.push({
      id: `${prefix}:s${start}`,
      title: plain(node),
      level: node.depth,
      start,
      contentStart: lineEnd(raw, node.position!.end.offset!),
      end: raw.length,
    });
  }
  // The first heading can start at zero; section IDs must still be distinct.
  sections[0]!.id = `${prefix}:intro`;
  const tasks: Task[] = [];
  const warnings: string[] = [];
  function visit(
    node: Root | RootContent,
    parent: Task | null,
    depth: number,
    blocked: boolean,
  ): void {
    let nextParent = parent;
    let nextDepth = depth;
    let nextBlocked = blocked || node.type === "blockquote";
    if (node.type === "listItem") {
      const item = node as ListItem;
      nextBlocked ||= item.checked == null;
      if (typeof item.checked === "boolean") {
        const start = item.position!.start.offset!;
        const firstEnd = lineEnd(raw, start);
        const firstLine = raw.slice(start, firstEnd).replace(/\r?\n$/, "");
        const match = /^([-+*]|\d+[.)])([ \t]+)\[([ xX])\]([ \t]*)(.*)$/.exec(
          firstLine,
        );
        if (match) {
          const blockStart = lineStart(raw, start);
          const indent = raw.slice(blockStart, start);
          const checkbox = start + match[1]!.length + match[2]!.length + 1;
          const titleStart = checkbox + 2 + match[4]!.length;
          const titleEnd = start + firstLine.trimEnd().length;
          const end = lineEnd(
            raw,
            Math.max(start, item.position!.end.offset! - 1),
          );
          const section =
            sections.find((s) => start >= s.contentStart && start < s.end) ??
            sections[0]!;
          const task: Task = {
            id: `${prefix}:t${start}`,
            title: raw.slice(titleStart, Math.max(titleStart, titleEnd)),
            completed: item.checked,
            sectionId: parent?.sectionId ?? section.id,
            parentId: parent?.id ?? null,
            depth,
            children: [],
            start: blockStart,
            end,
            checkbox,
            titleStart,
            titleEnd: Math.max(titleStart, titleEnd),
            indent,
            marker: match[1]!,
            contentIndent: indent.length + match[1]!.length + match[2]!.length,
            structural: !blocked && /^[ ]*$/.test(indent),
            hasContent: end > firstEnd,
          };
          tasks.push(task);
          parent?.children.push(task.id);
          nextParent = task;
          nextDepth++;
        }
      }
    }
    if ("children" in node)
      for (const child of node.children)
        visit(child as RootContent, nextParent, nextDepth, nextBlocked);
  }
  visit(tree, null, 0, false);
  if (tasks.some((task) => !task.structural))
    warnings.push(
      "Some tasks have complex list or quote nesting. Checkbox and title edits are available; structural edits require the Markdown view.",
    );
  return { id, path, revision, raw, tasks, sections, warnings };
}
