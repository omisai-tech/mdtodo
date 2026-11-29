import { expect, test } from "bun:test";
import { parseMarkdown } from "../src/markdown/parse";
import { moveTask, editTask, createTask } from "../src/markdown/mutate";
import { compatible } from "../src/client/components/drag";

test("moves first root to last position using after anchor", () => {
  const doc = parseMarkdown("- [ ] A\n- [ ] B\n- [x] C\n");
  const result = moveTask(doc, {
    taskId: doc.tasks[0]!.id,
    afterTaskId: doc.tasks[2]!.id,
    sectionId: doc.sections[0]!.id,
  });
  expect(result).toBe("- [ ] B\n- [x] C\n- [ ] A\n");
});
test("nested sibling reordering preserves the entire subtree and continuation", () => {
  const raw =
    "- [ ] Parent\n  - [ ] A\n    - [X] Grandchild\n    Continuation\n  - [ ] B\n- [ ] Other\n";
  const doc = parseMarkdown(raw);
  const first = doc.tasks.find((t) => t.title === "A")!;
  const last = doc.tasks.find((t) => t.title === "B")!;
  const result = moveTask(doc, {
    taskId: first.id,
    afterTaskId: last.id,
    sectionId: first.sectionId,
  });
  expect(result).toBe(
    "- [ ] Parent\n  - [ ] B\n  - [ ] A\n    - [X] Grandchild\n    Continuation\n- [ ] Other\n",
  );
});
test("idempotent completion preserves uppercase markers", () => {
  const doc = parseMarkdown("+ [X] Done\r\n");
  expect(editTask(doc, doc.tasks[0]!.id, { completed: true })).toBe(doc.raw);
});
test("initial horizontal rule is not an unterminated frontmatter block", () => {
  expect(parseMarkdown("---\n\n- [ ] Visible\n").tasks).toHaveLength(1);
});
test("can add tasks before an unclosed fence without interpreting the fence contents", () => {
  const raw = "# Work\n\n```md\n- [ ] Fake\n";
  const doc = parseMarkdown(raw);
  const next = createTask(doc, {
    title: "Real",
    sectionId: doc.sections[1]!.id,
  });
  expect(parseMarkdown(next).tasks.map((t) => t.title)).toEqual(["Real"]);
  expect(next).toEndWith("```md\n- [ ] Fake\n");
});
test("drag targets restrict movement to the same file and valid ancestry", () => {
  const root = {
    kind: "task" as const,
    fileId: "a",
    revision: "r",
    sectionId: "s",
    parentId: null,
    title: "Task",
  };
  expect(compatible(root, { ...root, fileId: "b" })).toBe(false);
  expect(
    compatible(root, { ...root, kind: "section", sectionId: "elsewhere" }),
  ).toBe(true);
  expect(
    compatible({ ...root, parentId: "p" }, { ...root, kind: "section" }),
  ).toBe(false);
  expect(
    compatible({ ...root, parentId: "p" }, { ...root, parentId: "p" }),
  ).toBe(true);
});
