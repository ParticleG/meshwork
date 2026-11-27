import { describe, expect, test } from "bun:test";
import { validateNmeshArchive } from "../src/index.js";
import { sniffImage } from "../src/images.js";
import { readStrictZip, ZIP_LIMITS } from "../src/zip.js";
import {
  assetsArchive,
  encoder,
  fixtureArchive,
  mutate,
  packageDescriptor,
  wasmHeader,
  zip,
  type FixtureEntry
} from "./archive-fixtures.js";

async function rejection(bytes: Uint8Array, message?: string): Promise<void> {
  await expect(validateNmeshArchive(bytes)).rejects.toThrow(message);
}

function bare(
  entries: readonly (Omit<FixtureEntry, "bytes"> & {
    readonly bytes?: Uint8Array;
  })[]
): Uint8Array {
  return zip(
    entries.map(entry => ({
      ...entry,
      bytes: entry.bytes ?? encoder.encode("x")
    }))
  );
}

function dataEntry(bytes: Uint8Array = encoder.encode("{}")) {
  return { name: "data.json", bytes, mediaType: "application/json" as const };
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
    const stored = await validateNmeshArchive(assetsArchive(undefined, 0));
    const deflated = await validateNmeshArchive(assetsArchive(undefined, 8));
    expect(stored.packageDigest).toBe(deflated.packageDigest);
    expect(stored.archiveDigest).not.toBe(deflated.archiveDigest);
    expect(stored.payloads["data.json"]).toEqual({ speed: 1 });
  });

  test("logical payload changes change both logical and archive identity", async () => {
    const first = await validateNmeshArchive(
      assetsArchive(encoder.encode('{"speed":1}'))
    );
    const second = await validateNmeshArchive(
      assetsArchive(encoder.encode('{"speed":2}'))
    );
    expect(first.packageDigest).not.toBe(second.packageDigest);
    expect(first.archiveDigest).not.toBe(second.archiveDigest);
  });

  test("does not retain caller input or expose mutable validated entry buffers", async () => {
    const source = assetsArchive();
    const original = source.slice();
    const pending = validateNmeshArchive(source);
    source.fill(0);
    const validated = await pending;
    expect(validated.manifest.package.id).toBe("@fixture/assets");
    expect(original).not.toEqual(source);
    const returned = validated.entries["data.json"]!;
    returned.fill(0);
    expect(validated.entries["data.json"]).toEqual(
      encoder.encode('{"speed":1}')
    );
  });

  test("honors a pre-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      validateNmeshArchive(assetsArchive(), { signal: controller.signal })
    ).rejects.toHaveProperty("name", "AbortError");
  });

  test("rejects corruption and truncation", async () => {
    const valid = assetsArchive();
    await rejection(mutate(valid, 35, (valid[35] as number) ^ 1));
    await rejection(valid.slice(0, -1));
    await rejection(valid.slice(0, 10));
  });

  test("rejects an oversized raw archive before snapshot or hashing", async () => {
    const oversized = new Uint8Array(ZIP_LIMITS.compressedBytes + 1);
    Object.defineProperty(oversized, "slice", {
      value: (): never => {
        throw new Error("oversized input was copied");
      }
    });
    await expect(validateNmeshArchive(oversized)).rejects.toThrow(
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

describe("manifest and payload validation", () => {
  test("rejects extra, missing, and substituting unlisted entries", async () => {
    await rejection(
      assetsArchive(undefined, 0, [
        { name: "extra.json", bytes: encoder.encode("{}") }
      ]),
      "file count does not match"
    );
    const [manifest, data] = readStrictZip(assetsArchive());
    const descriptor = { name: "manifest.json", bytes: manifest!.bytes };
    await rejection(zip([descriptor]), "file count does not match");
    await rejection(
      zip([descriptor, { name: "other.json", bytes: data!.bytes }]),
      "listed entry is missing: data.json"
    );
  });

  test("validates supplemental executable and asset payloads by media type", async () => {
    const executable = await validateNmeshArchive(
      fixtureArchive(packageDescriptor("template", "main.wasm"), [
        { name: "main.wasm", bytes: wasmHeader, mediaType: "application/wasm" },
        {
          name: "modules/helper.js",
          bytes: encoder.encode("export default '✓'"),
          mediaType: "text/javascript"
        },
        { ...dataEntry(encoder.encode("[1,2]")), name: "modules/data.json" }
      ])
    );
    expect(executable.manifest.entry).toBe("main.wasm");
    expect(executable.entries["main.wasm"]).toEqual(wasmHeader);
    expect(executable.payloads["modules/data.json"]).toEqual([1, 2]);
    expect(executable.payloads["modules/helper.js"]).toBeUndefined();

    const assets = await validateNmeshArchive(
      fixtureArchive(packageDescriptor(), [
        dataEntry(),
        { name: "images/board.png", bytes: validPng(), mediaType: "image/png" }
      ])
    );
    expect(assets.images["images/board.png"]).toEqual({
      width: 1,
      height: 1,
      mediaType: "image/png"
    });
  });

  test.each(["page.html", "vector.svg", "archive.nmesh", "archive.zip"])(
    "rejects forbidden asset payload %s",
    async name => {
      await rejection(
        fixtureArchive(packageDescriptor(), [
          dataEntry(),
          { ...dataEntry(), name }
        ]),
        "forbidden or unsupported media"
      );
    }
  );

  test("rejects extension/media disagreement for executable entry", async () => {
    await rejection(
      fixtureArchive(packageDescriptor("application"), [
        { ...dataEntry(), name: "main.js" }
      ]),
      "mediaType does not match its path"
    );
  });

  test("rejects invalid JavaScript UTF-8", async () => {
    await rejection(
      fixtureArchive(packageDescriptor("application"), [
        {
          name: "main.js",
          bytes: Uint8Array.of(0xc0, 0x80),
          mediaType: "text/javascript"
        }
      ]),
      "JavaScript is not valid UTF-8"
    );
  });

  test.each([
    ["truncated", wasmHeader.slice(0, 7)],
    ["wrong magic", mutate(wasmHeader, 0, 1)],
    ["wrong version", mutate(wasmHeader, 4, 2)]
  ] as const)("rejects WebAssembly header with %s", async (_, bytes) => {
    await rejection(
      fixtureArchive(packageDescriptor("lib", "main.wasm"), [
        { name: "main.wasm", bytes, mediaType: "application/wasm" }
      ]),
      "WebAssembly magic or version is invalid"
    );
  });

  test("rejects v1 archives, duplicate manifest keys, and non-JSON payloads", async () => {
    await rejection(
      zip([
        { name: "manifest.json", bytes: encoder.encode('{"formatVersion":1}') }
      ]),
      "unsupported format version"
    );
    await rejection(
      zip([
        {
          name: "manifest.json",
          bytes: encoder.encode('{"formatVersion":2,"formatVersion":2}')
        }
      ]),
      "duplicate object key"
    );
    await rejection(assetsArchive(encoder.encode("<html>")), "Invalid JSON");
    await rejection(
      assetsArchive(encoder.encode('{"x":1,"x":2}')),
      "duplicate object key"
    );
  });

  test("rejects file digest and byte declaration corruption", async () => {
    const [manifest, data] = readStrictZip(assetsArchive());
    const descriptor = { name: "manifest.json", bytes: manifest!.bytes };
    await rejection(
      zip([
        descriptor,
        { name: "data.json", bytes: mutate(data!.bytes, 1, 0) }
      ]),
      "SHA-256 mismatch"
    );
    await rejection(
      zip([descriptor, { name: "data.json", bytes: data!.bytes.slice(1) }]),
      "file byte length mismatch"
    );
  });

  test("enforces JSON depth and item quotas", async () => {
    await rejection(
      zip([
        {
          name: "manifest.json",
          bytes: new Uint8Array(256 * 1024 + 1).fill(32)
        }
      ])
    );
    const deep = encoder.encode(`${"[".repeat(33)}0${"]".repeat(33)}`);
    await rejection(
      assetsArchive(deep),
      "JSON nesting depth exceeds the limit"
    );
    const items = encoder.encode(
      `[${Array.from({ length: 50_001 }, () => "0").join(",")}]`
    );
    await rejection(assetsArchive(items), "JSON item count exceeds the limit");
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
