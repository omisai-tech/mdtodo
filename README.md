# mdtodo

Your tasks. Your Markdown. Always local.

mdtodo is a local-first task manager for ordinary GitHub Flavored Markdown files.
A single executable starts a loopback HTTP server and serves a React application
with all assets embedded. The Markdown files are the only task store. There are
no accounts, databases, telemetry, cloud services, CDN assets or runtime downloads.

## What it does

- Create, edit, complete, delete and reorder tasks, including nested subtasks.
- Create sections as Markdown headings and add tasks beneath them in list and
  Kanban views. Move a parent and its entire nested block together. Completion
  does not cascade to children.
- Search titles, filter pending/completed tasks, and show counts and progress.
- Discover case-insensitive `TODO.md` filenames recursively in a workspace.
- Edit the actual Markdown in a raw editor with save, cancel, copy and conflict
  handling. Unsaved drafts survive external edits and switching views/files.
- Synchronize external editor/agent changes through directory watching and SSE.
- Undo the latest UI mutation if its resulting revision is still current.
- Use keyboard controls, responsive layouts, and light, dark or system themes
  with a saved Sage, Slate, Ocean, Violet or Sand style shared across modes.

## Current verification status

This repository was implemented in a restricted Linux x64 workspace with Bun
1.4.5. Type checking, Bun unit/integration tests, native filesystem watcher tests,
the Linux x64 build, HTTP smoke tests and Playwright browser workflows were run.
The executable check reads HTML, JS and CSS through the actual request handler
from a temporary directory with no Bun or Node available through `PATH`.

The sandbox denies listening sockets (`EPERM`); HTTP and browser smoke tests
passed with permission to run outside it. These checks are also required by CI.
Downloading other Bun target runtimes remains blocked; the cross-platform build
commands and release workflows are present, but non-Linux-x64 artifacts have not
been generated or executed here. The `.git`
mount is read-only, so Git initialization and committing `bun.lock` remain an
environment handoff task. `TODO.md` tracks these remaining verification items.

## Install and run

When a verified release is published, download the binary matching your operating
system and architecture from this repository's Releases page. Compare it with
`SHA256SUMS`. There is no published release URL configured in this initial checkout.
On macOS/Linux, make the downloaded file executable and optionally rename it:

```sh
chmod +x mdtodo-linux-x64
mv mdtodo-linux-x64 mdtodo
./mdtodo --file ./TODO.md --port 3456 --open
```

On Windows, run the matching `.exe` from PowerShell:

```powershell
.\mdtodo-windows-x64.exe --file .\TODO.md --port 3456 --open
```

No Bun, Node.js, Docker, database, `node_modules`, source files or public asset
directory are required by the compiled application. An ordinary browser and
the operating system's normal runtime libraries are required. Binaries are
currently unsigned; platform execution/signing policy is managed by the user.

## CLI

```sh
mdtodo                              # ./TODO.md, port 3456
mdtodo --file ./tasks.md             # a specific .md file
mdtodo --dir ~/projects              # recursive TODO.md workspace
mdtodo --dir ~/projects --port 8080 --open
mdtodo --file ./tasks.md --readonly
mdtodo --init                        # exclusively create ./TODO.md
mdtodo --init --file ./new-tasks.md   # never overwrite an existing file
mdtodo --check --file ./TODO.md      # check file/assets; no listening socket
mdtodo --help
mdtodo --version
```

`--file` and `--dir` are mutually exclusive. `--init` requires writable single-file
mode. `--check` cannot be combined with `--open`. Missing files are never created
implicitly. Startup prints the resolved path, file count, operating mode and URL.
Use the printed `http://127.0.0.1:PORT` URL; other hostnames are deliberately rejected.
Ctrl+C/SIGTERM stops watching, drains application writes, closes SSE, and stops the server.

Directory discovery ignores symlinks, hidden directories and files, and
`node_modules`, `dist`, `build`, `out`, `coverage`, `vendor`, and `target` directories.
Files are limited to 2 MiB of valid UTF-8. Discovery is limited to 1,000 files and
64 directory levels, with a visible warning if truncated. Unreadable documents
remain visible with an error. Single-file mode keeps its registration when the
file disappears, so an editor can recreate it at the same path.

## Using the interface

Use **Add section** to name a section and choose its Markdown file. The section
is appended using the last heading's level, or `##` when the file has no headings.
Use the **+** beside a section title or **Add a task to this section** below an
empty section to create tasks beneath it. Section creation supports undo and
preserves your draft if the file changes before saving.

Click a task title to edit it. Use its menu to create a subtask, delete the whole
block, move between sections, or move up/down among siblings. Parent deletion
confirms the number of subtasks and the removal of continuation content.

