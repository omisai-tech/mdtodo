# Working on MDTodo

## Architecture

- `src/markdown`: pure remark parser and targeted text mutations. No AST serialization.
- `src/server`: workspace registry, per-file write queues, atomic replacement, HTTP API and SSE.
- `src/shared`: JSON models and request validation schemas shared with the browser.
- `src/client`: React UI; shadcn/ui components live in `components/ui`.
- `src/cli.ts`: CLI validation and lifecycle. `scripts`: build and smoke verification.

Use strict TypeScript, small functions, explicit errors and ordinary modules. Avoid unnecessary dependencies. Runtime code must remain offline and must not depend on external assets or processes except explicitly opening the user's browser.

## Commands and validation

Use Bun 1.4.5: `bun install --frozen-lockfile`, `bun run dev`, `bun run typecheck`, `bun test`, `bun run build`, `bun run smoke`, `bun run test:browser`, `bun run build:all`.
Run relevant Bun tests and the type checker after each phase. Add preservation tests for changes to the Markdown engine, integration tests for security and concurrency changes, and browser smoke tests for primary user flows. Never claim a cross-compiled binary has been executed on its target without doing so.

## Markdown preservation

Read the latest file, compare its SHA-256 revision, verify source ranges and patch the smallest safe range. Never serialize a whole AST to make a task edit. Preserve unrelated bytes, newlines, indentation, list markers and unknown content. Moving/deleting parents includes their entire associated block. Reject ambiguous structural edits. All writes use the per-file queue and revision recheck. Undo must never overwrite later edits.

## Updating TODO.md

Agents should edit standard GFM checkboxes and headings directly. Mark a phase complete only after its checks pass. Do not add IDs, hidden metadata, proprietary task syntax or generated dates. Preserve unrelated tasks and prose. Keep remaining environment constraints explicitly unchecked. Prefer small edits and reread before saving if another writer may be active.
