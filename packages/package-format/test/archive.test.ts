import { describe, expect, test } from "bun:test";
import { validateNmeshArchive } from "../src/index.js";
import { sha256 as sha256Bytes } from "../src/sha256.js";
import { sniffImage } from "../src/images.js";
import { readStrictZip, ZIP_LIMITS } from "../src/zip.js";
import { encoder, mutate, rulesArchive, zip } from "./archive-fixtures";

function rejection(bytes: Uint8Array): void {
  expect(validateNmeshArchive(bytes)).rejects.toThrow();
}

function bare(
  entries: readonly {
    name: string;
    bytes?: Uint8Array;
    method?: 0 | 8;
    flags?: number;
    rawCompressedBytes?: Uint8Array;
    localFlags?: number;
    localExtra?: Uint8Array;
    centralExtra?: Uint8Array;
    externalAttributes?: number;
    declaredCompressedSize?: number;
    declaredUncompressedSize?: number;
  }[]
): Uint8Array {
  return zip(
    entries.map(entry => ({
      ...entry,
      bytes: entry.bytes ?? encoder.encode("x")
    }))
  );
}

async function archiveFor(
  path: string,
  mediaType: string,
  payload: Uint8Array
): Promise<Uint8Array> {
  const digest = await sha256Bytes(payload);
  const manifest = encoder.encode(
    JSON.stringify({
      formatVersion: 1,
      apiVersion: 1,
      coreSemanticsVersion: 2,
      package: { id: "@meshwork/test-rules", version: "1.0.0", kind: "rules" },
      compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
      dependencies: [],
      files: {
        [path]: { sha256: digest, bytes: payload.byteLength, mediaType }
      },
      rules: {
        contract: "@meshwork/test-rules/v1",
        topologies: ["square"],
        defaults: path
      }
    })
  );
  return zip([
    { name: "manifest.json", bytes: manifest },
    { name: path, bytes: payload }
  ]);
}

function validPng(): Uint8Array {
  const png = new Uint8Array(33);
  png.set([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
    0x44, 0x52
  ]);
  png.set([0, 0, 0, 1, 0, 0, 0, 1], 16);
  return png;
}

async function closedSchemaArchive(
  kind: "game" | "rules",
  orphan?: {
    readonly name: string;
    readonly bytes: Uint8Array;
    readonly mediaType: "application/json" | "image/png";
  }
): Promise<Uint8Array> {
  const root = kind === "game" ? "game" : "rules";
  const primaryPath =
    kind === "game" ? "game/config.json" : "rules/defaults.json";
  const primaryBytes = encoder.encode("{}");
  const files: Record<
    string,
    { sha256: string; bytes: number; mediaType: string }
  > = {
    [primaryPath]: {
      sha256: await sha256Bytes(primaryBytes),
      bytes: primaryBytes.byteLength,
      mediaType: "application/json"
    }
  };
  const payloadEntries: { name: string; bytes: Uint8Array }[] = [
    { name: primaryPath, bytes: primaryBytes }
  ];
  if (orphan) {
    const orphanPath = `${root}/${orphan.name}`;
    files[orphanPath] = {
      sha256: await sha256Bytes(orphan.bytes),
      bytes: orphan.bytes.byteLength,
      mediaType: orphan.mediaType
    };
    payloadEntries.push({ name: orphanPath, bytes: orphan.bytes });
  }
  const kindSchema =
    kind === "game"
      ? {
          game: {
            gameId: "disk-flipping",
            rules: "@meshwork/test-rules",
            config: primaryPath,
            topology: "square",
            defaultResources: []
          }
        }
      : {
          rules: {
            contract: "@meshwork/test-rules/v1",
            topologies: ["square"],
            defaults: primaryPath
          }
        };
  const manifest = encoder.encode(
    JSON.stringify({
      formatVersion: 1,
      apiVersion: 1,
      coreSemanticsVersion: 2,
      package: {
        id: kind === "game" ? "@meshwork/test-game" : "@meshwork/test-rules",
        version: "1.0.0",
        kind
      },
      compatibility: { platformApi: ">=1 <2", coreSemantics: [2] },
      dependencies:
        kind === "game"
          ? [{ id: "@meshwork/test-rules", range: "1.0.0", role: "rules" }]
          : [],
      files,
      ...kindSchema
    })
  );
  return zip([{ name: "manifest.json", bytes: manifest }, ...payloadEntries]);
}

