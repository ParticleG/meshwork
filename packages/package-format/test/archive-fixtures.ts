import { deflateSync } from "fflate";
import { sha256 as sha256Bytes } from "../src/sha256.js";
import type {
  NmeshAuthorManifest,
  NmeshEntry,
  NmeshMediaType,
  NmeshPackageKind
} from "../src/types.js";

export interface FixtureEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly method?: 0 | 8;
  readonly flags?: number;
  readonly rawCompressedBytes?: Uint8Array;
  readonly localFlags?: number;
  readonly localExtra?: Uint8Array;
  readonly centralExtra?: Uint8Array;
  readonly externalAttributes?: number;
  readonly declaredCompressedSize?: number;
  readonly declaredUncompressedSize?: number;
}

const encoder = new TextEncoder();
const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  CRC_TABLE[index] = value >>> 0;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes)
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function put16(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value;
  target[offset + 1] = value >>> 8;
}

function put32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value;
  target[offset + 1] = value >>> 8;
  target[offset + 2] = value >>> 16;
  target[offset + 3] = value >>> 24;
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(
    parts.reduce((sum, part) => sum + part.byteLength, 0)
  );
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

export function zip(entries: readonly FixtureEntry[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let localOffset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const method = entry.method ?? 0;
    const flags = entry.flags ?? 0x0800;
    const localFlags = entry.localFlags ?? flags;
    const compressed =
      entry.rawCompressedBytes ??
      (method === 8 ? deflateSync(entry.bytes, { level: 9 }) : entry.bytes);
    const crc = crc32(entry.bytes);
    const compressedSize =
      entry.declaredCompressedSize ?? compressed.byteLength;
    const uncompressedSize =
      entry.declaredUncompressedSize ?? entry.bytes.byteLength;
    const localExtra = entry.localExtra ?? new Uint8Array();
    const local = new Uint8Array(
      30 + name.byteLength + localExtra.byteLength + compressed.byteLength
    );
    put32(local, 0, 0x04034b50);
    put16(local, 4, 20);
    put16(local, 6, localFlags);
    put16(local, 8, method);
    put32(local, 14, crc);
    put32(local, 18, compressedSize);
    put32(local, 22, uncompressedSize);
    put16(local, 26, name.byteLength);
    put16(local, 28, localExtra.byteLength);
    local.set(name, 30);
    local.set(localExtra, 30 + name.byteLength);
    local.set(compressed, 30 + name.byteLength + localExtra.byteLength);
    locals.push(local);

    const centralExtra = entry.centralExtra ?? new Uint8Array();
    const central = new Uint8Array(
      46 + name.byteLength + centralExtra.byteLength
    );
    put32(central, 0, 0x02014b50);
    put16(central, 4, 0x0314);
    put16(central, 6, 20);
    put16(central, 8, flags);
    put16(central, 10, method);
    put32(central, 16, crc);
    put32(central, 20, compressedSize);
    put32(central, 24, uncompressedSize);
    put16(central, 28, name.byteLength);
    put16(central, 30, centralExtra.byteLength);
    put32(central, 38, entry.externalAttributes ?? 0x8000 << 16);
    put32(central, 42, localOffset);
    central.set(name, 46);
    central.set(centralExtra, 46 + name.byteLength);
    centrals.push(central);
    localOffset += local.byteLength;
  }
  const localBytes = join(locals);
  const centralBytes = join(centrals);
  const end = new Uint8Array(22);
  put32(end, 0, 0x06054b50);
  put16(end, 8, entries.length);
  put16(end, 10, entries.length);
  put32(end, 12, centralBytes.byteLength);
  put32(end, 16, localBytes.byteLength);
  return join([localBytes, centralBytes, end]);
}

export const wasmHeader = Uint8Array.of(0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0);

export function packageDescriptor(
  kind: NmeshPackageKind = "assets",
  entry: NmeshEntry = kind === "assets" ? "data.json" : "main.js"
): NmeshAuthorManifest {
  return {
    formatVersion: 2,
    package: { id: `@fixture/${kind}`, version: "1.0.0", kind },
    ...(kind === "application" ? { abi: 2 } : {}),
    entry,
    dependencies: {}
  };
}

export interface PayloadEntry extends FixtureEntry {
  readonly mediaType: NmeshMediaType;
}

export function fixtureArchive(
  descriptor: NmeshAuthorManifest,
  payloads: readonly PayloadEntry[],
  extraEntries: readonly FixtureEntry[] = [],
  manifestMethod: 0 | 8 = 0
): Uint8Array {
  const files = Object.fromEntries(
    payloads.map(file => [
      file.name,
      {
        sha256: sha256Bytes(file.bytes),
        bytes: file.bytes.byteLength,
        mediaType: file.mediaType
      }
    ])
  );
  const manifest = encoder.encode(JSON.stringify({ ...descriptor, files }));
  return zip([
    { name: "manifest.json", bytes: manifest, method: manifestMethod },
    ...payloads,
    ...extraEntries
  ]);
}

export function assetsArchive(
  data: Uint8Array = encoder.encode('{"speed":1}'),
  method: 0 | 8 = 0,
  extraEntries: readonly FixtureEntry[] = []
): Uint8Array {
  return fixtureArchive(
    packageDescriptor(),
    [{ name: "data.json", bytes: data, mediaType: "application/json", method }],
    extraEntries,
    method
  );
}

export function mutate(
  bytes: Uint8Array,
  offset: number,
  value: number
): Uint8Array {
  const changed = bytes.slice();
  changed[offset] = value;
  return changed;
}

export { encoder };
