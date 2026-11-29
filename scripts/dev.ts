import { basename } from "node:path";
import { watch } from "node:fs";
import tailwind from "./tailwind-plugin";
import { runCLI } from "../src/server/start";
import type { Assets } from "../src/server/assets";

const assets: Assets = new Map();
async function rebuild(): Promise<void> {
  const result = await Bun.build({
    entrypoints: ["./src/client/index.html"],
    target: "browser",
    plugins: [tailwind],
    define: { "process.env.NODE_ENV": JSON.stringify("development") },
  });
  if (!result.success)
    throw new AggregateError(result.logs, "Frontend build failed");
  assets.clear();
  for (const output of result.outputs) {
    const asset = { body: output, type: output.type };
    assets.set(`/${basename(output.path)}`, asset);
    if (output.path.endsWith(".html")) assets.set("/", asset);
  }
}
await runCLI(async () => {
  await rebuild();
  return assets;
});
if (
  !process.exitCode &&
  !process.argv.some((arg) =>
    ["--help", "--version", "--check", "-h", "-v"].includes(arg),
  )
) {
  let timer: ReturnType<typeof setTimeout>;
  watch("src/client", { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(
      () =>
        void rebuild()
          .then(() => console.log("Frontend rebuilt. Refresh your browser."))
          .catch(console.error),
      150,
    );
  });
}
