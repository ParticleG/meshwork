import type {
  NmeshSettingSpec,
  ValidatedNmeshPackage
} from "@meshwork/package-format";
import {
  checkStoredValue,
  createBlobValue,
  type StoredSettingValue
} from "./settings";

function hasData(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.hasOwn(value, "data")
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // Chunks keep the argument count of String.fromCharCode bounded.
  for (let offset = 0; offset < bytes.byteLength; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string, size: number): Uint8Array | undefined {
  if (
    text.length !== Math.ceil(size / 3) * 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(text)
  )
    return undefined;
  const binary = atob(text);
  if (binary.length !== size) return undefined;
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Only user blob bytes need conversion. A JSON setting may itself have a `data` field. */
export function encodeValue(value: StoredSettingValue): unknown {
  return hasData(value) && value.data instanceof Uint8Array
    ? { ...value, data: toBase64(value.data) }
    : value;
}

/** Decode a file value according to its pinned declaration, remeasuring user blob bytes and metadata. */
export async function decodeValue(
  pkg: ValidatedNmeshPackage,
  spec: NmeshSettingSpec,
  raw: unknown
): Promise<StoredSettingValue | undefined> {
  if ((spec.type !== "image" && spec.type !== "binary") || !hasData(raw))
    return checkStoredValue(pkg, spec, raw) ? raw : undefined;

  const { data, ...described } = raw;
  const { bytes: size, mediaType } = described;
  if (
    typeof data !== "string" ||
    typeof mediaType !== "string" ||
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size < 0 ||
    size > spec.maxBytes
  )
    return undefined;
  const bytes = fromBase64(data, size);
  if (bytes === undefined) return undefined;
  try {
    const value = await createBlobValue(spec, bytes, mediaType);
    // Exactly the described fields, each equal to what the bytes measure.
    const measured = Object.entries(value).filter(
      ([field]) => field !== "data"
    );
    return measured.length === Object.keys(described).length &&
      measured.every(([field, actual]) => described[field] === actual) &&
      checkStoredValue(pkg, spec, value)
      ? value
      : undefined;
  } catch {
    return undefined; // Not a valid file within the declaration's bounds.
  }
}
