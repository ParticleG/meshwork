import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/cli.ts" },
  format: ["esm"],
  dts: false,
  sourcemap: false,
  clean: false,
  splitting: false,
  platform: "node",
  target: "node22",
  banner: { js: "#!/usr/bin/env node" }
});
