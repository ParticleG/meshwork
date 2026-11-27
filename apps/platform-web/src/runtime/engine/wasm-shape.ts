import { utf8 } from "./protocol";

// Scalar signature codes used internally by the QuickJS numeric adapter.
export type WasmScalar = "i" | "j" | "f" | "d";
export interface WasmSignature {
  readonly params: string;
  readonly result: WasmScalar | "";
}

export interface WasmImport {
  readonly specifier: string;
  readonly name: string;
  readonly signature: WasmSignature;
}
export interface WasmShape {
  readonly imports: readonly WasmImport[];
  readonly functions: ReadonlyMap<string, WasmSignature>;
  readonly exportsMemory: boolean;
  readonly memoryPages: number;
  readonly tableEntries: number;
}

const MAX_MEMORY_PAGES = 128;
const MAX_TABLE_ENTRIES = 4_096;
const MAX_TYPES = 512;
const MAX_FUNCTIONS = 4_096;
const MAX_LINKS = 128;
const MAX_PARAMS = 32;
const HEADER = [0, 97, 115, 109, 1, 0, 0, 0];

class Reader {
  #pos = 0;
  constructor(private readonly bytes: Uint8Array<ArrayBuffer>) {}

  get done(): boolean {
    return this.#pos === this.bytes.length;
  }

  byte(): number {
    const byte = this.bytes[this.#pos++];
    if (byte === undefined) throw new Error("Truncated Wasm binary");
    return byte;
  }

  u32(): number {
    let value = 0;
    for (let i = 0; i < 5; i += 1) {
      const byte = this.byte();
      if (i === 4 && byte > 15) break;
      value += (byte & 127) * 2 ** (7 * i);
      if (byte < 128) return value;
    }
    throw new Error("Invalid Wasm unsigned integer");
  }

  take(size: number): Uint8Array<ArrayBuffer> {
    const end = this.#pos + size;
    if (end > this.bytes.length) throw new Error("Truncated Wasm section");
    const result = this.bytes.subarray(this.#pos, end);
    this.#pos = end;
    return result;
  }

  count(limit: number): number {
    const count = this.u32();
    if (count > limit)
      throw new RangeError("Wasm section exceeds its item limit");
    return count;
  }

  name(): string {
    const name = utf8.decode(this.take(this.count(240)));
    if (name.includes("\0"))
      throw new Error("Wasm names cannot contain a null byte");
    return name;
  }
}

function scalar(reader: Reader): WasmScalar {
  switch (reader.byte()) {
    case 0x7f:
      return "i";
    case 0x7e:
      return "j";
    case 0x7d:
      return "f";
    case 0x7c:
      return "d";
    default:
      throw new Error(
        "Only scalar numeric Wasm function signatures are supported"
      );
  }
}

function limits(reader: Reader, max: number, resource: string): number {
  // Only a 32-bit, non-shared limit with an explicit maximum is accepted.
  if (reader.u32() !== 1)
    throw new Error(
      `Wasm ${resource} requires an explicit non-shared 32-bit maximum`
    );
  const minimum = reader.u32();
  const maximum = reader.u32();
  if (minimum > maximum || maximum > max)
    throw new RangeError(`Wasm ${resource} exceeds its resource limit`);
  return maximum;
}

function signatureAt(
  types: readonly WasmSignature[],
  index: number
): WasmSignature {
  const signature = types[index];
  if (!signature) throw new Error("Unknown Wasm function signature");
  return signature;
}

// The browser remains the binary validator. This preflight rejects resources and interfaces
// that WebAssembly.Module's reflection API cannot bound before native compilation/instantiation.
export function readWasmShape(
  bytes: Uint8Array<ArrayBuffer>,
  application: boolean
): WasmShape {
  const reader = new Reader(bytes);
  if (!HEADER.every(byte => reader.byte() === byte))
    throw new Error("Not a Wasm version 1 binary");
  const imports: WasmImport[] = [];
  const types: WasmSignature[] = [];
  const functions: WasmSignature[] = [];
  const exportedFunctions = new Map<string, WasmSignature>();
  let exportsMemory = false;
  let memoryPages = 0;
  let tableEntries = 0;
  const seen = new Set<number>();
  while (!reader.done) {
    const kind = reader.byte();
    const section = new Reader(reader.take(reader.u32()));
    if (kind === 0) continue;
    if (seen.has(kind)) throw new Error("Duplicate Wasm section");
    seen.add(kind);
    switch (kind) {
      case 1: {
        for (let n = section.count(MAX_TYPES); n > 0; n -= 1) {
          if (section.byte() !== 0x60)
            throw new Error("Only numeric Wasm function types are supported");
          let params = "";
          for (let i = section.count(MAX_PARAMS); i > 0; i -= 1)
            params += scalar(section);
          const result = section.count(1) ? scalar(section) : "";
          types.push({ params, result });
        }
        break;
      }
      case 2: {
        for (let n = section.count(MAX_LINKS); n > 0; n -= 1) {
          const specifier = section.name();
          const name = section.name();
          if (section.byte() !== 0)
            throw new Error("Wasm may import only declared scalar functions");
          const signature = signatureAt(types, section.u32());
          imports.push({ specifier, name, signature });
          functions.push(signature);
        }
        break;
      }
      case 3: {
        for (let n = section.count(MAX_FUNCTIONS); n > 0; n -= 1) {
          functions.push(signatureAt(types, section.u32()));
        }
        break;
      }
      case 4: {
        if (section.count(1)) {
          if (section.byte() !== 0x70)
            throw new Error("Only a Wasm funcref table is supported");
          tableEntries = limits(section, MAX_TABLE_ENTRIES, "table");
        }
        break;
      }
      case 5: {
        if (section.count(1))
          memoryPages = limits(section, MAX_MEMORY_PAGES, "memory");
        break;
      }
      case 7: {
        for (let n = section.count(MAX_LINKS); n > 0; n -= 1) {
          const name = section.name();
          const type = section.byte();
          const index = section.u32();
          if (type === 0) {
            exportedFunctions.set(name, signatureAt(functions, index));
          } else if (
            type === 2 &&
            application &&
            name === "memory" &&
            index === 0
          ) {
            exportsMemory = true;
          } else {
            throw new Error(
              "Only scalar function exports and application memory are supported"
            );
          }
        }
        break;
      }
      case 8:
        throw new Error("Wasm start functions are not supported");
      case 6: // globals
      case 9: // elements
      case 10: // code
      case 11: // data
      case 12:
        continue; // data count
      default:
        throw new Error("Unsupported Wasm section");
    }
    if (!section.done) throw new Error("Invalid Wasm section length");
  }
  return {
    imports,
    functions: exportedFunctions,
    exportsMemory,
    memoryPages,
    tableEntries
  };
}

export function scalarSignature(signature: WasmSignature): string {
  return `${signature.result || "v"}${signature.params}`;
}