Drag a handle to reorder a task. In Board view, each heading is a column, including
an Unsectioned column. Moving a card keeps its completion state and nested content.
Cross-file movement and changing a subtask's parent through drag and drop are not
supported. The raw editor remains available for structural changes.

| Shortcut                 | Action                                                      |
| ------------------------ | ----------------------------------------------------------- |
| `/` or Ctrl/Cmd+K        | Focus search                                                |
| `N`                      | Open task creation outside text fields                      |
| Ctrl/Cmd+S               | Save the active Markdown editor                             |
| Ctrl/Cmd+Z               | Undo the last UI mutation outside text fields               |
| Escape                   | Cancel inline title editing or an active drag               |
| Space on a drag handle   | Pick up/drop a task                                         |
| Arrow keys during a drag | Reorder vertically; move between board columns horizontally |
| Tab / Shift+Tab          | Navigate interactive controls                               |

Move up/down and Move to section menu actions provide a keyboard alternative to
dragging. Filtering retains ancestors as context when a nested task matches.

Use **Appearance** at the bottom of the sidebar to choose Light, Dark or System
mode, then choose a **Style**: Sage (the original palette), Slate, Ocean, Violet
or Sand. The same style applies in both light and dark mode. System mode follows
your OS appearance while keeping the chosen style. The mode and style are
remembered across reloads in the same browser at the same server address and
port. When browser storage is unavailable, choices last for the current tab.

The raw editor shows the actual source, not rendered HTML. It preserves an unsaved
draft when a file changes or disappears, shows the latest version separately, and
requires reload or explicit manual reapplication before saving a conflict. Drafts
live only in tab memory; closing/reloading the tab loses them after the browser's
unsaved-change warning. Theme mode, theme style and selected view are the
only localStorage preferences.
Task data is never persisted in browser storage.

## Development

Install **Bun 1.4.5**, then:

```sh
bun install --frozen-lockfile
bun run dev --file ./examples/TODO.md
bun run typecheck
bun test
```

Development uses Bun's bundler and native server. Frontend edits rebuild assets;
refresh the browser after the rebuild message. Server module changes restart Bun's
watch process. No Vite or separate backend framework is used.

For browser smoke tests:

```sh
bun run build
bun node_modules/playwright/cli.js install chromium
bun run test:browser
```

On a minimal Linux CI host, use `install --with-deps chromium`. Playwright is a
development-only dependency and is not included in the executable. The test covers
CRUD, section creation in list/board views, section draft conflicts and file
destinations, nested tasks, delete/undo, search/filtering, board dragging,
SSE-driven raw conflicts, keyboard save, all theme styles, saved preferences,
system appearance changes, unavailable storage and narrow/short viewports. Screenshots
go to the ignored `test-results/` directory. Tests fail rather than silently skip when the
server or browser cannot start.

The dependency lockfile includes exact versions and upstream integrity hashes.
It was seeded from already cached lock records in the offline environment and
verified with `bun install --offline --frozen-lockfile`. Normal installs use the
standard npm registry; no local filesystem paths are recorded in `bun.lock`.

## Standalone builds

```sh
bun run build
bun run smoke                       # real HTTP + assets + a file mutation
bun run smoke --check-only          # isolated embedded-asset check without HTTP
bun scripts/checksums.ts
bun run build:all
bun run build --target=bun-darwin-arm64
```

`scripts/build.ts` uses `Bun.build({ compile: ... })` and native HTML imports to
embed the frontend and Bun runtime. Production disables development mode, HMR,
source maps, and automatic loading of `.env`, `bunfig.toml`, package.json or
tsconfig from the executable's working directory. Frontend assets from Bun's
HTML manifest pass through the same secured handler as API requests.

Tailwind v4 compiles at build time through its official PostCSS adapter and a
small Bun plugin. `bun-plugin-tailwind` was unavailable in the offline package
cache; this adapter avoids adding another bundler. Real Radix-based shadcn/ui
components are vendored under `src/client/components/ui`, with registry provenance
and license in `THIRD_PARTY_NOTICES.md`. Icons are bundled Lucide React components.
Typography uses local system fonts.

| Target        | Artifact                        | Local verification in this checkout                    |
| ------------- | ------------------------------- | ------------------------------------------------------ |
| Linux x64     | `dist/mdtodo-linux-x64`         | Built; CLI, HTTP and browser smoke tests passed         |
| Linux ARM64   | `dist/mdtodo-linux-arm64`       | Build configured; runtime download blocked             |
| macOS ARM64   | `dist/mdtodo-darwin-arm64`      | Build configured; runtime download blocked             |
| macOS x64     | `dist/mdtodo-darwin-x64`        | Build configured; runtime download blocked             |
| Windows x64   | `dist/mdtodo-windows-x64.exe`   | Build configured; runtime download blocked             |
| Windows ARM64 | `dist/mdtodo-windows-arm64.exe` | Build configured; runtime download blocked             |