function dynamicSingleByteDeflate(): Uint8Array {
  const bytes: number[] = [];
  let bitOffset = 0;
  const writeBits = (value: number, count: number): void => {
    for (let index = 0; index < count; index += 1) {
      const byteOffset = bitOffset >>> 3;
      bytes[byteOffset] =
        (bytes[byteOffset] ?? 0) | (((value >>> index) & 1) << (bitOffset & 7));
      bitOffset += 1;
    }
  };

  writeBits(1, 1);
  writeBits(2, 2);
  writeBits(0, 5);
  writeBits(0, 5);
  writeBits(14, 4);
  const codeLengthCodeLengths = [
    0, 0, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1
  ];
  for (const length of codeLengthCodeLengths) writeBits(length, 3);

  writeBits(3, 2);
  writeBits(54, 7);
  writeBits(0, 1);
  writeBits(3, 2);
  writeBits(127, 7);
  writeBits(3, 2);
  writeBits(41, 7);
  writeBits(0, 1);
  writeBits(0, 1);
  writeBits(0, 1);
  writeBits(1, 1);
  return Uint8Array.from(bytes);
}

describe("nmesh archive identity and bytes", () => {
  test("STORE and DEFLATE preserve logical identity but not archive identity", async () => {
    const stored = await validateNmeshArchive(await rulesArchive(undefined, 0));
    const deflated = await validateNmeshArchive(
      await rulesArchive(undefined, 8)
    );
    expect(stored.packageDigest).toBe(deflated.packageDigest);
    expect(stored.archiveDigest).not.toBe(deflated.archiveDigest);
    expect(stored.payloads["rules/defaults.json"]).toEqual({ speed: 1 });
  });

  test("logical payload changes change both logical and archive identity", async () => {
    const first = await validateNmeshArchive(
      await rulesArchive(encoder.encode('{"speed":1}'))
    );
    const second = await validateNmeshArchive(
      await rulesArchive(encoder.encode('{"speed":2}'))
    );
    expect(first.packageDigest).not.toBe(second.packageDigest);
    expect(first.archiveDigest).not.toBe(second.archiveDigest);
  });

  test("does not retain or mutate the caller input", async () => {
    const source = await rulesArchive();
    const original = source.slice();
    const pending = validateNmeshArchive(source);
    source.fill(0);
    const validated = await pending;
    expect(validated.manifest.package.id).toBe("@meshwork/test-rules");
    expect(original).not.toEqual(source);
    const returned = validated.entries["rules/defaults.json"] as Uint8Array;
    returned[0] = 0;
    expect(original[0]).not.toBe(0);
  });

  test("honors a pre-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(
      validateNmeshArchive(await rulesArchive(), { signal: controller.signal })
    ).rejects.toHaveProperty("name", "AbortError");
  });

  test("rejects corruption and truncation", async () => {
    const valid = await rulesArchive();
    rejection(mutate(valid, 35, (valid[35] as number) ^ 1));
    rejection(valid.slice(0, -1));
    rejection(valid.slice(0, 10));
  });

  test("rejects an oversized raw archive before snapshot or hashing", () => {
    const oversized = new Uint8Array(ZIP_LIMITS.compressedBytes + 1);
    Object.defineProperty(oversized, "slice", {
      value: (): never => {
        throw new Error("oversized input was copied");
      }
    });
    expect(validateNmeshArchive(oversized)).rejects.toThrow(
      "raw archive byte quota exceeded"
    );
    expect(() => readStrictZip(oversized)).toThrow(
      "raw archive byte quota exceeded"
    );
  });
});

