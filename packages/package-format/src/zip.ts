import { deflateSync, inflateSync } from "fflate";

export const ZIP_LIMITS = Object.freeze({
  entries: 256,
  compressedBytes: 32 * 1024 * 1024,
  uncompressedBytes: 128 * 1024 * 1024,
  expansionRatio: 100,
  pathBytes: 240
});
interface ZipEntry {
  readonly path: string;
  readonly method: 0 | 8;
  readonly bytes: Uint8Array;
}
interface Central {
  path: string;
  name: Uint8Array;
  version: number;
  flags: number;
  method: 0 | 8;
  modified: number;
  crc: number;
  compressed: number;
  uncompressed: number;
  offset: number;
}
const table = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  table[n] = value >>> 0;
}
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes)
    crc = (table[(crc ^ byte) & 255] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
class ReservedDeflateHlitError extends Error {}

function fail(message: string): never {
  throw new Error(`Invalid nmesh ZIP: ${message}`);
}
function range(bytes: Uint8Array, offset: number, length: number): void {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(length) ||
    offset < 0 ||
    length < 0 ||
    offset + length > bytes.byteLength
  )
    fail("truncated structure");
}
function u16(bytes: Uint8Array, offset: number): number {
  range(bytes, offset, 2);
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}
function u32(bytes: Uint8Array, offset: number): number {
  range(bytes, offset, 4);
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}
function path(raw: Uint8Array): string {
  if (
    raw.byteLength < 1 ||
    raw.byteLength > ZIP_LIMITS.pathBytes ||
    raw.some(byte => byte > 0x7e || byte < 0x20)
  )
    fail("entry paths must be printable ASCII within quota");
  const value = new TextDecoder("utf-8", { fatal: true }).decode(raw);
  if (
    value.startsWith("/") ||
    value.includes("\\") ||
    value.endsWith("/") ||
    /^[A-Za-z]:/.test(value) ||
    value.split("/").some(part => part === "" || part === "." || part === "..")
  )
    fail("entry path is not normalized");
  return value;
}
function flags(value: number): void {
  if (
    value & 1 ||
    value & 8 ||
    value & 0x40 ||
    value & 0x2000 ||
    value & ~(0x0800 | 0x0006)
  )
    fail("unsupported or unsafe general-purpose flags");
}

class DeflateBits {
  readonly #bytes: Uint8Array;
  #bitOffset = 0;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }

