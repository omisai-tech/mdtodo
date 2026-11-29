import { describe, expect, test } from "bun:test";
import { parseArgs } from "../src/cli-options";
describe("CLI", () => {
  test("defaults and combined options", () => {
    expect(parseArgs([]).port).toBe(3456);
    expect(
      parseArgs([
        "--file",
        "tasks.md",
        "--port",
        "8080",
        "--readonly",
        "--open",
      ]),
    ).toMatchObject({ port: 8080, readonly: true, open: true });
  });
  for (const args of [
    ["--port", "0"],
    ["--port", "8080x"],
    ["--file"],
    ["--file", "x", "--dir", "y"],
    ["--init", "--readonly"],
    ["--unknown"],
  ]) {
    test(`rejects ${args.join(" ")}`, () =>
      expect(() => parseArgs(args)).toThrow());
  }
});