describe("strict ZIP envelope", () => {
  test.each(["../x", "/x", "C:/x", "a\\b", "a/./b", "a//b", "a/"])(
    "rejects non-normal path %s",
    path => {
      expect(() => readStrictZip(bare([{ name: path }]))).toThrow();
    }
  );

  test("rejects duplicates and ASCII case collisions", () => {
    expect(() => readStrictZip(bare([{ name: "a" }, { name: "a" }]))).toThrow();
    expect(() => readStrictZip(bare([{ name: "A" }, { name: "a" }]))).toThrow();
  });

  test("rejects encryption, descriptors, unsupported methods, extras, and symlinks", () => {
    expect(() => readStrictZip(bare([{ name: "a", flags: 0x0801 }]))).toThrow();
    expect(() => readStrictZip(bare([{ name: "a", flags: 0x0808 }]))).toThrow();
    expect(() =>
      readStrictZip(bare([{ name: "a", flags: 0x0800, localFlags: 0x0808 }]))
    ).toThrow();
    expect(() =>
      readStrictZip(bare([{ name: "a", localExtra: new Uint8Array([1]) }]))
    ).toThrow();
    expect(() =>
      readStrictZip(bare([{ name: "a", centralExtra: new Uint8Array([1]) }]))
    ).toThrow();
    expect(() =>
      readStrictZip(bare([{ name: "a", externalAttributes: 0xa000 << 16 }]))
    ).toThrow();
    const unsupportedMethod = mutate(
      mutate(bare([{ name: "a" }]), 8, 9),
      42,
      9
    );
    expect(() => readStrictZip(unsupportedMethod)).toThrow();
    expect(() => readStrictZip(mutate(bare([{ name: "a" }]), 4, 19))).toThrow();
    expect(() => readStrictZip(mutate(bare([{ name: "a" }]), 10, 1))).toThrow();
  });

  test("rejects ZIP64 and multidisk end records", () => {
    const valid = bare([{ name: "a" }]);
    const end = valid.byteLength - 22;
    const zip64 = valid.slice();
    zip64[end + 10] = 0xff;
    zip64[end + 11] = 0xff;
    expect(() => readStrictZip(zip64)).toThrow();
    const multidisk = valid.slice();
    multidisk[end + 4] = 1;
    expect(() => readStrictZip(multidisk)).toThrow();
  });

  test("rejects count, declared size, and compression-ratio abuse", () => {
    const tooMany = Array.from({ length: 257 }, (_, index) => ({
      name: `f${index}`
    }));
    expect(() => readStrictZip(bare(tooMany))).toThrow();
    expect(() =>
      readStrictZip(
        bare([{ name: "a", declaredUncompressedSize: 129 * 1024 * 1024 }])
      )
    ).toThrow();
    const bomb = new Uint8Array(20_000).fill(65);
    expect(() =>
      readStrictZip(zip([{ name: "a", bytes: bomb, method: 8 }]))
    ).toThrow();
    expect(() =>
      readStrictZip(
        zip([
          {
            name: "a",
            bytes: encoder.encode("ab"),
            method: 8,
            declaredUncompressedSize: 1
          }
        ])
      )
    ).toThrow();
  });

  test("accepts complete stored, fixed, and dynamic DEFLATE streams", () => {
    const payload = encoder.encode("A");
    const stored = new Uint8Array([0x01, 0x01, 0x00, 0xfe, 0xff, 0x41]);
    const fixed = new Uint8Array([0x73, 0x04, 0x00]);
    const dynamic = dynamicSingleByteDeflate();
    expect((stored[0]! >>> 1) & 3).toBe(0);
    expect((fixed[0]! >>> 1) & 3).toBe(1);
    expect((dynamic[0]! >>> 1) & 3).toBe(2);
    for (const rawCompressedBytes of [stored, fixed, dynamic]) {
      const [entry] = readStrictZip(
        bare([
          {
            name: "a",
            bytes: payload,
            method: 8,
            rawCompressedBytes
          }
        ])
      );
      expect(entry?.bytes).toEqual(payload);
    }
  });

  test("rejects reserved dynamic DEFLATE HLIT before tree decoding", () => {
    const reservedHlit = dynamicSingleByteDeflate();
    reservedHlit[0] = (reservedHlit[0]! & 0x07) | (30 << 3);
    expect(() =>
      readStrictZip(
        bare([
          {
            name: "a",
            bytes: encoder.encode("A"),
            method: 8,
            rawCompressedBytes: reservedHlit
          }
        ])
      )
    ).toThrow("Invalid nmesh ZIP: reserved DEFLATE HLIT value 287");
  });

  test("rejects suffix bytes in a declared raw-DEFLATE field", () => {
    expect(() =>
      readStrictZip(
        bare([
          {
            name: "a",
            bytes: encoder.encode("A"),
            method: 8,
            rawCompressedBytes: new Uint8Array([0x73, 0x04, 0x00, 0x41])
          }
        ])
      )
    ).toThrow();
  });

  test("rejects malformed and truncated stored, fixed, and dynamic streams", () => {
    const payload = encoder.encode("A");
    const complete = [
      new Uint8Array([0x01, 0x01, 0x00, 0xfe, 0xff, 0x41]),
      new Uint8Array([0x73, 0x04, 0x00]),
      dynamicSingleByteDeflate()
    ];
    for (const stream of complete) {
      expect(() =>
        readStrictZip(
          bare([
            {
              name: "a",
              bytes: payload,
              method: 8,
              rawCompressedBytes: stream.slice(0, -1)
            }
          ])
        )
      ).toThrow();
    }
    expect(() =>
      readStrictZip(
        bare([
          {
            name: "a",
            bytes: payload,
            method: 8,
            rawCompressedBytes: new Uint8Array([0x07])
          }
        ])
      )
    ).toThrow();
  });
});

