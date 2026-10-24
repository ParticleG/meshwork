import type { NmeshImageMetadata } from "./types.js";

const LIMITS = Object.freeze({
  encodedBytes: 8 * 1024 * 1024,
  width: 4096,
  height: 4096,
  pixels: 16 * 1024 * 1024
});
function fail(message: string): never {
  throw new Error(`Invalid nmesh image: ${message}`);
}
function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.byteLength) return false;
  for (let index = 0; index < text.length; index += 1)
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  return true;
}
function le32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}
function metadata(
  mediaType: "image/png" | "image/webp",
  width: number,
  height: number
): NmeshImageMetadata {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    fail("invalid dimensions");
  if (
    width > LIMITS.width ||
    height > LIMITS.height ||
    width * height > LIMITS.pixels
  )
    fail("dimension quota exceeded");
  return Object.freeze({ mediaType, width, height });
}

export function sniffImage(
  bytes: Uint8Array,
  mediaType: string
): NmeshImageMetadata {
  if (bytes.byteLength > LIMITS.encodedBytes)
    fail("encoded byte quota exceeded");
  if (mediaType === "image/png") {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (
      bytes.byteLength < 33 ||
      signature.some((byte, index) => bytes[index] !== byte) ||
      (((bytes[8] ?? 0) << 24) |
        ((bytes[9] ?? 0) << 16) |
        ((bytes[10] ?? 0) << 8) |
        (bytes[11] ?? 0)) !==
        13 ||
      !ascii(bytes, 12, "IHDR")
    )
      fail("PNG header mismatch");
    const width =
      ((bytes[16] ?? 0) * 0x1000000 +
        ((bytes[17] ?? 0) << 16) +
        ((bytes[18] ?? 0) << 8) +
        (bytes[19] ?? 0)) >>>
      0;
    const height =
      ((bytes[20] ?? 0) * 0x1000000 +
        ((bytes[21] ?? 0) << 16) +
        ((bytes[22] ?? 0) << 8) +
        (bytes[23] ?? 0)) >>>
      0;
    return metadata("image/png", width, height);
  }
  if (mediaType !== "image/webp") return fail("unsupported media type");
  if (
    bytes.byteLength < 20 ||
    !ascii(bytes, 0, "RIFF") ||
    !ascii(bytes, 8, "WEBP") ||
    le32(bytes, 4) + 8 !== bytes.byteLength
  )
    fail("WebP header mismatch");
  let offset = 12;
  let dimensions: readonly [number, number] | undefined;
  while (offset + 8 <= bytes.byteLength) {
    const size = le32(bytes, offset + 4);
    const data = offset + 8;
    const end = data + size;
    if (end > bytes.byteLength) fail("truncated WebP chunk");
    if (ascii(bytes, offset, "ANIM") || ascii(bytes, offset, "ANMF"))
      fail("animated WebP is forbidden");
    if (ascii(bytes, offset, "VP8X")) {
      if (size !== 10 || ((bytes[data] ?? 0) & 2) !== 0)
        fail("invalid or animated VP8X header");
      dimensions = [
        1 +
          (bytes[data + 4] ?? 0) +
          ((bytes[data + 5] ?? 0) << 8) +
          ((bytes[data + 6] ?? 0) << 16),
        1 +
          (bytes[data + 7] ?? 0) +
          ((bytes[data + 8] ?? 0) << 8) +
          ((bytes[data + 9] ?? 0) << 16)
      ];
    } else if (!dimensions && ascii(bytes, offset, "VP8 ")) {
      if (
        size < 10 ||
        bytes[data + 3] !== 0x9d ||
        bytes[data + 4] !== 1 ||
        bytes[data + 5] !== 0x2a
      )
        fail("invalid VP8 frame header");
      dimensions = [
        ((bytes[data + 6] ?? 0) | ((bytes[data + 7] ?? 0) << 8)) & 0x3fff,
        ((bytes[data + 8] ?? 0) | ((bytes[data + 9] ?? 0) << 8)) & 0x3fff
      ];
    } else if (!dimensions && ascii(bytes, offset, "VP8L")) {
      if (size < 5 || bytes[data] !== 0x2f) fail("invalid VP8L frame header");
      const packed = le32(bytes, data + 1);
      dimensions = [1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff)];
    }
    offset = end + (size & 1);
  }
  if (offset !== bytes.byteLength || !dimensions)
    fail("missing WebP image payload");
  return metadata("image/webp", dimensions[0], dimensions[1]);
}
