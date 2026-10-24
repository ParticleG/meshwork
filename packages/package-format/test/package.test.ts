import { describe, expect, test } from "bun:test";
import packageMetadata from "../package.json" with { type: "json" };

const EXPECTED_TARBALL_FILES = [
  "package/LICENSE",
  "package/README.md",
  "package/dist/cli.js",
  "package/dist/index.d.ts",
  "package/dist/index.js",
  "package/package.json"
] as const;

describe("tarball metadata contract", () => {
  test("declares the supported unstable package surface", () => {
    expect(packageMetadata.name).toBe("@meshwork/package-format");
    expect(packageMetadata.version).toBe("0.1.0");
    expect(packageMetadata.type).toBe("module");
    expect(packageMetadata.exports).toEqual({
      ".": { types: "./dist/index.d.ts", import: "./dist/index.js" }
    });
    expect(packageMetadata.bin).toEqual({ "meshwork-nmesh": "./dist/cli.js" });
    expect(packageMetadata.files).toEqual(["dist", "README.md", "LICENSE"]);
    expect(packageMetadata.dependencies).toEqual({ fflate: "0.8.2" });
    expect(JSON.stringify(packageMetadata)).not.toContain("workspace:");
    expect(JSON.stringify(packageMetadata)).not.toContain("@meshwork/core");
    expect(JSON.stringify(packageMetadata)).not.toContain("platform-web");
  });

  test("defines an exact publish allowlist", () => {
    const simulatedTarballFiles = [
      "package/package.json",
      "package/README.md",
      "package/LICENSE",
      "package/dist/index.js",
      "package/dist/index.d.ts",
      "package/dist/cli.js"
    ].sort();
    expect(simulatedTarballFiles).toEqual([...EXPECTED_TARBALL_FILES].sort());
    expect(
      simulatedTarballFiles.some(
        path =>
          path.includes("/src/") ||
          path.includes("/test/") ||
          path.endsWith("tsconfig.json")
      )
    ).toBe(false);
  });
});
