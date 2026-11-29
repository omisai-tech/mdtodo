import { appendFile } from "node:fs/promises";

function parseVersion(version: string): [bigint, bigint, bigint] {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match || match[0] !== version)
    throw new Error(`Invalid version ${JSON.stringify(version)}; expected X.Y.Z.`);
  return [BigInt(match[1]!), BigInt(match[2]!), BigInt(match[3]!)];
}

export function nextVersion(
  current: string,
  releaseType: string,
  requested = "",
): string {
  const parts = parseVersion(current);
  const [major, minor, patch] = parts;
  if (releaseType === "custom") {
    const version = requested.trim().replace(/^v/, "");
    if (!version) throw new Error("A custom release requires a version.");
    const next = parseVersion(version);
    const changed = next.findIndex((part, index) => part !== parts[index]);
    if (changed !== -1 && next[changed]! < parts[changed]!)
      throw new Error(`Release version ${version} is older than ${current}.`);
    return version;
  }
  if (requested.trim())
    throw new Error("Select custom to supply an explicit version.");
  switch (releaseType) {
    case "major":
      return `${major + 1n}.0.0`;
    case "minor":
      return `${major}.${minor + 1n}.0`;
    case "patch":
      return `${major}.${minor}.${patch + 1n}`;
    default:
      throw new Error("Release type must be major, minor, patch, or custom.");
  }
}

if (import.meta.main) {
  const manifest = await Bun.file("package.json").json();
  if (typeof manifest.version !== "string")
    throw new Error("package.json must contain a version string.");
  const version = nextVersion(
    manifest.version,
    process.env.RELEASE_TYPE ?? "",
    process.env.RELEASE_VERSION ?? "",
  );
  // The CLI, API, and compiled binaries import this single version source.
  // bun.lock contains dependencies, but no copy of the application's version.
  if (manifest.version !== version) {
    manifest.version = version;
    await Bun.write("package.json", JSON.stringify(manifest, null, 2) + "\n");
  }
  if (process.env.GITHUB_OUTPUT)
    await appendFile(
      process.env.GITHUB_OUTPUT,
      `version=${version}\ntag=v${version}\n`,
    );
  console.log(`Release v${version}`);
}
