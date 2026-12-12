import { describe, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import {
  applyImport,
  exportSettings,
  MAX_SETTINGS_FILE_BYTES,
  readSettingsFile
} from "../src/features/settings/settings-file";
import { defaultProfile, discoverActions } from "../src/input/profile";
import { createBlobValue, resolveSettings } from "../src/runtime/settings";
import type { AppSettings } from "../src/runtime/storage";
import { blobSpec, pack, png, vp8l } from "./runtime-fixtures";

const APP = "@example/app";
const LIB = "@example/lib";
const encoder = new TextEncoder();

async function graph() {
  const lib = await pack({
    id: LIB,
    kind: "lib",
    settings: {
      ghost: {
        type: "boolean",
        label: "Ghost",
        category: "display",
        live: true,
        default: true
      },
      level: {
        type: "binary",
        label: "Level",
        category: "gameplay",
        maxBytes: 64
      }
    }
  });
  const app = await pack({
    id: APP,
    settings: {
      face: {
        type: "image",
        label: "Face",
        category: "display",
        live: true,
        maxBytes: 4096,
        maxWidth: 64,
        maxHeight: 64,
        default: "face.png"
      },
      rules: {
        type: "json",
        label: "Rules",
        category: "gameplay",
        maxBytes: 64,
        default: { lives: 3 }
      },
      name: {
        type: "string",
        label: "Name",
        category: "other",
        maxLength: 8,
        default: "anon"
      }
    },
    files: { "face.png": png(32, 24) }
  });
  return [lib, app] as const;
}

function input() {
  return discoverActions(defaultProfile(APP), [
    {
      id: "rotate",
      label: "Rotate",
      bindings: [[{ device: "key", code: "KeyZ" }]]
    }
  ]);
}

/** A settings document with `change` applied to its parsed JSON. */
function edited(
  text: string,
  change: (document: Record<string, unknown>) => void
): Uint8Array {
  const document = JSON.parse(text) as Record<string, unknown>;
  change(document);
  return encoder.encode(JSON.stringify(document));
}

describe("settings files", () => {
  test("values, user blobs and the input profile round-trip", async () => {
    const packages = await graph();
    const [lib, app] = packages;
    const level = await createBlobValue(
      blobSpec(lib, "level"),
      encoder.encode('{"rows":3}'),
      "application/json"
    );
    const face = await createBlobValue(
      blobSpec(app, "face"),
      vp8l(48, 40),
      "image/webp"
    );
    const settings: AppSettings = {
      application: APP,
      values: {
        [LIB]: { ghost: false, level },
        [APP]: { face, rules: { lives: 5, names: ["a"] }, name: "Ada" },
        "@other/pkg": { x: 1 }
      },
      input: input()
    };
    const text = exportSettings(settings);
    const document = JSON.parse(text) as {
      format: string;
      version: number;
      values: Record<string, Record<string, { data?: unknown }>>;
    };
    expect(document.format).toBe("meshwork-app-settings");
    expect(document.version).toBe(1);
    expect(document.values[APP]?.face?.data).toBe(
      Buffer.from(vp8l(48, 40)).toString("base64")
    );

    const imported = await readSettingsFile(
      encoder.encode(text),
      APP,
      packages,
      undefined
    );
    expect(imported.values).toEqual({
      [LIB]: { ghost: false, level },
      [APP]: { face, rules: { lives: 5, names: ["a"] }, name: "Ada" }
    });
    expect(imported.input).toEqual(input());
    expect(imported.skipped).toEqual([
      { packageId: "@other/pkg", key: "x", reason: "package" }
    ]);

    const current: AppSettings = {
      application: APP,
      values: { [APP]: { name: "Bob" }, "@other/pkg": { x: 2 } }
    };
    const applied = applyImport(current, imported, packages, undefined);
    expect(applied).toEqual({
      application: APP,
      values: {
        "@other/pkg": { x: 2 },
        [LIB]: { ghost: false, level },
        [APP]: { face, rules: { lives: 5, names: ["a"] }, name: "Ada" }
      },
      input: input()
    });
    expect(resolveSettings(packages, {}, applied.values)).toEqual({
      [`${LIB}@1.0.0`]: { ghost: false, level },
      [`${APP}@1.0.0`]: {
        face,
        rules: { lives: 5, names: ["a"] },
        name: "Ada"
      }
    });
  });

  test("a document without an input profile restores default bindings; package files and cleared blobs stay valid", async () => {
    const packages = await graph();
    const defaults = resolveSettings(packages, {}, {});
    const defaultFace = defaults[`${APP}@1.0.0`]?.face;
    const text = exportSettings({
      application: APP,
      values: { [APP]: { face: defaultFace ?? null }, [LIB]: { level: null } }
    });
    const imported = await readSettingsFile(
      encoder.encode(text),
      APP,
      packages,
      undefined
    );
    expect(imported.skipped).toEqual([]);
    expect(imported.input).toBeUndefined();
    expect(imported.values).toEqual({
      [APP]: { face: defaultFace ?? null },
      [LIB]: { level: null }
    });
    const applied = applyImport(
      { application: APP, values: {}, input: input() },
      imported,
      packages,
      undefined
    );
    expect("input" in applied).toBe(false);
  });

  test("values that do not fit the current packages are skipped and reported", async () => {
    const packages = await graph();
    const [, app] = packages;
    const face = await createBlobValue(
      blobSpec(app, "face"),
      png(16, 16),
      "image/png"
    );
    const text = exportSettings({
      application: APP,
      values: {
        [APP]: {
          face,
          name: "far too long",
          rules: { text: "x".repeat(80) },
          missing: true
        },
        [LIB]: { ghost: "yes" }
      }
    });
    const forged = edited(text, document => {
      const values = document.values as Record<string, Record<string, unknown>>;
      const appValues = values[APP]!;
      // The bytes are no longer what the document says they are.
      appValues.face = {
        ...(appValues.face as object),
        data: Buffer.from(png(16, 17)).toString("base64")
      };
    });
    const imported = await readSettingsFile(forged, APP, packages, undefined);
    expect(imported.values).toEqual({});
    expect(imported.skipped).toEqual([
      { packageId: APP, key: "face", reason: "value" },
      { packageId: APP, key: "name", reason: "value" },
      { packageId: APP, key: "rules", reason: "value" },
      { packageId: APP, key: "missing", reason: "setting" },
      { packageId: LIB, key: "ghost", reason: "value" }
    ]);

    const broken = edited(text, document => {
      const values = document.values as Record<string, Record<string, unknown>>;
      values[APP] = {
        face: { ...(values[APP]!.face as object), data: "not base64!" }
      };
      values[LIB] = {
        level: {
          sha256: `sha256:${"0".repeat(64)}`,
          mediaType: "application/json",
          bytes: 3,
          path: "missing.json"
        }
      };
    });
    expect(
      (await readSettingsFile(broken, APP, packages, undefined)).skipped
    ).toEqual([
      { packageId: APP, key: "face", reason: "value" },
      { packageId: LIB, key: "level", reason: "value" }
    ]);
  });

  test("locked keys are neither imported nor replaced", async () => {
    const packages = await graph();
    const locked = { [APP]: ["name"] };
    const imported = await readSettingsFile(
      encoder.encode(
        exportSettings({
          application: APP,
          values: { [APP]: { name: "Ada", rules: [] } }
        })
      ),
      APP,
      packages,
      locked
    );
    expect(imported.skipped).toEqual([
      { packageId: APP, key: "name", reason: "locked" }
    ]);
    expect(
      applyImport(
        { application: APP, values: { [APP]: { name: "Bob", rules: 1 } } },
        imported,
        packages,
        locked
      ).values
    ).toEqual({ [APP]: { name: "Bob", rules: [] } });
  });

  test("documents for another application or with an invalid shape are rejected", async () => {
    const packages = await graph();
    const text = exportSettings({
      application: APP,
      values: {},
      input: input()
    });
    const read = (bytes: Uint8Array) =>
      readSettingsFile(bytes, APP, packages, undefined);
    await rejects(
      readSettingsFile(
        encoder.encode(text),
        "@example/other",
        packages,
        undefined
      ),
      /These settings belong to @example\/app, not @example\/other/
    );
    await rejects(
      read(
        edited(text, document => {
          document.format = "other";
        })
      ),
      /not a Meshwork settings file/
    );
    await rejects(
      read(
        edited(text, document => {
          document.extra = true;
        })
      ),
      /not a Meshwork settings file/
    );
    await rejects(
      read(
        edited(text, document => {
          document.version = 2;
        })
      ),
      /version is not supported/
    );
    await rejects(
      read(
        edited(text, document => {
          document.values = { [APP]: [] };
        })
      ),
      /values must be objects/
    );
    await rejects(
      read(
        edited(text, document => {
          (document.input as Record<string, unknown>).layers = [];
        })
      ),
      /Invalid input profile/
    );
    await rejects(
      read(
        edited(text, document => {
          const input = document.input as Record<string, unknown>;
          input.version = 1;
          input.touch = [
            {
              id: "fire",
              label: "Fire",
              x: 0,
              y: 0,
              width: 10,
              height: 10
            }
          ];
        })
      ),
      /Invalid input profile: version must be 2/
    );
    await rejects(
      read(
        edited(text, document => {
          (document.input as Record<string, unknown>).application =
            "@example/other";
        })
      ),
      /input profile belongs to another application/
    );
    await rejects(read(encoder.encode("{")), SyntaxError);
    await rejects(
      read(new Uint8Array(MAX_SETTINGS_FILE_BYTES + 1)),
      /exceeds 16 MiB/
    );
  });
});
