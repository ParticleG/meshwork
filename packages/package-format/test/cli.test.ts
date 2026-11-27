import { describe, expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  truncate,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.js";
import {
  NMESH_ARCHIVE_MAX_BYTES,
  NMESH_CODE_MAX_BYTES,
  NMESH_MANIFEST_MAX_BYTES,
  validateNmeshArchive
} from "../src/index.js";
import { encoder, packageDescriptor } from "./archive-fixtures.js";

const authorDescriptor = encoder.encode(
  JSON.stringify(packageDescriptor("application"))
);
const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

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
  test("packs and validates a v2 source and reports matching exact digests", async () => {
    const temporary = await temporaryDirectory();
    try {
      const source = join(temporary, "source");
      const output = join(temporary, "out.nmesh");
      await mkdir(source);
      await writeFile(join(source, "nmesh.json"), authorDescriptor);
      await writeFile(join(source, "main.js"), "export default 1;");
      const args = ["pack", source, "--output", output, "--json"];
      const packed = Bun.spawnSync([process.execPath, cli, ...args]);
      expect(packed.exitCode).toBe(0);
      const checked = Bun.spawnSync([
        process.execPath,
        cli,
        "validate",
        output,
        "--json"
      ]);
      expect(checked.exitCode).toBe(0);
      expect(checked.stdout.toString()).toBe(packed.stdout.toString());
      const bytes = await readFile(output);
      const validated = await validateNmeshArchive(bytes);
      expect(JSON.parse(checked.stdout.toString())).toEqual({
        coordinate: "@fixture/application@1.0.0",
        kind: "application",
        byteCount: bytes.byteLength,
        packageDigest: validated.packageDigest,
        archiveDigest: validated.archiveDigest,
        outputPath: output
      });
      await expect(main(args)).rejects.toThrow("EEXIST");
      expect(await readFile(output)).toEqual(bytes);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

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
      const payloadTarget = join(temporary, "module.js");
      const output = join(temporary, "out.nmesh");
      await mkdir(source);
      await writeFile(join(source, "nmesh.json"), authorDescriptor);
      await writeFile(payloadTarget, "export default 1;");
      await symlink(payloadTarget, join(source, "main.js"), "file");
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

  test("rejects invalid and oversized executable files before creating output", async () => {
    const temporary = await temporaryDirectory();
    try {
      const source = join(temporary, "source");
      const output = join(temporary, "out.nmesh");
      const entry = join(source, "main.js");
      await mkdir(source);
      await writeFile(join(source, "nmesh.json"), authorDescriptor);
      await writeFile(entry, Uint8Array.of(0xff));
      await expectPackFailure(source, output, "JavaScript is not valid UTF-8");
      await truncate(entry, NMESH_CODE_MAX_BYTES + 1);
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
