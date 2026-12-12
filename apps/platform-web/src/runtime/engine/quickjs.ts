import quickjsVariant from "@jitl/quickjs-singlefile-browser-release-sync";
import {
  DefaultIntrinsics,
  newQuickJSWASMModuleFromVariant,
  newVariant,
  Scope,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSWASMModule,
  type VmCallResult
} from "quickjs-emscripten-core";
import type { GuestSettings } from "./guest-settings";
import {
  SETTINGS_SPECIFIER,
  type GuestModule,
  type ModuleGraph
} from "./module-graph";
import {
  decodeGuestJson,
  encodeGuestJson,
  encodeGuestValue,
  utf8,
  type GuestProgram
} from "./protocol";
import { QUICKJS_BOOTSTRAP } from "./quickjs-bootstrap";
import type { WasmFunction, WasmModules } from "./wasm";
import type { WasmSignature } from "./wasm-shape";

const STARTUP_CPU_MS = 2_000;
const CALL_CPU_MS = 250;
const MAX_BRIDGE_DEPTH = 32;
const VM_HEAP_BYTES = 32 * 1024 * 1024;
const VM_STACK_BYTES = 512 * 1024;
const BOOTSTRAP = "meshwork-internal:bootstrap";
const WASM_PRELUDE = "meshwork-internal:wasm-prelude";
const SETTINGS_PRELUDE = "meshwork-internal:settings-prelude";
const SETTINGS_MODULE = "meshwork-internal:settings/";
const IMPORT_PREFIX = "meshwork-internal:link/";
const REJECTED_IMPORT = "meshwork-internal:rejected/";
const BRIDGES = "__meshworkWasmBridges";
const SETTINGS_REGISTRY = "__meshworkSettings";

export class JavaScriptModules {
  readonly #vm: QuickJSContext;
  readonly #run: QuickJSHandle;
  readonly #narrowBigInt: QuickJSHandle;
  readonly #freezeSettings: QuickJSHandle;
  readonly #bits: QuickJSHandle;
  readonly #describe?: QuickJSHandle;
  readonly #namespaces = new Map<GuestModule, QuickJSHandle>();
  readonly #nativeSources = new Map<string, string>();
  readonly #settingsSources = new Map<string, string>();
  readonly #settingsPublishers = new Map<string, QuickJSHandle>();
  #deadline = performance.now() + STARTUP_CPU_MS;
  #depth = 0;

  static async create(
    graph: ModuleGraph,
    wasm: WasmModules,
    settings: GuestSettings
  ): Promise<JavaScriptModules> {
    const variant = newVariant(quickjsVariant, {
      wasmMemory: new WebAssembly.Memory({ initial: 256, maximum: 1_024 })
    });
    return new JavaScriptModules(
      await newQuickJSWASMModuleFromVariant(variant),
      graph,
      wasm,
      settings
    );
  }

