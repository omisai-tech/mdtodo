import type { BunPlugin } from "bun";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

// Use Tailwind's official PostCSS adapter: bun-plugin-tailwind was not available
// in the offline development cache. This build-only plugin never ships at runtime.
const plugin: BunPlugin = {
  name: "mdtodo-tailwind",
  setup(build) {
    build.onLoad({ filter: /styles\.css$/ }, async ({ path }) => {
      const result = await postcss([tailwind({ optimize: true })]).process(
        await Bun.file(path).text(),
        { from: path },
      );
      return { contents: result.css, loader: "css" };
    });
  },
};
export default plugin;
