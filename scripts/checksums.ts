import { readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const names = (await readdir("dist"))
  .filter((name) =>
    /^mdtodo-(?:darwin|linux|windows)-(?:arm64|x64)(?:\.exe)?$/.test(name),
  )
  .sort();
if (!names.length) throw new Error("No release binaries in dist");
const lines: string[] = [];
for (const name of names)
  lines.push(
    `${createHash("sha256")
      .update(new Uint8Array(await Bun.file(`dist/${name}`).arrayBuffer()))
      .digest("hex")}  ${name}`,
  );
await Bun.write("dist/SHA256SUMS", lines.join("\n") + "\n");
console.log(`Checksummed ${names.length} binaries.`);
