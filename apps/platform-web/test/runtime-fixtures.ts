import {
  packNmesh,
  validateNmeshArchive,
  type NmeshBinarySetting,
  type NmeshDependency,
  type NmeshImageSetting,
  type NmeshSettings,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";

const encoder = new TextEncoder();

/** A version 1.0.0 package with a stub entry; applications target runtime interface 2 unless `abi` says otherwise. */
export async function pack(options: {
  id: string;
  kind?: "application" | "lib";
  abi?: number;
  settings?: NmeshSettings;
  files?: Record<string, Uint8Array>;
  dependencies?: Record<string, NmeshDependency>;
}): Promise<ValidatedNmeshPackage> {
  const kind = options.kind ?? "application";
  const { bytes } = await packNmesh({
    manifest: {
      formatVersion: 2,
      package: { id: options.id, version: "1.0.0", kind },
      ...(kind === "application" ? { abi: options.abi ?? 2 } : {}),
      entry: "main.js",
      dependencies: options.dependencies ?? {},
      ...(options.settings ? { settings: options.settings } : {})
    },
    files: {
      "main.js": encoder.encode("export const initial = () => 0;"),
      ...options.files
    }
  });
  return validateNmeshArchive(bytes);
}

export function blobSpec(
  pkg: ValidatedNmeshPackage,
  key: string
): NmeshImageSetting | NmeshBinarySetting {
  const spec = pkg.manifest.settings?.[key];
  if (spec?.type !== "image" && spec?.type !== "binary")
    throw new Error(`${key} is not an image or binary setting`);
  return spec;
}

/** A PNG signature and IHDR chunk; hosts read dimensions without decoding pixels. */
export function png(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  bytes.set(encoder.encode("IHDR"), 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

/** A WebP container holding one chunk, padded to an even size. */
export function webp(
  chunk: "VP8 " | "VP8L" | "VP8X",
  data: readonly number[]
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(20 + data.length + (data.length % 2));
  const view = new DataView(bytes.buffer);
  bytes.set(encoder.encode(`RIFF....WEBP${chunk}`));
  view.setUint32(4, bytes.length - 8, true);
  view.setUint32(16, data.length, true);
  bytes.set(data, 20);
  return bytes;
}

export function vp8l(width: number, height: number): Uint8Array<ArrayBuffer> {
  const packed = (width - 1) | ((height - 1) << 14);
  return webp("VP8L", [
    0x2f,
    packed & 0xff,
    (packed >>> 8) & 0xff,
    (packed >>> 16) & 0xff,
    packed >>> 24
  ]);
}
