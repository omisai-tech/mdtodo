import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TaskTree } from "../src/client/components/task-tree";
import { parseMarkdown } from "../src/markdown/parse";

test("task titles containing HTML are escaped, including nested task rows", () => {
  const doc = parseMarkdown(
    '- [ ] <img src=x onerror="alert(1)">\n  - [x] Child\n',
    "file",
    "TODO.md",
  );
  const html = renderToStaticMarkup(
    <ul>
      <TaskTree
        doc={doc}
        task={doc.tasks[0]!}
        visible={new Set(doc.tasks.map((task) => task.id))}
        collapsed={new Set()}
        setCollapsed={() => {}}
        query=""
        filter="all"
        view="list"
        disabled
        matches={() => true}
        editForm={() => null}
        beginEdit={() => {}}
        add={() => {}}
        moveRelative={() => {}}
        deleteOne={async () => {}}
        mutate={async () => undefined}
      />
    </ul>,
  );
  expect(html).not.toContain('<img src="x"');
  expect(html).toContain("&lt;img");
  expect(html).toContain("Child");
  expect(html).toContain('role="checkbox"');
  expect(html).toContain('aria-checked="true"');
});
