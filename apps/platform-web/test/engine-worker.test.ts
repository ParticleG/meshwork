import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import { describe, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import {
  echoRequest,
  guestPackage,
  openGuest,
  wasmApplication,
  wasmScalars
} from "./engine-fixtures";

const LIFECYCLE = `
  export function initial(seed) { return seed; }
  export function update(state) { return state; }
  export function view(state) { return state; }
`;
const TICK = { type: "tick", at: 0 } as const;
const APP = "@engine/application@1.0.0";

const wasmDependency = { id: "@engine/scalars", version: "1.0.0" };
const jsDependency = { id: "@engine/bridge", version: "1.0.0" };

async function makeJavaScriptBridge() {
  return guestPackage(
    "bridge",
    "lib",
    "main.js",
    `
    import { one } from './internal/add.js';
    export function add(value) { return value + one; }
    export function double(value) { return value * 2; }
  `,
    {},
    { "internal/add.js": "export const one = 1;" }
  );
}

async function makeWasmLibrary(importsJavaScript = false) {
  return guestPackage(
    "scalars",
    "lib",
    "main.wasm",
    wasmScalars(importsJavaScript),
    importsJavaScript ? { bridge: jsDependency } : {}
  );
}

function jsApp(contents: string) {
  return guestPackage("application", "application", "main.js", contents);
}

describe("QuickJS guest worker", () => {
  test("executes JS with scoped relative, JSON, template, and exact-version dependencies", async () => {
    const [legacy, current, assets, template, native, bridge] =
      await Promise.all([
        guestPackage("rules", "lib", "main.js", "export const value = {};"),
        guestPackage(
          "rules",
          "lib",
          "main.js",
          "export const value = {};",
          {},
          {},
          "2.0.0"
        ),
        guestPackage("theme", "assets", "data.json", '{"label":"guest"}'),
        guestPackage(
          "template",
          "template",
          "main.js",
          'export default "template";'
        ),
        makeWasmLibrary(true),
        makeJavaScriptBridge()
      ]);
    const root = await guestPackage(
      "application",
      "application",
      "main.js",
      `
      import { value as v1 } from 'legacy';
      import { value as sameV1 } from 'legacyAlias';
      import { value as v2 } from 'current';
      import config from 'theme';
      import template from 'template';
      import helper from './nested/helper.js';
      import { adjust, increment64 } from 'native';
      export function initial(seed) {
        const withoutAmbient = ["fetch", "XMLHttpRequest", "crypto", "window", "document",
          "postMessage", "WebAssembly", "Date", "eval", "Function", "setTimeout", "SharedArrayBuffer",
          "__meshworkWasmBridges", "__meshworkSettings"].every(key => typeof globalThis[key] === "undefined") &&
          typeof Math.random === "undefined" && typeof (() => {}).constructor === "undefined";
        return { count: adjust(seed) + helper, i64: String(increment64(9007199254740993n)),
          status: config.label + ":" + template, sameVersion: v1 === sameV1,
          separateVersions: v1 !== v2, withoutAmbient };
      }
      export function update(state, input) {
        return input.type === "press" && input.id === "add" ? { ...state, count: state.count + 3 } : state;
      }
      export function view(state) {
        return { width: 1, height: 1, cells: [{x:0,y:0,text:String(state.count)}], actions:[], status:state.status };
      }
    `,
      {
        legacy: { id: "@engine/rules", version: "1.0.0" },
        legacyAlias: { id: "@engine/rules", version: "1.0.0" },
        current: { id: "@engine/rules", version: "2.0.0" },
        theme: { id: "@engine/theme", version: "1.0.0" },
        template: { id: "@engine/template", version: "1.0.0" },
        native: wasmDependency
      },
      {
        "nested/helper.js":
          "import data from '../constants.json'; export default data.offset;",
        "constants.json": '{"offset":2}'
      }
    );
    const guest = await openGuest(root, [
      legacy,
      current,
      assets,
      template,
      native,
      bridge
    ]);
    try {
      const initial = await guest.initial(5);
      expect(initial).toEqual({
        count: 8,
        i64: "9007199254740994",
        status: "guest:template",
        sameVersion: true,
        separateVersions: true,
        withoutAmbient: true
      });
      const pressed = await guest.update(initial, {
        type: "press",
        id: "add",
        at: 120
      });
      const released = await guest.update(pressed, {
        type: "release",
        id: "add",
        at: 180
      });
      expect(released).toEqual(pressed);
      expect(await guest.view(released)).toEqual({
        width: 1,
        height: 1,
        cells: [{ x: 0, y: 0, text: "11" }],
        actions: [],
        status: "guest:template"
      });
    } finally {
      guest.close();
    }
    await rejects(guest.initial(0), /Guest is closed/);
  });

  test.each([
    "./missing.js",
    "../other/main.js",
    "https://example.test/module.js",
    "meshwork:@engine/other@1.0.0/main.js",
    "node:fs"
  ])("does not resolve undeclared import %s", async specifier => {
    const root = await jsApp(
      `import ${JSON.stringify(specifier)}; ${LIFECYCLE}`
    );
    const other = await guestPackage(
      "other",
      "lib",
      "main.js",
      "export const message = 'private';"
    );
    await rejects(openGuest(root, [other]), /Undeclared guest import/);
  });

  test("keeps a sibling's dependency alias private", async () => {
    const graphLib = await guestPackage(
      "bridge",
      "lib",
      "main.js",
      `export * from "private";`,
      { private: { id: "@engine/hidden", version: "1.0.0" } }
    );
    const hidden = await guestPackage(
      "hidden",
      "lib",
      "main.js",
      "export const hidden = 42;"
    );
    const root = await guestPackage(
      "application",
      "application",
      "main.js",
      `import "private"; ${LIFECYCLE}`,
      { bridge: jsDependency }
    );
    await rejects(
      openGuest(root, [graphLib, hidden]),
      /Undeclared guest import/
    );
  });

  test("captures trusted JSON primitives before guest initialization", async () => {
    const root = await jsApp(`
      Object.prototype.toJSON = () => "wrong";
      JSON.stringify = () => '"wrong"';
      JSON.parse = () => "wrong";
      ${LIFECYCLE}
    `);
    const guest = await openGuest(root);
    try {
      expect(await guest.update({ number: -2, row: [0, 1] }, TICK)).toEqual({
        number: -2,
        row: [0, 1]
      });
    } finally {
      guest.close();
    }
  });

  test("bounds JSON sent to the worker without closing a healthy guest", async () => {
    const guest = await openGuest(await jsApp(LIFECYCLE));
    try {
      await rejects(guest.update("a".repeat(1024 * 1024), TICK), /byte limit/);
      expect(await guest.initial(4)).toBe(4);
    } finally {
      guest.close();
    }
  });

  test.each([
    ["({ notJson: () => 1 })", "plain JSON"],
    ["({ nc: NaN })", "must be finite"],
    ["[{ get unsafe() { return 2; } }]", "only data properties"],
    ["Promise.resolve(3)", "plain JSON"],
    ['"x".repeat(2_000_000)', "byte limit"]
  ])("rejects invalid JSON output %s", async (expression, failure) => {
    const root = await jsApp(`
      export function initial() { return ${expression}; }
      export function update(state) { return state; }
      export function view() { return null; }
    `);
    const guest = await openGuest(root);
    try {
      await rejects(guest.initial(0), new RegExp(failure));
    } finally {
      guest.close();
    }
  });

  test("interrupts QuickJS CPU exhaustion and closes the session", async () => {
    const root = await jsApp(`
      export function initial() { while (true) {} }
      export function update() { return null; }
      export function view() { return null; }
    `);
    const guest = await openGuest(root);
    try {
      await rejects(guest.initial(0), /CPU budget exceeded/);
      await rejects(guest.view(null), /CPU budget exceeded/);
    } finally {
      guest.close();
    }
  });

  test("rejects asynchronous module initialization", async () => {
    const root = await jsApp(`await 0; ${LIFECYCLE}`);
    await rejects(openGuest(root), /must initialize synchronously/);
  });
});

describe("Wasm guest worker", () => {
  test("runs the JSON application ABI with declared native and QuickJS numeric imports", async () => {
    const [native, bridge] = await Promise.all([
      makeWasmLibrary(),
      makeJavaScriptBridge()
    ]);
    const root = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({
        imports: [
          ["adjuster", "adjust"],
          ["doubler", "double"]
        ]
      }),
      { adjuster: wasmDependency, doubler: jsDependency }
    );
    const guest = await openGuest(root, [native, bridge]);
    try {
      const initial = await guest.initial(2);
      expect(initial).toBe(6);
      const next = await guest.update(initial, { type: "tick", at: 1 });
      expect(next).toBe(7);
      expect(await guest.view(next)).toEqual({
        width: 1,
        height: 1,
        cells: [],
        actions: [],
        status: "7"
      });
    } finally {
      guest.close();
    }
  });

  test("rejects an undeclared native import and an incompatible JSON function import", async () => {
    const root = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({ imports: [["wasi_snapshot_preview1", "proc_exit"]] })
    );
    await rejects(openGuest(root), /Undeclared guest import/);

    const asset = await guestPackage(
      "asset",
      "assets",
      "data.json",
      '{"value":2}'
    );
    const jsonImport = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({ imports: [["data", "value"]] }),
      { data: { id: "@engine/asset", version: "1.0.0" } }
    );
    await rejects(openGuest(jsonImport, [asset]), /cannot target JSON/);
  });

  test("does not coerce a JavaScript return value for a native scalar import", async () => {
    const bridge = await guestPackage(
      "bridge",
      "lib",
      "main.js",
      'export function add() { return "3"; }'
    );
    const root = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({ imports: [["bridge", "add"]] }),
      { bridge: jsDependency }
    );
    const guest = await openGuest(root, [bridge]);
    try {
      await rejects(guest.initial(0), /wrong type or range/);
    } finally {
      guest.close();
    }
  });

  test("rejects unbounded, shared, and excessive linear memory", async () => {
    for (const memory of [
      [0, 1],
      [3, 1, 1],
      [1, 1, 129, 1]
    ]) {
      const root = await guestPackage(
        "application",
        "application",
        "main.wasm",
        wasmApplication({ memory })
      );
      await rejects(openGuest(root), /memory requires|memory exceeds/);
    }
  });

  test("checks Wasm return pointer and byte count before reading memory", async () => {
    const root = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({ initial: [0x42, 0x7f] })
    );
    const guest = await openGuest(root);
    try {
      await rejects(guest.initial(0), /JSON range is out of bounds/);
    } finally {
      guest.close();
    }
  });

  test("terminates a native worker stuck in Wasm and rejects pending calls", async () => {
    // (loop (br 0)) never returns; the hard deadline is on the caller's thread.
    const root = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({ initial: [0x03, 0x40, 0x0c, 0, 0x0b, 0x42, 0] })
    );
    const guest = await openGuest(root);
    try {
      const results = await Promise.allSettled([
        guest.initial(0),
        guest.view(0)
      ]);
      expect(results).toMatchObject([
        { status: "rejected", reason: { message: "Guest initial timed out" } },
        { status: "rejected", reason: { message: "Guest initial timed out" } }
      ]);
      await rejects(guest.update(0, TICK), /Guest initial timed out/);
    } finally {
      guest.close();
    }
  });
});

