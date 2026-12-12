import {
  isApplicationEntry,
  type GuestModule,
  type ModuleGraph
} from "./module-graph";
import {
  decodeGuestJson,
  GUEST_JSON_MAX_BYTES,
  GUEST_OPERATIONS,
  type GuestProgram
} from "./protocol";
import {
  readWasmShape,
  scalarSignature,
  type WasmShape,
  type WasmSignature
} from "./wasm-shape";

export type WasmFunction = (
  ...args: (number | bigint)[]
) => number | bigint | undefined;
export type WasmJavaScriptLinker = (
  file: GuestModule,
  name: string,
  signature: WasmSignature
) => WasmFunction;

const MAX_WASM_MODULES = 64;
const MAX_GRAPH_MEMORY_PAGES = 512;
const MAX_GRAPH_TABLE_ENTRIES = 16_384;

interface Definition {
  readonly shape: WasmShape;
  instance?: WebAssembly.Instance;
}

function functionExport(
  instance: WebAssembly.Instance,
  name: string
): WasmFunction {
  const value = instance.exports[name];
  if (typeof value !== "function")
    throw new Error(`Missing Wasm function export: ${name}`);
  return value as WasmFunction;
}

function memoryRange(
  memory: WebAssembly.Memory,
  ptr: number,
  len: number
): Uint8Array<ArrayBuffer> {
  const buffer = memory.buffer;
  if (
    len > GUEST_JSON_MAX_BYTES ||
    ptr > buffer.byteLength ||
    len > buffer.byteLength - ptr
  ) {
    throw new RangeError("Wasm application JSON range is out of bounds");
  }
  return new Uint8Array(buffer, ptr, len);
}

export class WasmModules {
  readonly #definitions = new Map<GuestModule, Definition>();
  readonly #linking = new Set<GuestModule>();

  constructor(
    private readonly graph: ModuleGraph,
    private readonly linkJavaScript: WasmJavaScriptLinker
  ) {
    let memoryPages = 0;
    let tableEntries = 0;
    for (const file of graph.files.values()) {
      if (file.type !== "wasm") continue;
      const shape = readWasmShape(file.bytes, isApplicationEntry(file));
      memoryPages += shape.memoryPages;
      tableEntries += shape.tableEntries;
      if (
        this.#definitions.size >= MAX_WASM_MODULES ||
        memoryPages > MAX_GRAPH_MEMORY_PAGES ||
        tableEntries > MAX_GRAPH_TABLE_ENTRIES
      ) {
        throw new RangeError(
          "Guest graph exceeds its aggregate Wasm resource budget"
        );
      }
      this.#definitions.set(file, { shape });
    }
  }

  exports(file: GuestModule): ReadonlyMap<string, WasmSignature> {
    return this.#definition(file).shape.functions;
  }

  call(
    file: GuestModule,
    name: string,
    args: (number | bigint)[]
  ): number | bigint | undefined {
    return functionExport(this.#instance(file), name)(...args);
  }

  program(file: GuestModule): GuestProgram {
    const shape = this.#definition(file).shape;
    if (!shape.exportsMemory)
      throw new Error("Wasm application must export its bounded memory");
    const allocType = shape.functions.get("alloc");
    if (allocType?.params !== "i" || allocType.result !== "i") {
      throw new Error("Wasm application must export alloc(i32) -> i32");
    }
    for (const operation of GUEST_OPERATIONS) {
      const signature = shape.functions.get(operation);
      if (signature?.params !== "ii" || signature.result !== "j") {
        throw new Error(
          `Wasm application must export ${operation}(i32, i32) -> i64`
        );
      }
    }
    const instance = this.#instance(file);
    const memory = instance.exports.memory;
    if (!(memory instanceof WebAssembly.Memory))
      throw new Error("Invalid Wasm application memory");
    const alloc = functionExport(instance, "alloc");
    const handlers = {
      initial: functionExport(instance, "initial"),
      update: functionExport(instance, "update"),
      view: functionExport(instance, "view")
    };
    return {
      call(operation, args) {
        // Request JSON is [seed, settings], [state, input], or [state]; the reply is
        // one JSON value. The returned i64 packs the unsigned pointer above the
        // unsigned UTF-8 byte count.
        const pointer = Number(alloc(args.byteLength)) >>> 0;
        memoryRange(memory, pointer, args.byteLength).set(args);
        const result = handlers[operation](pointer, args.byteLength);
        if (typeof result !== "bigint")
          throw new Error("Invalid Wasm application result descriptor");
        const descriptor = BigInt.asUintN(64, result);
        const resultPtr = Number(descriptor >> 32n);
        const resultLen = Number(descriptor & 0xffff_ffffn);
        return decodeGuestJson(memoryRange(memory, resultPtr, resultLen));
      }
    };
  }

  #definition(file: GuestModule): Definition {
    const definition = this.#definitions.get(file);
    if (!definition) throw new Error(`Missing Wasm module: ${file.name}`);
    return definition;
  }

  #instance(file: GuestModule): WebAssembly.Instance {
    const definition = this.#definition(file);
    if (definition.instance) return definition.instance;
    if (this.#linking.has(file))
      throw new Error(`Cyclic Wasm instantiation: ${file.name}`);
    this.#linking.add(file);
    try {
      const imports = Object.create(null) as WebAssembly.Imports;
      const linkedSignatures = new Map<string, string>();
      for (const { specifier, name, signature } of definition.shape.imports) {
        const key = `${specifier}\0${name}`;
        const type = scalarSignature(signature);
        const linked = linkedSignatures.get(key);
        if (linked !== undefined) {
          if (linked !== type)
            throw new Error(
              `Conflicting Wasm import signatures: ${specifier}:${name}`
            );
          continue;
        }
        const target = this.graph.resolve(file, specifier);
        let binding: WasmFunction;
        if (target.type === "wasm") {
          const exported = this.exports(target).get(name);
          if (!exported || scalarSignature(exported) !== type) {
            throw new Error(
              `Wasm import signature or export does not match: ${specifier}:${name}`
            );
          }
          binding = functionExport(this.#instance(target), name);
        } else if (target.type === "js") {
          binding = this.linkJavaScript(target, name, signature);
        } else {
          throw new Error(
            `Wasm function imports cannot target JSON: ${specifier}:${name}`
          );
        }
        const namespace =
          imports[specifier] ??
          (imports[specifier] = Object.create(
            null
          ) as WebAssembly.ModuleImports);
        namespace[name] = binding;
        linkedSignatures.set(key, type);
      }
      definition.instance = new WebAssembly.Instance(
        new WebAssembly.Module(file.bytes),
        imports
      );
      return definition.instance;
    } finally {
      this.#linking.delete(file);
    }
  }
}
