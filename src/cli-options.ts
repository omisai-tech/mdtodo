import { homedir } from "node:os";
import { resolve } from "node:path";

export const USAGE = `mdtodo — tasks live in Markdown

Usage: mdtodo [--file PATH | --dir PATH] [--port PORT] [--open] [--readonly]

  --file PATH   Open one Markdown file (default: ./TODO.md)
  --dir PATH    Discover TODO.md files recursively
  --port PORT   HTTP port (default: 3456)
  --open        Open the default browser
  --readonly    Disable all file mutations
  --init        Create a missing file; never overwrite an existing file
  --check       Check workspace and bundled frontend, then exit
  --help        Show usage
  --version     Show version
`;

export interface Options {
  path: string;
  mode: "file" | "directory";
  port: number;
  open: boolean;
  readonly: boolean;
  init: boolean;
  check: boolean;
  help: boolean;
  version: boolean;
}

export function parseArgs(args: string[]): Options {
  const result: Options = {
    path: resolve("TODO.md"),
    mode: "file",
    port: 3456,
    open: false,
    readonly: false,
    init: false,
    check: false,
    help: false,
    version: false,
  };
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (seen.has(arg)) throw new Error(`Duplicate option: ${arg}`);
    seen.add(arg);
    if (["--file", "--dir", "--port"].includes(arg)) {
      const value = args[++i];
      if (!value || value.startsWith("--"))
        throw new Error(`Missing value for ${arg}`);
      if (arg === "--port") {
        if (!/^\d+$/.test(value) || +value < 1 || +value > 65535)
          throw new Error("Port must be an integer from 1 to 65535.");
        result.port = +value;
      } else {
        result.path = resolve(
          value === "~"
            ? homedir()
            : value.startsWith("~/")
              ? `${homedir()}/${value.slice(2)}`
              : value,
        );
        result.mode = arg === "--dir" ? "directory" : "file";
      }
    } else if (arg === "--open") result.open = true;
    else if (arg === "--readonly") result.readonly = true;
    else if (arg === "--init") result.init = true;
    else if (arg === "--check") result.check = true;
    else if (arg === "--help" || arg === "-h") result.help = true;
    else if (arg === "--version" || arg === "-v") result.version = true;
    else throw new Error(`Unknown option: ${arg}. Run mdtodo --help.`);
  }
  if (seen.has("--file") && seen.has("--dir"))
    throw new Error("Use either --file or --dir, not both.");
  if (result.init && (result.readonly || result.mode === "directory"))
    throw new Error("--init requires writable single-file mode.");
  if (result.check && result.open)
    throw new Error(
      "--check does not start a server and cannot be combined with --open.",
    );
  if (
    !result.help &&
    !result.version &&
    result.mode === "file" &&
    !/\.md$/i.test(result.path)
  )
    throw new Error("Choose a Markdown (.md) file.");
  return result;
}
