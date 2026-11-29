import { basename } from "node:path";
import type { HTMLBundle } from "bun";
export type Assets = Map<string, { body: Blob; type: string }>;
export function embeddedAssets(bundle: HTMLBundle): Assets {
  if (!bundle.files)
    throw new Error(
      "Frontend is not bundled. Use bun run dev or bun run build.",
    );
  const assets: Assets = new Map();
  for (const file of bundle.files) {
    const asset = {
      body: Bun.file(file.path),
      type: file.headers["content-type"],
    };
    assets.set(`/${basename(file.path)}`, asset);
    if (file.path === bundle.index) assets.set("/", asset);
  }
  return assets;
}
