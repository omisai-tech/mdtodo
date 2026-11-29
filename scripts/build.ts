import { mkdir } from "node:fs/promises";
import tailwind from "./tailwind-plugin";

export const targets = [
  "bun-darwin-arm64",
  "bun-darwin-x64",
  "bun-linux-arm64",
  "bun-linux-x64",
  "bun-windows-x64",
  "bun-windows-arm64",
] as const;
const requested = process.argv
  .find((arg) => arg.startsWith("--target="))
  ?.slice(9);
if (requested && !targets.includes(requested as (typeof targets)[number]))
  throw new Error(`Unsupported target: ${requested}`);
const host = `bun-${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
const selected = process.argv.includes("--all") ? targets : [requested ?? host];
await mkdir("dist", { recursive: true });
for (const target of selected) {
  const outfile = `dist/mdtodo-${target.replace("bun-", "")}${target.includes("windows") ? ".exe" : ""}`;
  const result = await Bun.build({
    entrypoints: ["./src/cli.ts"],
    compile: {
      target: target as (typeof targets)[number],
      outfile,
      autoloadDotenv: false,
      autoloadBunfig: false,
      autoloadPackageJson: false,
      autoloadTsconfig: false,
    },
    plugins: [tailwind],
    minify: true,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  if (!result.success)
    throw new AggregateError(result.logs, `Build failed: ${target}`);
  console.log(`Built ${outfile}`);
}