describe("manifest and payload exhaustiveness", () => {
  test("rejects extra, missing, and unknown-root entries", async () => {
    rejection(
      await rulesArchive(undefined, 0, [
        { name: "rules/extra.json", bytes: encoder.encode("{}") }
      ])
    );
    const valid = readStrictZip(await rulesArchive());
    rejection(zip([{ name: "manifest.json", bytes: valid[0]!.bytes }]));
    rejection(
      await archiveFor(
        "other/defaults.json",
        "application/json",
        encoder.encode("{}")
      )
    );
  });

  test("accepts closed game and rules schemas and rejects correctly hashed orphan payloads", async () => {
    for (const kind of ["game", "rules"] as const) {
      const valid = await validateNmeshArchive(await closedSchemaArchive(kind));
      expect(valid.manifest.package.kind).toBe(kind);
      expect(Object.keys(valid.entries)).toEqual([
        kind === "game" ? "game/config.json" : "rules/defaults.json"
      ]);

      rejection(
        await closedSchemaArchive(kind, {
          name: "orphan.json",
          bytes: encoder.encode('{"hostile":true}'),
          mediaType: "application/json"
        })
      );
      rejection(
        await closedSchemaArchive(kind, {
          name: "orphan.png",
          bytes: validPng(),
          mediaType: "image/png"
        })
      );
    }
  });

  test.each([
    "rules/code.js",
    "rules/page.html",
    "rules/vector.svg",
    "rules/archive.nmesh",
    "rules/archive.zip"
  ])("rejects forbidden payload %s", async path => {
    rejection(await archiveFor(path, "application/json", encoder.encode("{}")));
  });

  test("rejects extension/media disagreement and invalid JSON signature", async () => {
    rejection(
      await archiveFor(
        "rules/defaults.png",
        "application/json",
        encoder.encode("{}")
      )
    );
    rejection(
      await archiveFor(
        "rules/defaults.json",
        "application/json",
        encoder.encode("<html>")
      )
    );
  });

  test("rejects file digest and byte declaration corruption", async () => {
    const valid = await rulesArchive();
    const entries = readStrictZip(valid);
    const payload = entries[1]!.bytes.slice();
    payload[1] = (payload[1] as number) ^ 1;
    rejection(
      zip([
        { name: "manifest.json", bytes: entries[0]!.bytes },
        { name: "rules/defaults.json", bytes: payload }
      ])
    );
  });

  test("enforces JSON depth and item quotas", async () => {
    rejection(
      zip([
        {
          name: "manifest.json",
          bytes: new Uint8Array(256 * 1024 + 1).fill(32)
        }
      ])
    );
    const deep = encoder.encode(`${"[".repeat(33)}0${"]".repeat(33)}`);
    rejection(await rulesArchive(deep));
    const items = encoder.encode(
      `[${Array.from({ length: 50_001 }, () => "0").join(",")}]`
    );
    rejection(await rulesArchive(items));
  });
});

describe("image metadata", () => {
  test("sniffs PNG dimensions and rejects signature and dimension limits", () => {
    const png = new Uint8Array(33);
    png.set([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
      0x44, 0x52
    ]);
    png.set([0, 0, 0, 2, 0, 0, 0, 3], 16);
    expect(sniffImage(png, "image/png")).toMatchObject({
      width: 2,
      height: 3
    });
    expect(() => sniffImage(mutate(png, 1, 0), "image/png")).toThrow();
    const wide = png.slice();
    wide.set([0, 0, 0x10, 1], 16);
    expect(() => sniffImage(wide, "image/png")).toThrow();
    const oversized = new Uint8Array(8 * 1024 * 1024 + 1);
    oversized.set(png);
    expect(() => sniffImage(oversized, "image/png")).toThrow();
  });

  test("sniffs WebP dimensions and rejects animation", () => {
    const webp = new Uint8Array(30);
    webp.set(encoder.encode("RIFF"), 0);
    webp.set([22, 0, 0, 0], 4);
    webp.set(encoder.encode("WEBPVP8X"), 8);
    webp.set([10, 0, 0, 0], 16);
    webp.set([0, 0, 0, 0, 1, 0, 0, 2, 0, 0], 20);
    expect(sniffImage(webp, "image/webp")).toMatchObject({
      width: 2,
      height: 3
    });
    const animated = webp.slice();
    animated[20] = 2;
    expect(() => sniffImage(animated, "image/webp")).toThrow();
    expect(() =>
      sniffImage(encoder.encode("not webp"), "image/webp")
    ).toThrow();
  });
});
