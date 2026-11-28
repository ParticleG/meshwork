import {
  GUEST_JSON_MAX_BYTES,
  GUEST_JSON_MAX_DEPTH,
  GUEST_JSON_MAX_ITEMS
} from "./protocol";

// Evaluated only in QuickJS, before any package module runs. Keep the bridge's
// references to primitives private so that guest prototype mutations cannot change it.
export const QUICKJS_BOOTSTRAP = `(() => {
  "use strict";
  const { defineProperty, freeze, getOwnPropertyDescriptor, getPrototypeOf, hasOwn, prototype } = Object;
  const { stringify, parse } = JSON;
  const { apply, ownKeys } = Reflect;
  const { isArray } = Array;
  const { isFinite } = Number;
  const { slice } = String.prototype;
  const Invalid = TypeError;
  const Limit = RangeError;
  const disabled = { value: undefined, writable: false, configurable: false };

  defineProperty(Math, "random", disabled);
  for (const proto of [
    Function.prototype,
    getPrototypeOf(function* () {}),
    getPrototypeOf(async function () {}),
    getPrototypeOf(async function* () {})
  ]) defineProperty(proto, "constructor", disabled);
  for (const name of ["Date", "eval", "Function", "WeakRef", "FinalizationRegistry", "SharedArrayBuffer", "Atomics"]) {
    defineProperty(globalThis, name, disabled);
  }

  function run(callable, encodedArgs) {
    const outcome = apply(callable, undefined, parse(encodedArgs));
    let text = "";
    let items = 0;
    function add(token) {
      if (text.length + token.length > ${GUEST_JSON_MAX_BYTES}) throw new Limit("Guest JSON exceeds the byte limit");
      text += token;
    }
    function string(value) {
      if (value.length > ${GUEST_JSON_MAX_BYTES}) throw new Limit("Guest JSON exceeds the byte limit");
      add(stringify(value));
    }
    function property(object, key) {
      const p = getOwnPropertyDescriptor(object, key);
      if (!p || !p.enumerable || !hasOwn(p, "value")) throw new Invalid("Guest result must contain only data properties");
      if (++items > ${GUEST_JSON_MAX_ITEMS}) throw new Limit("Guest JSON exceeds the item limit");
      return p.value;
    }
    function visit(value, depth) {
      if (value === null) return add("null");
      switch (typeof value) {
        case "string": return string(value);
        case "boolean": return add(value ? "true" : "false");
        case "number":
          if (!isFinite(value)) throw new Invalid("Guest JSON numbers must be finite");
          return add(stringify(value));
        case "object": break;
        default: throw new Invalid("Guest result must be synchronous plain JSON");
      }
      if (depth === ${GUEST_JSON_MAX_DEPTH}) throw new Limit("Guest JSON exceeds the depth limit");
      const keys = ownKeys(value);
      const child = depth + 1;
      if (isArray(value)) {
        const length = value.length;
        if (keys.length !== length + 1) throw new Invalid("Guest JSON arrays must be dense");
        add("[");
        for (let i = 0; i < length; i++) {
          if (i) add(",");
          visit(property(value, i), child);
        }
        return add("]");
      }
      const proto = getPrototypeOf(value);
      if (proto !== prototype && proto !== null) throw new Invalid("Guest result must be synchronous plain JSON");
      add("{");
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (typeof key !== "string") throw new Invalid("Guest JSON keys must be strings");
        if (i) add(",");
        string(key);
        add(":");
        visit(property(value, key), child);
      }
      add("}");
    }
    visit(outcome, 0);
    return text;
  }

  function describe(error) {
    const message = typeof error === "string" ? error :
      error !== null && typeof error === "object" ? getOwnPropertyDescriptor(error, "message")?.value : undefined;
    return typeof message === "string" ? apply(slice, message, [0, 384]) : "";
  }

  // Parsed JSON has only own data properties, so freezing cannot reach guest code.
  function frozen(value) {
    if (value !== null && typeof value === "object") {
      const keys = ownKeys(value);
      for (let i = 0; i < keys.length; i++) frozen(value[keys[i]]);
      freeze(value);
    }
    return value;
  }
  return { run, describe, settings: encoded => frozen(parse(encoded)), narrowBigInt: BigInt.asIntN };
})()`;
