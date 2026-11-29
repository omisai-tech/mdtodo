import { describe, expect, test } from "bun:test";
import { parseMarkdown, revisionOf } from "../src/markdown/parse";
import {
  createTask,
  createSection,
  deleteTask,
  editTask,
  moveTask,
} from "../src/markdown/mutate";

const fixture = await Bun.file(
  new URL("./fixtures/mixed.md", import.meta.url),
).text();
const lfFixture = fixture.replaceAll("\r\n", "\n");
const crlfFixture = lfFixture.replaceAll("\n", "\r\n");
describe("Markdown parser", () => {
  test("GFM, frontmatter, nested tasks, heading levels, Unicode and duplicates", () => {
    const doc = parseMarkdown(fixture);
    expect(doc.tasks).toHaveLength(10);
    expect(doc.sections.map((s) => s.title)).toEqual([
      "Unsectioned",
      "Inbox",
      "Later",
    ]);
    expect(doc.tasks.filter((t) => t.title === "Duplicate")).toHaveLength(2);
    expect(new Set(doc.tasks.map((t) => t.id)).size).toBe(doc.tasks.length);
    expect(doc.tasks.find((t) => t.title === "Third level")?.depth).toBe(3);
    expect(doc.tasks.find((t) => t.title === "Child α")?.children).toHaveLength(
      1,
    );
    expect(doc.raw).toBe(fixture);
  });
  for (const raw of [
    "",
    "a paragraph",
    "- [ ] Task",
    "- [x] Task\n",
    "+ [X] 日本語\r\n",
    "1) [ ] Ordered\n",
    "\uFEFF- [ ] BOM\n",
  ]) {
    test(`handles ${JSON.stringify(raw)}`, () => {
      const doc = parseMarkdown(raw);
      expect(doc.revision).toBe(revisionOf(raw));
      expect(doc.raw).toBe(raw);
    });
  }
  test("ignores fenced, inline and HTML checkboxes", () => {
    expect(
      parseMarkdown(
        "~~~\n- [ ] fake\n~~~\n\n`- [ ] fake`\n\n<!--\n- [ ] fake\n-->\n",
      ).tasks,
    ).toHaveLength(0);
  });
});

