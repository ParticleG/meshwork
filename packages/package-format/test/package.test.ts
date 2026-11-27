import { describe, expect, test } from "bun:test";
import packageMetadata from "../package.json" with { type: "json" };

describe("tarball metadata contract", () => {
  test("declares the supported unstable package surface", () => {
    expect(packageMetadata.name).toBe("@meshwork/package-format");
    expect(packageMetadata.version).toBe("0.2.0");
    expect(packageMetadata.type).toBe("module");
    expect(packageMetadata.exports).toEqual({
      ".": { types: "./dist/index.d.ts", import: "./dist/index.js" }
    });
    expect(packageMetadata.bin).toEqual({ "meshwork-nmesh": "./dist/cli.js" });
    expect(packageMetadata.files).toEqual([
      "dist/cli.js",
      "dist/index.d.ts",
      "dist/index.js",
      "README.md",
      "LICENSE"
    ]);
    expect(packageMetadata.dependencies).toEqual({ fflate: "0.8.2" });
    expect(JSON.stringify(packageMetadata)).not.toContain("workspace:");
    expect(JSON.stringify(packageMetadata)).not.toContain("@meshwork/core");
    expect(JSON.stringify(packageMetadata)).not.toContain("platform-web");
  });
});