  private constructor(
    engine: QuickJSWASMModule,
    private readonly graph: ModuleGraph,
    private readonly wasm: WasmModules,
    private readonly settings: GuestSettings
  ) {
    const runtime = engine.newRuntime({
      memoryLimitBytes: VM_HEAP_BYTES,
      maxStackSizeBytes: VM_STACK_BYTES,
      interruptHandler: () => performance.now() >= this.#deadline
    });
    this.#vm = runtime.newContext({
      intrinsics: { ...DefaultIntrinsics, Date: false, Proxy: false }
    });
    runtime.setModuleLoader(
      name => this.#load(name),
      (base, specifier) => this.#normalize(base, specifier)
    );

    const bootstrap = this.#evaluate(QUICKJS_BOOTSTRAP, BOOTSTRAP, "global");
    this.#run = this.#vm.getProp(bootstrap, "run");
    this.#narrowBigInt = this.#vm.getProp(bootstrap, "narrowBigInt");
    this.#freezeSettings = this.#vm.getProp(bootstrap, "settings");
    this.#describe = this.#vm.getProp(bootstrap, "describe");
    this.#bits = this.#vm.newNumber(64);
    bootstrap.dispose();
    // Cache QuickJS's genuine BigInt constructor before a package can replace it.
    this.#vm.newBigInt(0n).dispose();
    this.#prepareWasmModules();
    this.#prepareSettingsModules();
  }

  beginCall(): void {
    this.#deadline = performance.now() + CALL_CPU_MS;
  }

  /** Gives these packages' `get()` a deep-frozen copy of their current settings. */
  publishSettings(coordinates: Iterable<string>): void {
    const vm = this.#vm;
    for (const key of coordinates) {
      const publish = this.#settingsPublishers.get(key);
      if (!publish) continue;
      Scope.withScope(scope => {
        const encoded = scope.manage(
          vm.newString(utf8.decode(encodeGuestValue(this.settings.get(key))))
        );
        const value = scope.manage(
          this.#take(
            vm.callFunction(this.#freezeSettings, vm.undefined, [encoded]),
            "Guest settings could not be published"
          )
        );
        scope.manage(
          this.#take(
            vm.callFunction(publish, vm.undefined, [value]),
            "Guest settings could not be published"
          )
        );
      });
    }
  }

  program(file: GuestModule): GuestProgram {
    const handlers = {
      initial: this.#callable(file, "initial"),
      update: this.#callable(file, "update"),
      view: this.#callable(file, "view")
    };
    return {
      call: (operation, args) =>
        Scope.withScope(scope => {
          const request = scope.manage(this.#vm.newString(utf8.decode(args)));
          const result = scope.manage(
            this.#take(
              this.#vm.callFunction(this.#run, this.#vm.undefined, [
                handlers[operation],
                request
              ]),
              `Guest ${operation} failed`
            )
          );
          this.#assertSynchronous();
          return decodeGuestJson(encodeGuestJson(this.#vm.getString(result)));
        })
    };
  }

  link(
    file: GuestModule,
    name: string,
    signature: WasmSignature
  ): WasmFunction {
    const target = this.#callable(file, name);
    return (...args) =>
      this.#cross(() =>
        Scope.withScope(scope => {
          const handles = args.map(value =>
            scope.manage(this.#toGuestScalar(value))
          );
          const result = scope.manage(
            this.#take(
              this.#vm.callFunction(target, this.#vm.undefined, handles),
              `Guest Wasm import ${name} failed`
            )
          );
          this.#assertSynchronous();
          if (signature.result)
            return this.#readScalar(result, signature.result);
          if (this.#vm.typeof(result) !== "undefined")
            throw new TypeError("A void Wasm import must return undefined");
          return undefined;
        })
      );
  }

  #cross<T>(action: () => T): T {
    this.#checkDeadline();
    if (this.#depth >= MAX_BRIDGE_DEPTH)
      throw new RangeError("Guest scalar bridge exceeds the call depth limit");
    this.#depth += 1;
    try {
      const result = action();
      this.#checkDeadline();
      return result;
    } finally {
      this.#depth -= 1;
    }
  }

  #readScalar(handle: QuickJSHandle, type: string): number | bigint {
    const actual = this.#vm.typeof(handle);
    if (type === "j" && actual === "bigint") {
      const narrowed = this.#take(
        this.#vm.callFunction(this.#narrowBigInt, this.#vm.undefined, [
          this.#bits,
          handle
        ]),
        "Invalid i64 bridge value"
      );
      return narrowed.consume(value => this.#vm.getBigInt(value));
    }
    if (type !== "j" && actual === "number") {
      const number = this.#vm.getNumber(handle);
      const value = type === "f" ? Math.fround(number) : number;
      if (
        Number.isFinite(value) &&
        (type !== "i" ||
          (Number.isInteger(value) &&
            value >= -0x8000_0000 &&
            value <= 0x7fff_ffff))
      ) {
        return value;
      }
    }
    throw new TypeError(
      "Wasm scalar bridge received a value of the wrong type or range"
    );
  }

  #toGuestScalar(value: number | bigint): QuickJSHandle {
    return typeof value === "bigint"
      ? this.#vm.newBigInt(value)
      : this.#vm.newNumber(value);
  }

  #prepareWasmModules(): void {
    const vm = this.#vm;
    const imports: string[] = [];
    Scope.withScope(scope => {
      const bridges = scope.manage(vm.newObject());
      for (const file of this.graph.files.values()) {
        if (file.type !== "wasm") continue;
        const key = String(imports.length);
        const functions = scope.manage(vm.newArray());
        const source = [
          `const functions = globalThis.${BRIDGES}[${JSON.stringify(key)}];`
        ];
        let i = 0;
        for (const [name, signature] of this.wasm.exports(file)) {
          const raw = vm.newFunction("wasmFunction", (...handles) =>
            this.#cross(() => {
              if (handles.length !== signature.params.length)
                throw new TypeError("Wrong number of Wasm function arguments");
              const args = handles.map((handle, index) =>
                this.#readScalar(handle, signature.params.charAt(index))
              );
              const value = this.wasm.call(file, name, args);
              return value === undefined
                ? undefined
                : this.#toGuestScalar(value);
            })
          );
          raw.consume(handle => vm.setProp(functions, i, handle));
          source.push(
            `const fn${i} = functions[${i}]; export { fn${i} as ${JSON.stringify(name)} };`
          );
          i += 1;
        }
        vm.setProp(bridges, key, functions);
        this.#nativeSources.set(file.name, source.join("\n"));
        imports.push(`import ${JSON.stringify(file.name)};`);
      }
      if (!imports.length) return;
      // Only generated adapters execute while the registry exists. A package can
      // obtain a callback only by importing that specific, scoped module later.
      vm.setProp(vm.global, BRIDGES, bridges);
      this.#evaluateModule(imports.join("\n"), WASM_PRELUDE).dispose();
      this.#evaluate(
        `delete globalThis.${BRIDGES}`,
        BOOTSTRAP,
        "global"
      ).dispose();
      this.#nativeSources.clear();
    });
  }

  #prepareSettingsModules(): void {
    const vm = this.#vm;
    const coordinates: string[] = [];
    for (const file of this.graph.files.values()) {
      const key = file.owner.coordinate;
      const name = `${SETTINGS_MODULE}${key}`;
      if (file.type !== "js" || this.#settingsSources.has(name)) continue;
      coordinates.push(key);
      // The module exports only `get`; the host alone keeps its publisher.
      this.#settingsSources.set(
        name,
        [
          "let current;",
          "export const get = () => current;",
          `globalThis.${SETTINGS_REGISTRY}[${JSON.stringify(key)}] = value => { current = value; };`
        ].join("\n")
      );
    }
    Scope.withScope(scope => {
      const publishers = scope.manage(vm.newObject());
      // As with Wasm adapters, only generated modules execute while the registry
      // exists. A package later reaches only its own module via meshwork:settings.
      vm.setProp(vm.global, SETTINGS_REGISTRY, publishers);
      this.#evaluateModule(
        [...this.#settingsSources.keys()]
          .map(name => `import ${JSON.stringify(name)};`)
          .join("\n"),
        SETTINGS_PRELUDE
      ).dispose();
      this.#evaluate(
        `delete globalThis.${SETTINGS_REGISTRY}`,
        BOOTSTRAP,
        "global"
      ).dispose();
      for (const key of coordinates)
        this.#settingsPublishers.set(key, vm.getProp(publishers, key));
    });
    this.#settingsSources.clear();
    this.publishSettings(coordinates);
  }

  #callable(file: GuestModule, name: string): QuickJSHandle {
    let namespace = this.#namespaces.get(file);
    if (!namespace) {
      const linked = this.#evaluateModule(
        `import * as linked from ${JSON.stringify(file.name)}; export { linked };`,
        `${IMPORT_PREFIX}${file.name}`
      );
      namespace = linked.consume(handle => this.#vm.getProp(handle, "linked"));
      this.#namespaces.set(file, namespace);
    }
    const callable = this.#vm.getProp(namespace, name);
    if (this.#vm.typeof(callable) !== "function") {
      callable.dispose();
      throw new Error(
        `Missing JavaScript function export: ${file.name}:${name}`
      );
    }
    return callable;
  }

  #load(name: string): string {
    this.#checkDeadline();
    if (name.startsWith(REJECTED_IMPORT))
      throw new Error(name.slice(REJECTED_IMPORT.length));
    const generated = this.#settingsSources.get(name);
    if (generated !== undefined) return generated;
    const file = this.graph.files.get(name);
    if (!file) throw new Error(`Unknown guest module: ${name}`);
    if (file.type === "wasm") {
      const source = this.#nativeSources.get(name);
      if (source === undefined)
        throw new Error(`Wasm module was not linked: ${name}`);
      return source;
    }
    if (file.type === "json")
      return `export default (${JSON.stringify(decodeGuestJson(file.bytes))});`;
    const source = utf8.decode(file.bytes);
    if (source.includes("\0"))
      throw new SyntaxError("Guest JavaScript source contains a null byte");
    return source;
  }

  #normalize(base: string, specifier: string): string {
    try {
      this.#checkDeadline();
      if (base === WASM_PRELUDE && this.#nativeSources.has(specifier))
        return specifier;
      if (base === SETTINGS_PRELUDE && this.#settingsSources.has(specifier))
        return specifier;
      if (
        base === `${IMPORT_PREFIX}${specifier}` &&
        this.graph.files.has(specifier)
      )
        return specifier;
      const file = this.graph.files.get(base);
      if (!file) throw new Error("Guest import has no declared parent module");
      // Each package's prelude-evaluated settings module stays in the module cache.
      if (specifier === SETTINGS_SPECIFIER && file.type === "js")
        return `${SETTINGS_MODULE}${file.owner.coordinate}`;
      return this.graph.resolve(file, specifier).name;
    } catch (error) {
      // QuickJS Emscripten 0.32 duplicates the returned name even when it is a
      // null pointer. Use a private name to throw denials from the loader instead.
      const reason =
        error instanceof Error ? error.message : "Guest import denied";
      return `${REJECTED_IMPORT}${reason}`;
    }
  }

  #evaluate(
    source: string,
    name: string,
    type: "module" | "global"
  ): QuickJSHandle {
    this.#checkDeadline();
    return this.#take(
      this.#vm.evalCode(source, name, { type }),
      `Guest evaluation failed in ${name}`
    );
  }

  #evaluateModule(source: string, name: string): QuickJSHandle {
    const result = this.#evaluate(source, name, "module");
    const promise = this.#vm.getPromiseState(result);
    try {
      if (promise.type !== "fulfilled" || !promise.notAPromise) {
        if (promise.type === "rejected") promise.error.dispose();
        if (promise.type === "fulfilled") promise.value.dispose();
        throw new Error("Guest modules must initialize synchronously");
      }
      this.#assertSynchronous();
      return result;
    } catch (error) {
      result.dispose();
      throw error;
    }
  }

  #assertSynchronous(): void {
    this.#checkDeadline();
    if (this.#vm.runtime.hasPendingJob())
      throw new Error("Guest asynchronous jobs are not supported");
  }

  #checkDeadline(): void {
    if (performance.now() >= this.#deadline)
      throw new Error("Guest JavaScript CPU budget exceeded");
  }

  #take(result: VmCallResult<QuickJSHandle>, problem: string): QuickJSHandle {
    if (!result.error) return result.value;
    let detail = "";
    try {
      this.#checkDeadline();
      if (this.#describe) {
        const description = this.#vm.callFunction(
          this.#describe,
          this.#vm.undefined,
          [result.error]
        );
        if (description.error) description.error.dispose();
        else
          detail = description.value.consume(value =>
            this.#vm.getString(value)
          );
      }
    } finally {
      result.error.dispose();
    }
    throw new Error(detail ? `${problem}: ${detail}` : problem);
  }
}