describe("targeted mutations", () => {
  test("appends sections without changing existing bytes or task structure", () => {
    for (const raw of [
      "",
      lfFixture,
      crlfFixture,
      "# Tasks",
      "- [ ] Parent\n  - [x] Child",
      "---\ntitle: Keep this\n---\n",
      "\uFEFF+++\r\ntitle = 'Keep this'\r\n+++\r\n",
      "## Tasks\r\n\r\n```\r\n- [ ] fake\r\n```",
      "Tasks\n=====\n\nParagraph without a final newline",
    ]) {
      const doc = parseMarkdown(raw);
      const result = createSection(doc, { title: "Later 日本語" });
      const next = parseMarkdown(result);
      const added = next.sections.at(-1)!;
      const level = doc.sections.at(-1)!.level || 2;
      expect(result.slice(0, raw.length)).toBe(raw);
      expect(next.sections).toHaveLength(doc.sections.length + 1);
      expect(
        next.tasks.map((task) => [task.title, task.depth, task.completed]),
      ).toEqual(
        doc.tasks.map((task) => [task.title, task.depth, task.completed]),
      );
      expect(added.title).toBe("Later 日本語");
      expect(added.level).toBe(level);
      expect(
        result.endsWith(
          `${"#".repeat(level)} Later 日本語${raw.includes("\r\n") ? "\r\n" : "\n"}`,
        ),
      ).toBe(true);
      const withTask = parseMarkdown(
        createTask(next, { title: "First in section", sectionId: added.id }),
      );
      expect(withTask.tasks.at(-1)?.sectionId).toBe(
        withTask.sections.at(-1)!.id,
      );
      expect(withTask.tasks.at(-1)?.depth).toBe(0);
      expect(withTask.raw.slice(0, raw.length)).toBe(raw);
    }
  });
  test("section names preserve literal Markdown punctuation and duplicate titles", () => {
    const title =
      "**Next** [link](https://example.test) <b> &amp; `code` ~~done~~ \\ #";
    const first = parseMarkdown(createSection(parseMarkdown(""), { title }));
    const second = parseMarkdown(createSection(first, { title }));
    expect(second.sections.slice(1).map((section) => section.title)).toEqual([
      title,
      title,
    ]);
    expect(new Set(second.sections.map((section) => section.id)).size).toBe(3);
  });
  test("rejects section insertion inside unclosed Markdown containers", () => {
    for (const raw of [
      "# Tasks\n\n```\ncode",
      "~~~\ncode\n",
      "<!-- open comment",
      "<script>\nunfinished",
    ]) {
      expect(() =>
        createSection(parseMarkdown(raw), { title: "Later" }),
      ).toThrow("Cannot safely append a section");
    }
  });
  test("rejects empty, multiline and invalid Unicode section names", () => {
    for (const title of [
      " ",
      "Next\n# Injected",
      "Next\rInjected",
      "\u0000",
      "\ud800",
      "a".repeat(2001),
    ])
      expect(() => createSection(parseMarkdown(""), { title })).toThrow();
  });
  test("completion changes exactly one byte, including CRLF and uppercase", () => {
    for (const raw of [
      lfFixture,
      crlfFixture,
      "- [X] Last line",
    ]) {
      const doc = parseMarkdown(raw);
      for (const task of doc.tasks) {
        const next = editTask(doc, task.id, { completed: !task.completed });
        expect(next.slice(0, task.checkbox)).toBe(raw.slice(0, task.checkbox));
        expect(next.slice(task.checkbox + 1)).toBe(
          raw.slice(task.checkbox + 1),
        );
        expect(next.length).toBe(raw.length);
      }
    }
  });
  for (const [label, eol, raw] of [
    ["LF", "\n", lfFixture],
    ["CRLF", "\r\n", crlfFixture],
  ] as const) {
    test(`title edit preserves formatting outside title, indentation, children and trailing spaces (${label})`, () => {
      const doc = parseMarkdown(raw);
      const task = doc.tasks.find((t) => t.title === "Parent **task**")!;
      expect(editTask(doc, task.id, { title: "New **title**" })).toBe(
        raw.replace("Parent **task**", "New **title**"),
      );
      const done = doc.tasks.find((t) => t.title === "Already done")!;
      const result = editTask(doc, done.id, { title: "Done" });
      expect(result).toBe(raw.replace("Already done", "Done"));
      expect(result).toContain(`* [X] Done  ${eol}`);
    });
  }
  test("parent completion does not complete children", () => {
    const doc = parseMarkdown(fixture);
    const parent = doc.tasks.find((t) => t.title === "Parent **task**")!;
    expect(
      parseMarkdown(editTask(doc, parent.id, { completed: true })).tasks.find(
        (t) => t.title === "Child α",
      )?.completed,
    ).toBe(false);
  });
  test("creates top-level tasks in empty files, sections and before code blocks", () => {
    for (const raw of [
      "",
      "# Tasks",
      "# Tasks\r\n\r\n```\r\n- [ ] fake\r\n```",
      "---\na: true\n---\n",
    ]) {
      const doc = parseMarkdown(raw);
      const result = createTask(doc, {
        title: "New 日本語",
        sectionId: doc.sections.at(-1)!.id,
      });
      expect(parseMarkdown(result).tasks.map((t) => t.title)).toEqual([
        "New 日本語",
      ]);
      const at = doc.sections.at(-1)!.contentStart;
      expect(result.startsWith(raw.slice(0, at))).toBe(true);
      expect(result.endsWith(raw.slice(at))).toBe(true);
    }
  });
  test("creates nested subtasks without changing existing content", () => {
    const doc = parseMarkdown(fixture);
    const parent = doc.tasks.find((t) => t.title === "Parent **task**")!;
    const next = parseMarkdown(
      createTask(doc, { parentId: parent.id, title: "Another child" }),
    );
    expect(next.tasks.find((t) => t.title === "Another child")?.depth).toBe(1);
    expect(next.raw.slice(0, parent.end)).toBe(fixture.slice(0, parent.end));
  });
  test("deletes whole parent blocks with confirmation, preserves other bytes", () => {
    const doc = parseMarkdown(fixture);
    const parent = doc.tasks.find((t) => t.title === "Parent **task**")!;
    expect(() => deleteTask(doc, parent.id)).toThrow("Confirm");
    expect(deleteTask(doc, parent.id, true)).toBe(
      fixture.slice(0, parent.start) + fixture.slice(parent.end),
    );
  });
  test("moves parent with all nested content across sections without toggling", () => {
    const doc = parseMarkdown(fixture);
    const parent = doc.tasks.find((t) => t.title === "Parent **task**")!;
    const next = parseMarkdown(
      moveTask(doc, { taskId: parent.id, sectionId: doc.sections[2]!.id }),
    );
    const moved = next.tasks.find((t) => t.title === parent.title)!;
    expect(next.raw.slice(moved.start, moved.end)).toBe(
      doc.raw.slice(parent.start, parent.end),
    );
    expect(next.sections.find((s) => s.id === moved.sectionId)?.title).toBe(
      "Later",
    );
    expect(moved.completed).toBe(false);
    expect(next.raw).toContain("| keep | [ ] |");
  });
  test("reorders duplicate titles by source identity", () => {
    const doc = parseMarkdown("- [ ] Same\n- [x] Same");
    const next = moveTask(doc, {
      taskId: doc.tasks[1]!.id,
      beforeTaskId: doc.tasks[0]!.id,
      sectionId: doc.sections[0]!.id,
    });
    expect(next).toBe("- [x] Same\n- [ ] Same\n");
  });
  test("rejects invalid IDs, injected newlines and ambiguous reparenting", () => {
    const doc = parseMarkdown(fixture);
    expect(() => editTask(doc, "missing", { completed: true })).toThrow();
    expect(() => createTask(doc, { title: "a\n- [ ] injected" })).toThrow();
    const nested = doc.tasks.find((t) => t.title === "Child α")!;
    expect(() =>
      moveTask(doc, { taskId: nested.id, sectionId: doc.sections[2]!.id }),
    ).toThrow();
  });
  test("task nested under regular list is visible but not structurally editable", () => {
    const doc = parseMarkdown("- Note\n  - [ ] Task\n");
    expect(doc.tasks[0]?.structural).toBe(false);
    expect(() => deleteTask(doc, doc.tasks[0]!.id)).toThrow();
    expect(editTask(doc, doc.tasks[0]!.id, { completed: true })).toContain(
      "[x]",
    );
  });
});

for (const [filename, count] of [
  ["empty.md", 0],
  ["basic.md", 4],
  ["crlf.md", 2],
  ["no-final-newline.md", 1],
] as const) {
  test(`byte-preserving fixture ${filename}`, async () => {
    const raw = await Bun.file(
      new URL(`./fixtures/${filename}`, import.meta.url),
    ).text();
    const doc = parseMarkdown(raw);
    expect(doc.tasks).toHaveLength(count);
    for (const task of doc.tasks) {
      const result = editTask(doc, task.id, { completed: !task.completed });
      const original = Buffer.from(raw);
      const changed = Buffer.from(result);
      expect(changed.length).toBe(original.length);
      expect(
        changed.filter((byte, index) => byte !== original[index]),
      ).toHaveLength(1);
    }
  });
}
