import { describe, expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  truncate,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NMESH_ARCHIVE_MAX_BYTES } from "../src/archive.js";
import { main } from "../src/cli.js";
import { NMESH_MANIFEST_MAX_BYTES } from "../src/manifest.js";

const encoder = new TextEncoder();
const authorDescriptor = encoder.encode(
  JSON.stringify({
    formatVersion: 1,
    apiVersion: 1,
    coreSemanticsVersion: 2,
    package: {
      id: "@fixture/cli-bounds",
      version: "1.0.0",
      kind: "game"
    },
    compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
    dependencies: [],
    game: {
      gameId: "cli-bounds",
      rules: "@fixture/cli-bounds-rules",
      config: "game/config.json",
      topology: "square",
      defaultResources: []
    }
  })
);

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    )
      return false;
    throw error;
  }
}

async function temporaryDirectory(): Promise<string> {
  return mkdtemp(join(tmpdir(), "meshwork-package-format-cli-"));
}

async function expectPackFailure(
  source: string,
  output: string,
  message: string | RegExp
): Promise<void> {
  await expect(
    main(["pack", source, "--output", output, "--json"])
  ).rejects.toThrow(message);
  expect(await exists(output)).toBe(false);
}

describe("CLI filesystem boundaries", () => {
  test("rejects a symbolic-link source directory without creating output", async () => {
    const temporary = await temporaryDirectory();
    try {
      const source = join(temporary, "source");
      const linkedSource = join(temporary, "linked-source");
      const output = join(temporary, "out.nmesh");
      await mkdir(source);
      await symlink(source, linkedSource, "dir");
      await expectPackFailure(
        linkedSource,
        output,
        "Symbolic links are forbidden"
      );
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("rejects a symbolic-link descriptor without creating output", async () => {
    const temporary = await temporaryDirectory();
    try {
      const source = join(temporary, "source");
      const descriptorTarget = join(temporary, "descriptor.json");
      const output = join(temporary, "out.nmesh");
      await mkdir(source);
      await writeFile(descriptorTarget, authorDescriptor);
      await symlink(descriptorTarget, join(source, "nmesh.json"), "file");
      await expectPackFailure(source, output, "Symbolic links are forbidden");
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("rejects a symbolic-link payload without creating output", async () => {
    const temporary = await temporaryDirectory();
    try {
      const source = join(temporary, "source");
      const game = join(source, "game");
      const payloadTarget = join(temporary, "config.json");
      const output = join(temporary, "out.nmesh");
      await mkdir(game, { recursive: true });
      await writeFile(join(source, "nmesh.json"), authorDescriptor);
      await writeFile(payloadTarget, encoder.encode("{}"));
      await symlink(payloadTarget, join(game, "config.json"), "file");
      await expectPackFailure(source, output, "Symbolic links are forbidden");
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("rejects an oversized sparse descriptor before creating output", async () => {
    const temporary = await temporaryDirectory();
    try {
      const source = join(temporary, "source");
      const descriptor = join(source, "nmesh.json");
      const output = join(temporary, "out.nmesh");
      await mkdir(source);
      await writeFile(descriptor, new Uint8Array());
      await truncate(descriptor, NMESH_MANIFEST_MAX_BYTES + 1);
      await expectPackFailure(source, output, "File byte quota exceeded");
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("rejects an oversized sparse archive before materializing it", async () => {
    const temporary = await temporaryDirectory();
    try {
      const archive = join(temporary, "oversized.nmesh");
      await writeFile(archive, new Uint8Array());
      await truncate(archive, NMESH_ARCHIVE_MAX_BYTES + 1);
      await expect(main(["validate", archive, "--json"])).rejects.toThrow(
        "File byte quota exceeded"
      );
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });
});