  read(count: number): number {
    if (
      count < 0 ||
      count > 16 ||
      this.#bitOffset + count > this.#bytes.byteLength * 8
    )
      fail("truncated DEFLATE payload");
    let value = 0;
    for (let index = 0; index < count; index += 1) {
      const offset = this.#bitOffset + index;
      value |=
        (((this.#bytes[offset >>> 3] as number) >>> (offset & 7)) & 1) << index;
    }
    this.#bitOffset += count;
    return value;
  }

  alignToByte(): void {
    this.#bitOffset = (this.#bitOffset + 7) & ~7;
  }

  get consumedBytes(): number {
    return (this.#bitOffset + 7) >>> 3;
  }
}

interface Huffman {
  readonly maxBits: number;
  readonly symbolsByLength: readonly ReadonlyMap<number, number>[];
}

function reverseBits(value: number, count: number): number {
  let reversed = 0;
  for (let index = 0; index < count; index += 1) {
    reversed = (reversed << 1) | (value & 1);
    value >>>= 1;
  }
  return reversed;
}

function huffman(lengths: readonly number[], allowEmpty = false): Huffman {
  const counts = new Uint16Array(16);
  let maxBits = 0;
  for (const length of lengths) {
    if (!Number.isInteger(length) || length < 0 || length > 15)
      fail("invalid DEFLATE Huffman code length");
    if (length > 0) {
      counts[length] = (counts[length] as number) + 1;
      maxBits = Math.max(maxBits, length);
    }
  }
  if (maxBits === 0) {
    if (!allowEmpty) fail("empty DEFLATE Huffman tree");
    return { maxBits: 0, symbolsByLength: [] };
  }
  let available = 1;
  for (let bits = 1; bits <= 15; bits += 1) {
    available = available * 2 - (counts[bits] as number);
    if (available < 0) fail("oversubscribed DEFLATE Huffman tree");
  }
  const nextCode = new Uint16Array(16);
  let code = 0;
  for (let bits = 1; bits <= 15; bits += 1) {
    code = (code + (counts[bits - 1] as number)) << 1;
    nextCode[bits] = code;
  }
  const symbolsByLength = Array.from<never, Map<number, number>>(
    { length: maxBits + 1 },
    () => new Map<number, number>()
  );
  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    const bits = lengths[symbol] as number;
    if (bits === 0) continue;
    const canonical = nextCode[bits] as number;
    nextCode[bits] = canonical + 1;
    symbolsByLength[bits]?.set(reverseBits(canonical, bits), symbol);
  }
  return { maxBits, symbolsByLength };
}

function decodeSymbol(reader: DeflateBits, tree: Huffman): number {
  let code = 0;
  for (let bits = 1; bits <= tree.maxBits; bits += 1) {
    code |= reader.read(1) << (bits - 1);
    const symbol = tree.symbolsByLength[bits]?.get(code);
    if (symbol !== undefined) return symbol;
  }
  return fail("invalid DEFLATE Huffman code");
}

const FIXED_LITERAL_LENGTHS = Object.freeze([
  ...Array.from({ length: 144 }, () => 8),
  ...Array.from({ length: 112 }, () => 9),
  ...Array.from({ length: 24 }, () => 7),
  ...Array.from({ length: 8 }, () => 8)
]);
const FIXED_DISTANCE_LENGTHS = Object.freeze(
  Array.from({ length: 32 }, () => 5)
);
const FIXED_LITERAL_TREE = huffman(FIXED_LITERAL_LENGTHS);
const FIXED_DISTANCE_TREE = huffman(FIXED_DISTANCE_LENGTHS);
const CODE_LENGTH_ORDER = Object.freeze([
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15
]);
const LENGTH_BASE = Object.freeze([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258
]);
const LENGTH_EXTRA = Object.freeze([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5,
  5, 5, 0
]);
const DISTANCE_BASE = Object.freeze([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577
]);
const DISTANCE_EXTRA = Object.freeze([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11,
  11, 12, 12, 13, 13
]);

function dynamicTrees(reader: DeflateBits): {
  literal: Huffman;
  distance: Huffman;
} {
  const literalCount = reader.read(5) + 257;
  if (literalCount > 286)
    throw new ReservedDeflateHlitError(
      `Invalid nmesh ZIP: reserved DEFLATE HLIT value ${literalCount}`
    );
  const distanceCount = reader.read(5) + 1;
  const codeLengthCount = reader.read(4) + 4;
  const codeLengthLengths = Array.from({ length: 19 }, () => 0);
  for (let index = 0; index < codeLengthCount; index += 1)
    codeLengthLengths[CODE_LENGTH_ORDER[index] as number] = reader.read(3);
  const codeLengthTree = huffman(codeLengthLengths);
  const lengths: number[] = [];
  const total = literalCount + distanceCount;
  while (lengths.length < total) {
    const symbol = decodeSymbol(reader, codeLengthTree);
    if (symbol <= 15) {
      lengths.push(symbol);
      continue;
    }
    let repeat: number;
    let value: number;
    if (symbol === 16) {
      if (lengths.length === 0) fail("invalid DEFLATE code-length repeat");
      repeat = reader.read(2) + 3;
      value = lengths[lengths.length - 1] as number;
    } else if (symbol === 17) {
      repeat = reader.read(3) + 3;
      value = 0;
    } else if (symbol === 18) {
      repeat = reader.read(7) + 11;
      value = 0;
    } else {
      return fail("invalid DEFLATE code-length symbol");
    }
    if (lengths.length + repeat > total)
      fail("DEFLATE code-length repeat exceeds tree");
    for (let index = 0; index < repeat; index += 1) lengths.push(value);
  }
  const literalLengths = lengths.slice(0, literalCount);
  if (literalLengths[256] === 0) fail("DEFLATE end code is missing");
  return {
    literal: huffman(literalLengths),
    distance: huffman(lengths.slice(literalCount), true)
  };
}

function consumeCompressedBlock(
  reader: DeflateBits,
  literalTree: Huffman,
  distanceTree: Huffman,
  produced: number,
  expectedSize: number
): number {
  for (;;) {
    const symbol = decodeSymbol(reader, literalTree);
    if (symbol < 256) {
      produced += 1;
    } else if (symbol === 256) {
      return produced;
    } else {
      if (symbol > 285) fail("reserved DEFLATE length symbol");
      const lengthIndex = symbol - 257;
      const length =
        (LENGTH_BASE[lengthIndex] as number) +
        reader.read(LENGTH_EXTRA[lengthIndex] as number);
      const distanceSymbol = decodeSymbol(reader, distanceTree);
      if (distanceSymbol > 29) fail("reserved DEFLATE distance symbol");
      const distance =
        (DISTANCE_BASE[distanceSymbol] as number) +
        reader.read(DISTANCE_EXTRA[distanceSymbol] as number);
      if (distance > produced) fail("invalid DEFLATE back-reference");
      produced += length;
    }
    if (produced > expectedSize) fail("uncompressed size mismatch");
  }
}

function validateDeflate(compressed: Uint8Array, expectedSize: number): void {
  const reader = new DeflateBits(compressed);
  let produced = 0;
  let final = 0;
  do {
    final = reader.read(1);
    const type = reader.read(2);
    if (type === 0) {
      reader.alignToByte();
      const length = reader.read(16);
      if ((length ^ 0xffff) !== reader.read(16))
        fail("invalid DEFLATE stored block length");
      for (let index = 0; index < length; index += 1) reader.read(8);
      produced += length;
      if (produced > expectedSize) fail("uncompressed size mismatch");
      continue;
    }
    if (type === 3) fail("reserved DEFLATE block type");
    const trees =
      type === 1
        ? { literal: FIXED_LITERAL_TREE, distance: FIXED_DISTANCE_TREE }
        : dynamicTrees(reader);
    produced = consumeCompressedBlock(
      reader,
      trees.literal,
      trees.distance,
      produced,
      expectedSize
    );
  } while (final === 0);
  if (produced !== expectedSize) fail("uncompressed size mismatch");
  if (reader.consumedBytes !== compressed.byteLength)
    fail("trailing bytes in DEFLATE payload");
}

export function readStrictZip(
  bytes: Uint8Array,
  signal?: AbortSignal
): readonly ZipEntry[] {
  signal?.throwIfAborted();
  if (bytes.byteLength > ZIP_LIMITS.compressedBytes)
    fail("raw archive byte quota exceeded");
  if (bytes.byteLength < 22) fail("truncated end record");
  const end = bytes.byteLength - 22;
  if (u32(bytes, end) !== 0x06054b50 || u16(bytes, end + 20) !== 0)
    fail("archive comment, trailing bytes, or missing end record");
  if (u16(bytes, end + 4) !== 0 || u16(bytes, end + 6) !== 0)
    fail("multidisk archives are forbidden");
  const count = u16(bytes, end + 10);
  const diskCount = u16(bytes, end + 8);
  const centralSize = u32(bytes, end + 12);
  const centralOffset = u32(bytes, end + 16);
  if (
    count === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff
  )
    fail("ZIP64 is forbidden");
  if (count < 1 || count > ZIP_LIMITS.entries || count !== diskCount)
    fail("archive entry count is invalid");
  if (centralOffset + centralSize !== end)
    fail("central directory bounds mismatch");
  const entries: Central[] = [];
  const exact = new Set<string>();
  const folded = new Set<string>();
  let cursor = centralOffset;
  let totalCompressed = 0;
  let totalUncompressed = 0;
  for (let index = 0; index < count; index += 1) {
    signal?.throwIfAborted();
    range(bytes, cursor, 46);
    if (u32(bytes, cursor) !== 0x02014b50)
      fail("invalid central directory header");
    const flag = u16(bytes, cursor + 8);
    flags(flag);
    const method = u16(bytes, cursor + 10);
    if (method !== 0 && method !== 8) fail("unsupported compression method");
    const compressed = u32(bytes, cursor + 20);
    const uncompressed = u32(bytes, cursor + 24);
    const nameLength = u16(bytes, cursor + 28);
    const extra = u16(bytes, cursor + 30);
    const comment = u16(bytes, cursor + 32);
    const disk = u16(bytes, cursor + 34);
    const external = u32(bytes, cursor + 38);
    const offset = u32(bytes, cursor + 42);
    if (
      [compressed, uncompressed, offset].includes(0xffffffff) ||
      disk === 0xffff
    )
      fail("ZIP64 is forbidden");
    if (extra !== 0 || comment !== 0 || disk !== 0)
      fail("extras, comments, and multidisk entries are forbidden");
    const fileType = (external >>> 16) & 0xf000;
    if (fileType !== 0 && fileType !== 0x8000)
      fail("non-regular ZIP entries are forbidden");
    range(bytes, cursor + 46, nameLength);
    const name = bytes.slice(cursor + 46, cursor + 46 + nameLength);
    const decoded = path(name);
    if (exact.has(decoded) || folded.has(decoded.toLowerCase()))
      fail("duplicate or case-colliding entry path");
    exact.add(decoded);
    folded.add(decoded.toLowerCase());
    totalCompressed += compressed;
    totalUncompressed += uncompressed;
    if (
      totalCompressed > ZIP_LIMITS.compressedBytes ||
      totalUncompressed > ZIP_LIMITS.uncompressedBytes
    )
      fail("archive byte quota exceeded");
    if (
      uncompressed > 0 &&
      (compressed === 0 ||
        uncompressed / compressed > ZIP_LIMITS.expansionRatio)
    )
      fail("entry expansion ratio exceeded");
    entries.push({
      path: decoded,
      name,
      version: u16(bytes, cursor + 6),
      flags: flag,
      method,
      modified: u32(bytes, cursor + 12),
      crc: u32(bytes, cursor + 16),
      compressed,
      uncompressed,
      offset
    });
    cursor += 46 + nameLength;
  }
  if (
    cursor !== end ||
    (totalUncompressed > 0 &&
      (totalCompressed === 0 ||
        totalUncompressed / totalCompressed > ZIP_LIMITS.expansionRatio))
  )
    fail("central directory size or expansion ratio mismatch");
  const output = new Map<string, ZipEntry>();
  let local = 0;
  for (const entry of [...entries].sort((a, b) => a.offset - b.offset)) {
    signal?.throwIfAborted();
    if (entry.offset !== local)
      fail("overlapping, reordered, or padded local entries");
    range(bytes, local, 30);
    if (u32(bytes, local) !== 0x04034b50) fail("invalid local file header");
    const nameLength = u16(bytes, local + 26);
    if (u16(bytes, local + 28) !== 0) fail("local extra fields are forbidden");
    if (
      u16(bytes, local + 4) !== entry.version ||
      u16(bytes, local + 6) !== entry.flags ||
      u16(bytes, local + 8) !== entry.method ||
      u32(bytes, local + 10) !== entry.modified ||
      u32(bytes, local + 14) !== entry.crc ||
      u32(bytes, local + 18) !== entry.compressed ||
      u32(bytes, local + 22) !== entry.uncompressed
    )
      fail("local and central metadata mismatch");
    range(bytes, local + 30, nameLength + entry.compressed);
    const localName = bytes.subarray(local + 30, local + 30 + nameLength);
    if (
      nameLength !== entry.name.byteLength ||
      localName.some((byte, index) => byte !== entry.name[index])
    )
      fail("local and central names mismatch");
    const dataOffset = local + 30 + nameLength;
    const compressed = bytes.subarray(
      dataOffset,
      dataOffset + entry.compressed
    );
    let content: Uint8Array;
    try {
      if (entry.method === 8) validateDeflate(compressed, entry.uncompressed);
      content =
        entry.method === 0
          ? Uint8Array.from(compressed)
          : inflateSync(compressed, {
              out: new Uint8Array(entry.uncompressed + 1)
            });
    } catch (error) {
      if (error instanceof ReservedDeflateHlitError) throw error;
      return fail("invalid DEFLATE payload");
    }
    if (
      content.byteLength !== entry.uncompressed ||
      crc32(content) !== entry.crc
    )
      fail("uncompressed size or CRC-32 mismatch");
    output.set(
      entry.path,
      Object.freeze({ path: entry.path, method: entry.method, bytes: content })
    );
    local = dataOffset + entry.compressed;
  }
  if (local !== centralOffset) fail("local entry region mismatch");
  return Object.freeze(entries.map(entry => output.get(entry.path)!));
}

function put16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}
function put32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value, true);
}
export function writeStrictZip(
  input: readonly { readonly path: string; readonly bytes: Uint8Array }[]
): Uint8Array {
  if (input.length < 1 || input.length > ZIP_LIMITS.entries)
    throw new RangeError("ZIP entry count is outside quota");
  const encoder = new TextEncoder();
  let localSize = 0;
  let centralSize = 0;
  let uncompressedSize = 0;
  const prepared = input.map(({ path, bytes }) => {
    uncompressedSize += bytes.byteLength;
    if (uncompressedSize > ZIP_LIMITS.uncompressedBytes)
      throw new RangeError("deterministic archive exceeds uncompressed quota");
    const name = encoder.encode(path);
    const deflated = deflateSync(bytes, { level: 9 });
    const store =
      bytes.byteLength > deflated.byteLength * ZIP_LIMITS.expansionRatio;
    const content = store ? bytes : deflated;
    localSize += 30 + name.byteLength + content.byteLength;
    centralSize += 46 + name.byteLength;
    if (localSize + centralSize + 22 > ZIP_LIMITS.compressedBytes)
      throw new RangeError("deterministic archive exceeds raw archive quota");
    return {
      name,
      content,
      method: store ? 0 : 8,
      uncompressed: bytes.byteLength,
      crc: crc32(bytes)
    };
  });
  const total = localSize + centralSize + 22;
  const output = new Uint8Array(total);
  const view = new DataView(output.buffer);
  let offset = 0;
  const offsets: number[] = [];
  for (const entry of prepared) {
    offsets.push(offset);
    put32(view, offset, 0x04034b50);
    put16(view, offset + 4, 20);
    put16(view, offset + 6, 0x0800);
    put16(view, offset + 8, entry.method);
    put32(view, offset + 10, 0x00210000);
    put32(view, offset + 14, entry.crc);
    put32(view, offset + 18, entry.content.byteLength);
    put32(view, offset + 22, entry.uncompressed);
    put16(view, offset + 26, entry.name.byteLength);
    output.set(entry.name, offset + 30);
    output.set(entry.content, offset + 30 + entry.name.byteLength);
    offset += 30 + entry.name.byteLength + entry.content.byteLength;
  }
  const central = offset;
  prepared.forEach((entry, index) => {
    put32(view, offset, 0x02014b50);
    put16(view, offset + 4, 0x0314);
    put16(view, offset + 6, 20);
    put16(view, offset + 8, 0x0800);
    put16(view, offset + 10, entry.method);
    put32(view, offset + 12, 0x00210000);
    put32(view, offset + 16, entry.crc);
    put32(view, offset + 20, entry.content.byteLength);
    put32(view, offset + 24, entry.uncompressed);
    put16(view, offset + 28, entry.name.byteLength);
    put32(view, offset + 38, 0x81a40000);
    put32(view, offset + 42, offsets[index]!);
    output.set(entry.name, offset + 46);
    offset += 46 + entry.name.byteLength;
  });
  put32(view, offset, 0x06054b50);
  put16(view, offset + 8, prepared.length);
  put16(view, offset + 10, prepared.length);
  put32(view, offset + 12, offset - central);
  put32(view, offset + 16, central);
  return output;
}