Cross-compilation needs network access on the build machine the first time Bun
downloads each target runtime. This does not add runtime network dependencies to
the resulting executable. Cross-compilation alone is not evidence of target
compatibility. CI builds and executes each target on a matching runner, and emits
a `.verification.json` sidecar only after a successful native HTTP smoke test.
See [Bun's executable documentation](https://bun.sh/docs/compiler/executables)
for target/compiler details and [GitHub's runner reference](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
for runner availability.

## Markdown compatibility and preservation

The parser uses `remark-parse` and `remark-gfm` to recognize actual GFM task list
nodes, not arbitrary checkbox-shaped strings. It understands `-`, `+`, `*`, ordered
list markers, `[ ]`, `[x]`, `[X]`, nesting, duplicate titles, Unicode, root headings
at different levels, and tasks before the first heading. Fenced/indented code,
inline code, HTML comments and frontmatter do not become tasks. Top-of-file YAML
(`---`) and TOML (`+++`) frontmatter is masked only while parsing; source offsets
and original bytes are retained.

Every task/section ID combines a source position with the current content revision.
IDs are ephemeral API/UI addresses and never appear in Markdown. Headings divide
the file into consecutive sections; nested headings have their own sections.

Small mutations patch the original source string. No AST serializer rewrites the
document. Toggling changes one checkbox character; an already-completed uppercase
`[X]` remains untouched. Title edits replace only the first-line title, keeping
trailing spaces, continuation lines and inline Markdown. Titles display as literal
Markdown to avoid unsafe HTML rendering. Parent moves/deletions use the full AST
list-item block, including regular nested lists and continuation content.

Paragraphs, non-task lists, links, code, tables, comments, indentation, markers,
blank lines, LF/CRLF and missing final newlines are preserved outside the edited
range. Insertions/moves may add required boundary newlines. New tasks use standard
`- [ ]` syntax. The result is reparsed; unexpected task, heading or nesting changes
are rejected. Quoted tasks, tasks under non-task containers, and tab-indented
containers permit safe checkbox/title edits but reject ambiguous structural edits.
In the raw editor, intentional full-document saves replace the whole source;
textarea edits use the document's LF or CRLF convention (mixed endings normalize
when the buffer is edited).

## Data integrity and synchronization

All application writes pass through a per-file queue. The server reads fresh bytes,
hashes them with SHA-256, checks the request's expected revision and target ranges,
applies the edit, writes and fsyncs an exclusive temporary file in the same
directory, rechecks the original revision/permissions, and atomically renames the
temporary file. Temporary files are removed after failures. POSIX permission bits
are preserved; owner/group, ACLs, extended attributes and hardlink relationships
are not guaranteed to survive replacement.

Stale mutations return HTTP 409 and are never automatically replayed. The UI shows
authoritative server results, without optimistic checkbox changes. Undo stores up
to 30 pre-edit snapshots in server memory for 30 minutes and checks the exact
post-edit revision before restoring. Server restart loses undo history. Undo
cannot overwrite a subsequent external edit.

Directory watchers handle editors that replace files during saving. Events are
debounced by 100 ms. A 2.5-second full rescan covers missed notifications and new
directories. SSE has 15-second heartbeats, cancellation/slow-client cleanup, and
full refresh on reconnect. The browser also refreshes visible tabs every 10 seconds
and when returning to a suspended tab. Connection status distinguishes live SSE,
polling/reconnection, and a server that cannot be reached.

External writers do not participate in the queue. Hash checks and atomic replacement
reduce risk but cannot provide a universal filesystem transaction: an external
writer can race the final check and rename. Processes with permission to rearrange
workspace directories can also race path validation. Use normal trusted local
directories, keep backups for important files, and have agents reread before writing.
Network filesystems can have different rename/watch/durability behavior.

## Local security

The server binds only to `127.0.0.1`. The exact Host/port, Origin and Fetch Metadata
are checked. Writes require JSON, the exact server Origin, and a random per-process
CSRF token fetched from the same-origin workspace API. There is no permissive CORS.
Body size is bounded even for streaming requests; raw file output is separately
limited to 2 MiB. Read-only mode is enforced in both the HTTP boundary and mutation
service, including undo and raw saves.

Only randomly registered file IDs can reach the filesystem. No API accepts a file
path. Canonical containment checks, symlink rejection and no-follow file opens
(where supported) protect the workspace boundary. There is no command execution
endpoint. `--open` invokes only the platform browser opener with the validated
loopback URL. A restrictive CSP allows bundled scripts/styles and same-origin
connections, blocks framing and arbitrary embedded content, and permits inline
style attributes needed by Radix/dnd-kit positioning. Untrusted Markdown is never
injected as HTML.

Loopback access is not authentication against other processes/users on the same
machine. Anyone who can access that loopback service can read the selected workspace
and obtain its CSRF token. This is a single-user local tool; do not reverse-proxy it
or expose it to a network.

## Architecture and API

```text
CLI → Workspace registry → Secured Bun request handler
             │                       │
       Per-file queue           REST + SSE
             │                       │
     Source-position engine      React application
             │
       Atomic filesystem writes
             ↑
      Directory watchers + rescan
```

- `src/markdown`: parsing, revision hashing and pure targeted mutations.
- `src/server`: registry, native filesystem access, write serialization, undo,
  watcher, SSE, security and thin API handlers.
- `src/shared`: TypeScript models and strict Zod request schemas.
- `src/client`: UI, themes, editor drafts and accessible drag controls.
- `scripts`: development/build entrypoints, checksums and executable/browser smoke tests.

| Method    | Endpoint                       | Purpose                                                                  |
| --------- | ------------------------------ | ------------------------------------------------------------------------ |
| GET       | `/api/health`                  | Health and version                                                       |
| GET       | `/api/workspace`               | Workspace, files, mode, warnings, CSRF token                             |
| GET       | `/api/files`                   | Registered file summaries                                                |
| GET       | `/api/files/:id`               | Parsed document, raw source and revision                                 |
| GET / PUT | `/api/files/:id/raw`           | Read/save `{ raw, revision }`; writes use `expectedRevision`             |
| POST      | `/api/files/:id/tasks`         | Create `{ title, sectionId?, parentId?, expectedRevision }`              |
| POST      | `/api/files/:id/sections`      | Create a section `{ title, expectedRevision }`                           |
| PATCH     | `/api/files/:id/tasks/:taskId` | Edit `{ title?, completed?, expectedRevision }`                          |
| DELETE    | `/api/files/:id/tasks/:taskId` | Delete `{ expectedRevision, confirmChildren? }`                          |
| POST      | `/api/files/:id/move`          | `{ taskId, sectionId, beforeTaskId? OR afterTaskId?, expectedRevision }` |
| POST      | `/api/files/:id/undo`          | `{ token, expectedRevision }`                                            |
| GET       | `/api/events`                  | SSE `ready` and `change` events; fetch authoritative state               |

Successful mutations return `{ document, undoToken? }`. Errors return
`{ error: { code, message, currentRevision? } }` with appropriate 4xx/5xx status.
The raw GET response is JSON, so it carries both source and revision.

## CI and releases

`Verify` installs with the frozen Bun lockfile, checks types, runs tests, builds and
executes isolated binaries on Linux x64/ARM64, macOS x64/ARM64 and Windows x64/ARM64.
It also runs the Chromium workflow on Linux x64. These workflows have not been run
from this initial restricted checkout; runner labels depend on repository access.

Run **Actions → Release → Run workflow** on the branch to release. Choose
`patch` (default), `minor`, or `major` to increment `package.json`, or choose
`custom` and enter an `X.Y.Z` version (an optional `v` prefix is accepted).
Custom versions cannot go backwards; the current version is allowed for an
initial release. Leave the version field empty for automatic increments.

The workflow must be on the repository's default branch for **Run workflow** to
appear. Pushing a change to `.github/workflows/release.yml` on `main` or `master`
runs a small registration job so GitHub can discover the workflow in Actions.
Version changes, verification, and publishing only run after a manual dispatch.

The workflow applies the selected version before running the same verification
on every target. `package.json` is the single version source for the CLI, API,
and compiled binaries; the Bun lockfile has no application version to update.
Only after every target passes does the workflow commit any version change to
the selected branch, push that commit and its `vX.Y.Z` tag together, and publish
a GitHub release with generated notes, combined SHA-256 checksums, binaries,
and execution records. Releases are triggered manually; pushing a tag does not
start one. The workflow token needs permission to push to the selected branch
and create tags and releases under the repository's protection rules.

Release runs are serialized. If the branch advances during verification, the
push fails without creating the tag; start a new run from the updated branch.
If publishing fails after the push, rerun the failed job: it reuses the tag only
when its source matches the verified source.
No target is declared verified merely because an artifact was cross-compiled.

MIT licensed. See `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `AGENTS.md`.