describe("Guest settings", () => {
  const ownSettings = `
    import { get } from "meshwork:settings";
    export const read = () => get();
  `;

  test("gives each JS package only its own deep-frozen settings", async () => {
    const [legacy, current, plain] = await Promise.all([
      guestPackage("rules", "lib", "main.js", ownSettings),
      guestPackage("rules", "lib", "main.js", ownSettings, {}, {}, "2.0.0"),
      guestPackage("plain", "template", "main.js", ownSettings)
    ]);
    const root = await guestPackage(
      "application",
      "application",
      "main.js",
      `
      import * as settingsModule from "meshwork:settings";
      import { get } from "meshwork:settings";
      import { read as legacy } from "legacy";
      import { read as current } from "current";
      import { read as plain } from "plain";
      import { read as nested } from "./nested.js";
      export function initial(seed, settings) {
        const own = get();
        let mutation = "allowed";
        try { own.layout.rows.push(3); } catch (error) { mutation = error instanceof TypeError ? "rejected" : "other"; }
        return { seed, settings, own, legacy: legacy(), current: current(), plain: plain(),
          exports: Object.keys(settingsModule), shared: get() === own && nested() === own,
          frozen: [own, own.layout, own.layout.rows, legacy()].every(Object.isFrozen), mutation };
      }
      export function update(state) { return state; }
      export function view(state) { return state; }
    `,
      {
        legacy: { id: "@engine/rules", version: "1.0.0" },
        current: { id: "@engine/rules", version: "2.0.0" },
        plain: { id: "@engine/plain", version: "1.0.0" }
      },
      { "nested.js": ownSettings }
    );
    const app = { level: 3, layout: { rows: [1, 2] } };
    const guest = await openGuest(root, [legacy, current, plain], {
      [APP]: app,
      "@engine/rules@1.0.0": { depth: 1 },
      "@engine/rules@2.0.0": { depth: 2 }
    });
    try {
      expect(await guest.initial(4)).toEqual({
        seed: 4,
        settings: app,
        own: app,
        legacy: { depth: 1 },
        current: { depth: 2 },
        plain: {},
        exports: ["get"],
        shared: true,
        frozen: true,
        mutation: "rejected"
      });
    } finally {
      guest.close();
    }
  });

  test("applies a settings input before the guest's update runs", async () => {
    const rules = await guestPackage("rules", "lib", "main.js", ownSettings);
    const root = await guestPackage(
      "application",
      "application",
      "main.js",
      `
      import { get } from "meshwork:settings";
      import { read } from "rules";
      const observe = () => ({ level: get().level, depth: read().depth });
      export function initial(seed, settings) { return { settings, ...observe() }; }
      export function update(state, input) { return { input: input.type, ...observe() }; }
      export function view() { return observe(); }
    `,
      { rules: { id: "@engine/rules", version: "1.0.0" } }
    );
    const guest = await openGuest(root, [rules], {
      [APP]: { level: 1, speed: 5 },
      "@engine/rules@1.0.0": { depth: 2 }
    });
    try {
      expect(await guest.initial(0)).toEqual({
        settings: { level: 1, speed: 5 },
        level: 1,
        depth: 2
      });
      const changes = {
        [APP]: { level: 4 },
        "@engine/rules@1.0.0": { depth: 3 }
      };
      expect(
        await guest.update(null, { type: "settings", at: 10, changes })
      ).toEqual({ input: "settings", level: 4, depth: 3 });
      expect(await guest.update(null, { type: "tick", at: 20 })).toEqual({
        input: "tick",
        level: 4,
        depth: 3
      });
      expect(await guest.view(null)).toEqual({ level: 4, depth: 3 });
      expect(await guest.initial(0)).toEqual({
        settings: { level: 4, speed: 5 },
        level: 4,
        depth: 3
      });
    } finally {
      guest.close();
    }
  });

  test("fails closed on settings of unknown packages or keys", async () => {
    const root = await jsApp(LIFECYCLE);
    await rejects(
      openGuest(root, [], { "@engine/missing@1.0.0": {} }),
      /Unknown guest settings package/
    );
    const cases = [
      [
        { "@engine/missing@1.0.0": { level: 2 } },
        /Unknown guest settings package/
      ],
      [{ [APP]: { speed: 2 } }, /Unknown guest setting "speed"/]
    ] as const;
    for (const [changes, failure] of cases) {
      const guest = await openGuest(root, [], { [APP]: { level: 1 } });
      try {
        await rejects(
          guest.update(null, { type: "settings", at: 0, changes }),
          failure
        );
        await rejects(guest.view(null), failure);
      } finally {
        guest.close();
      }
    }
  });

  test("forwards the root settings to a Wasm application's initial", async () => {
    const root = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({ initial: echoRequest })
    );
    const guest = await openGuest(root, [], {
      [APP]: { speed: 2, modes: ["fast"] }
    });
    try {
      expect(await guest.initial(7)).toEqual([
        7,
        { speed: 2, modes: ["fast"] }
      ]);
      // The fixture's update adds the trailing single-digit `at` to the state.
      const changes = { [APP]: { speed: 3 } };
      expect(await guest.update(1, { type: "settings", changes, at: 2 })).toBe(
        3
      );
      expect(await guest.initial(7)).toEqual([
        7,
        { speed: 3, modes: ["fast"] }
      ]);
      await rejects(
        guest.update(1, {
          type: "settings",
          changes: { [APP]: { mode: "slow" } },
          at: 2
        }),
        /Unknown guest setting "mode"/
      );
    } finally {
      guest.close();
    }
  });

  test("cannot declare meshwork:settings as a dependency", async () => {
    const dependencies = {
      "meshwork:settings": { id: "@engine/other", version: "1.0.0" }
    };
    await rejects(
      guestPackage(
        "application",
        "application",
        "main.js",
        LIFECYCLE,
        dependencies
      ),
      /invalid dependency import specifier/
    );
    // A host that skips manifest validation still cannot alias the reserved import.
    const [app, other] = await Promise.all([
      jsApp(`import { get } from "meshwork:settings"; ${LIFECYCLE}`),
      guestPackage("other", "lib", "main.js", "export const get = () => ({});")
    ]);
    const forged: ValidatedNmeshPackage = {
      ...app,
      manifest: { ...app.manifest, dependencies }
    };
    await rejects(openGuest(forged, [other]), /Reserved guest import/);
  });

  test.each([
    "meshwork:settings/",
    "meshwork:settings/../main.js",
    "meshwork:Settings",
    "./meshwork:settings",
    "meshwork-internal:settings/@engine/application@1.0.0",
    "meshwork-internal:settings/@engine/other@1.0.0",
    "meshwork-internal:settings-prelude"
  ])("does not resolve the settings alias %s", async specifier => {
    const other = await guestPackage("other", "lib", "main.js", ownSettings);
    const root = await guestPackage(
      "application",
      "application",
      "main.js",
      `import ${JSON.stringify(specifier)}; ${LIFECYCLE}`,
      { other: { id: "@engine/other", version: "1.0.0" } }
    );
    await rejects(
      openGuest(root, [other], { "@engine/other@1.0.0": { secret: "lib" } }),
      /Undeclared guest import/
    );
  });

  test("is not available to Wasm imports", async () => {
    const root = await guestPackage(
      "application",
      "application",
      "main.wasm",
      wasmApplication({ imports: [["meshwork:settings", "get"]] })
    );
    await rejects(openGuest(root), /Undeclared guest import/);
  });

  test("bounds the settings snapshot before starting a worker", async () => {
    await rejects(
      openGuest(await jsApp(LIFECYCLE), [], {
        [APP]: { text: "a".repeat(1024 * 1024) }
      }),
      /byte limit/
    );
  });
});
