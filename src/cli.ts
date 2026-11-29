import index from "./client/index.html";
import { embeddedAssets } from "./server/assets";
import { runCLI } from "./server/start";
await runCLI(() => embeddedAssets(index));
