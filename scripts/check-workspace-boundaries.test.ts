import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkWorkspaceBoundaries } from "./check-workspace-boundaries";

const temporaryRoots: string[] = [];

interface FixtureOptions {
  appManifest?: Record<string, unknown>;
  coreManifest?: Record<string, unknown>;
  packageFormatManifest?: Record<string, unknown>;
  files?: Record<string, string>;
  rootWorkspaces?: string[];
}

function writeJson(root: string, path: string, value: unknown): void {
  const absolutePath = join(root, path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, `${JSON.stringify(value, null, 2)}\n`);
}

function createFixture(options: FixtureOptions = {}): string {
  const root = mkdtempSync(join(tmpdir(), "meshwork-boundaries-"));
  temporaryRoots.push(root);
  writeJson(root, "package.json", {
    private: true,
    workspaces: options.rootWorkspaces ?? [
      "apps/platform-web",
      "packages/core",
      "packages/package-format"
    ]
  });
  writeJson(root, "apps/platform-web/package.json", {
    name: "@meshwork/platform-web",
    private: true,
    scripts: { check: "tsc --noEmit" },
    dependencies: {
      "@meshwork/core": "workspace:*",
      "@meshwork/package-format": "workspace:*"
    },
    ...options.appManifest
  });
  writeJson(root, "packages/core/package.json", {
    name: "@meshwork/core",
    version: "0.0.1",
    scripts: { check: "tsc --noEmit" },
    exports: {
      ".": "./src/index.ts",
      "./public": "./src/public.ts"
    },
    ...options.coreManifest
  });
  writeJson(root, "packages/package-format/package.json", {
    name: "@meshwork/package-format",
    version: "0.1.0",
    scripts: { check: "tsc --noEmit" },
    exports: {
      ".": "./src/index.ts"
    },
    ...options.packageFormatManifest
  });
  const files = options.files ?? {
    "apps/platform-web/src/main.ts": [
      'import { version } from "@meshwork/core";',
      'import { formatVersion } from "@meshwork/package-format";',
      "console.log(formatVersion, version);"
    ].join("\n"),
    "packages/core/src/index.ts":
      'export { value } from "./public";\nexport const version = 1;\n',
    "packages/core/src/public.ts": "export const value = 1;\n",
    "packages/package-format/src/index.ts":
      'export const formatVersion = "1";\n'
  };
  for (const [path, source] of Object.entries(files)) {
    const absolutePath = join(root, path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, source);
  }
  return root;
}
function createRulesetFixture(
  source: string,
  additionalFiles: Record<string, string> = {}
): string {
  return createFixture({
    files: {
      "apps/platform-web/src/rulesets/game/index.ts": source,
      "apps/platform-web/src/rulesets/game/helpers.ts":
        "export const double = (value: number): number => value * 2;\n",
      "packages/core/src/index.ts":
        "export interface Rules<T> { readonly initial: T }\n",
      "packages/core/src/public.ts":
        "export type PlayerId = string & { readonly player: unique symbol };\n",
      ...additionalFiles
    }
  });
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

describe("checkWorkspaceBoundaries", () => {
  test("accepts declared workspaces that use package exports", () => {
    const report = checkWorkspaceBoundaries(createFixture());

    expect(report.workspaces).toEqual([
      "apps/platform-web",
      "packages/core",
      "packages/package-format"
    ]);
    expect(report.violations).toEqual([]);
  });

  test("rejects a dependency from a package workspace to an app workspace", () => {
    const root = createFixture({
      coreManifest: {
        optionalDependencies: { "@meshwork/platform-web": "workspace:*" }
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toContainEqual(
      expect.objectContaining({
        rule: "package-to-app-dependency",
        workspace: "packages/core",
        offending: "@meshwork/platform-web",
        file: "packages/core/package.json"
      })
    );
  });

  test("rejects forbidden core modules found through the compiler AST", () => {
    const root = createFixture({
      files: {
        "packages/core/src/index.ts": [
          '// require("quasar") in a comment is not an import',
          "const framework = require(`vue`);",
          "export { framework };"
        ].join("\n"),
        "apps/platform-web/src/main.vue":
          '<script setup lang="ts">\nimport("@meshwork/core");\n</script>\n'
      }
    });

    const violations = checkWorkspaceBoundaries(root).violations;
    expect(violations).toContainEqual(
      expect.objectContaining({
        rule: "forbidden-core-import",
        workspace: "packages/core",
        offending: "vue",
        file: "packages/core/src/index.ts"
      })
    );
    expect(violations.some(({ offending }) => offending === "quasar")).toBe(
      false
    );
  });

  test("rejects a relative source import that crosses workspace roots", () => {
    const root = createFixture({
      files: {
        "apps/platform-web/src/main.ts":
          'export { version } from "../../../packages/core/src/index";\n',
        "packages/core/src/index.ts": "export const version = 1;\n"
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toContainEqual(
      expect.objectContaining({
        rule: "cross-workspace-relative-import",
        workspace: "apps/platform-web",
        offending: "../../../packages/core/src/index",
        file: "apps/platform-web/src/main.ts"
      })
    );
  });

  test("rejects workspace internals that package exports do not expose", () => {
    const root = createFixture({
      files: {
        "apps/platform-web/src/main.ts":
          'import "@meshwork/core/src/private";\n',
        "packages/core/src/private.ts": "export const privateValue = 1;\n"
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toContainEqual(
      expect.objectContaining({
        rule: "workspace-internal-import",
        workspace: "apps/platform-web",
        offending: "@meshwork/core/src/private",
        file: "apps/platform-web/src/main.ts"
      })
    );
  });

  test("rejects package-format subpaths not declared by its root-only export", () => {
    const root = createFixture({
      files: {
        "apps/platform-web/src/main.ts":
          'import "@meshwork/package-format/private";\n',
        "packages/core/src/index.ts": "export const version = 1;\n",
        "packages/package-format/src/index.ts":
          "export const formatVersion = 1;\n",
        "packages/package-format/src/private.ts":
          "export const privateValue = 1;\n"
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toContainEqual(
      expect.objectContaining({
        rule: "workspace-internal-import",
        workspace: "apps/platform-web",
        offending: "@meshwork/package-format/private",
        file: "apps/platform-web/src/main.ts"
      })
    );
  });

  test("keeps all package-format files workspace-independent and allows Node outside its library", () => {
    const root = createFixture({
      files: {
        "apps/platform-web/src/main.ts": "export const appValue = 1;\n",
        "packages/core/src/index.ts": "export const version = 1;\n",
        "packages/package-format/src/index.ts": [
          'import "node:crypto";',
          'import "bun";',
          'import "@meshwork/core";',
          'import "@meshwork/platform-web";'
        ].join("\n"),
        "packages/package-format/src/cli.ts": [
          'import "node:fs";',
          'import "@meshwork/core";',
          'import "../../core/src/index";'
        ].join("\n"),
        "packages/package-format/test/format.test.ts": [
          'import "bun:test";',
          'import "@meshwork/core";'
        ].join("\n"),
        "packages/package-format/tsup.config.ts": [
          'import "node:path";',
          'import "@meshwork/core";'
        ].join("\n")
      }
    });

    const violations = checkWorkspaceBoundaries(root).violations;
    for (const offending of [
      "node:crypto",
      "bun",
      "@meshwork/core",
      "@meshwork/platform-web"
    ])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "forbidden-package-format-import",
          workspace: "packages/package-format",
          offending,
          file: "packages/package-format/src/index.ts"
        })
      );
    expect(violations).toContainEqual(
      expect.objectContaining({
        rule: "forbidden-package-format-import",
        workspace: "packages/package-format",
        offending: "@meshwork/core",
        file: "packages/package-format/src/cli.ts"
      })
    );
    expect(violations).toContainEqual(
      expect.objectContaining({
        rule: "forbidden-package-format-import",
        workspace: "packages/package-format",
        offending: "../../core/src/index",
        file: "packages/package-format/src/cli.ts"
      })
    );
    for (const file of [
      "packages/package-format/test/format.test.ts",
      "packages/package-format/tsup.config.ts"
    ])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "forbidden-package-format-import",
          workspace: "packages/package-format",
          offending: "@meshwork/core",
          file
        })
      );
    for (const offending of ["node:fs", "bun:test", "node:path"])
      expect(violations).not.toContainEqual(
        expect.objectContaining({
          rule: "forbidden-package-format-import",
          offending
        })
      );
    expect(violations).toContainEqual(
      expect.objectContaining({
        rule: "package-to-app-dependency",
        workspace: "packages/package-format",
        offending: "@meshwork/platform-web"
      })
    );
  });

  test("rejects package-format metadata dependencies on other workspaces", () => {
    const root = createFixture({
      packageFormatManifest: {
        dependencies: { "@meshwork/core": "workspace:*" },
        optionalDependencies: {
          platform: "file:../../apps/platform-web"
        }
      }
    });

    const violations = checkWorkspaceBoundaries(root).violations;
    for (const offending of ["@meshwork/core", "platform"])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "forbidden-package-format-import",
          workspace: "packages/package-format",
          offending,
          file: "packages/package-format/package.json"
        })
      );
  });

  test("reports duplicate package names and missing local check scripts", () => {
    const root = createFixture({
      appManifest: { name: "@meshwork/core", scripts: {} }
    });

    const violations = checkWorkspaceBoundaries(root).violations;
    expect(violations).toContainEqual(
      expect.objectContaining({
        rule: "duplicate-package-name",
        workspace: "packages/core",
        offending: "@meshwork/core"
      })
    );
    expect(violations).toContainEqual(
      expect.objectContaining({
        rule: "missing-check-script",
        workspace: "apps/platform-web",
        offending: "scripts.check"
      })
    );
  });

  test("reports duplicate, missing, and undeclared workspace paths", () => {
    const root = createFixture({
      rootWorkspaces: [
        "apps/platform-web",
        "apps/platform-web",
        "packages/missing"
      ]
    });

    const violations = checkWorkspaceBoundaries(root).violations;
    expect(violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: "duplicate-workspace-path",
          offending: "apps/platform-web"
        }),
        expect.objectContaining({
          rule: "missing-workspace-path",
          offending: "packages/missing"
        }),
        expect.objectContaining({
          rule: "undeclared-workspace-path",
          offending: "packages/core"
        }),
        expect.objectContaining({
          rule: "undeclared-workspace-path",
          offending: "packages/package-format"
        })
      ])
    );
  });
  test("rejects Node, Bun, database, and browser-storage imports from core", () => {
    const root = createFixture({
      files: {
        "apps/platform-web/src/main.ts": 'import "@meshwork/core";\n',
        "packages/core/src/index.ts": [
          'import "node:fs/promises";',
          'import "bun:sqlite";',
          'import "drizzle-orm/postgres-js";',
          'import "idb-keyval";',
          'type Vue = import("vue").Component;'
        ].join("\n")
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toEqual(
      expect.arrayContaining(
        [
          "node:fs/promises",
          "bun:sqlite",
          "drizzle-orm/postgres-js",
          "idb-keyval",
          "vue"
        ].map(offending =>
          expect.objectContaining({
            rule: "forbidden-core-import",
            workspace: "packages/core",
            offending,
            file: "packages/core/src/index.ts"
          })
        )
      )
    );
  });

  test("rejects extra root workspaces outside the fixed topology", () => {
    const root = createFixture({
      rootWorkspaces: [
        "apps/platform-web",
        "packages/core",
        "packages/package-format",
        "packages/extra",
        "tools/extra"
      ],
      files: {
        "apps/platform-web/src/main.ts": 'import "@meshwork/core";\n',
        "packages/core/src/index.ts": "export const version = 1;\n",
        "packages/extra/package.json":
          '{"name":"@meshwork/extra","scripts":{"check":"true"}}\n',
        "tools/extra/package.json":
          '{"name":"@meshwork/tool","scripts":{"check":"true"}}\n'
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toEqual(
      expect.arrayContaining(
        ["packages/extra", "tools/extra"].map(offending =>
          expect.objectContaining({
            rule: "undeclared-workspace-path",
            workspace: offending,
            offending
          })
        )
      )
    );
  });

  test("rejects aliased file dependencies that target an app workspace", () => {
    const root = createFixture({
      coreManifest: {
        dependencies: {
          "@fixture/platform-alias": "file:../../apps/platform-web"
        }
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toContainEqual(
      expect.objectContaining({
        rule: "package-to-app-dependency",
        workspace: "packages/core",
        offending: "@fixture/platform-alias",
        file: "packages/core/package.json"
      })
    );
  });

  test("rejects path aliases and absolute paths that resolve into apps", () => {
    const root = createFixture({
      files: {
        "tsconfig.json": JSON.stringify({
          compilerOptions: {
            baseUrl: ".",
            paths: { "@root/*": ["*"] }
          }
        }),
        "apps/platform-web/src/main.ts": "export const appValue = 1;\n",
        "packages/core/src/index.ts":
          'import "@root/apps/platform-web/src/main";\n'
      }
    });
    const coreSource = join(root, "packages/core/src/absolute.ts");
    writeFileSync(
      coreSource,
      `import ${JSON.stringify(join(root, "apps/platform-web/src/main"))};\n`
    );

    expect(checkWorkspaceBoundaries(root).violations).toEqual(
      expect.arrayContaining(
        [
          "@root/apps/platform-web/src/main",
          join(root, "apps/platform-web/src/main")
        ].map(offending =>
          expect.objectContaining({
            rule: "package-to-app-dependency",
            workspace: "packages/core",
            offending
          })
        )
      )
    );
  });

  test("checks package export boundaries in import type nodes", () => {
    const root = createFixture({
      files: {
        "apps/platform-web/src/main.ts":
          'type Hidden = import("@meshwork/core/src/private").Hidden;\n',
        "packages/core/src/index.ts": "export const version = 1;\n",
        "packages/core/src/private.ts":
          "export interface Hidden { readonly value: number }\n"
      }
    });

    expect(checkWorkspaceBoundaries(root).violations).toContainEqual(
      expect.objectContaining({
        rule: "workspace-internal-import",
        workspace: "apps/platform-web",
        offending: "@meshwork/core/src/private",
        file: "apps/platform-web/src/main.ts"
      })
    );
  });
  test("accepts pure application-local rules and ignores comments and strings", () => {
    const root = createRulesetFixture(
      [
        'import type { Rules } from "@meshwork/core";',
        'import type { PlayerId } from "@meshwork/core/public";',
        'import { double } from "./helpers";',
        '// fetch(window.location.href); import("pixi.js");',
        'const inertText = "Date.now Math.random require(\\\"node:fs\\\")";',
        "export const rules: Rules<number> = { initial: double(inertText.length) };",
        "export type Player = PlayerId;"
      ].join("\n")
    );

    expect(checkWorkspaceBoundaries(root).violations).toEqual([]);
  });

  test("rejects imports of ruleset internals from outside the ruleset", () => {
    const root = createFixture({
      files: {
        "apps/platform-web/src/main.ts": "",
        "apps/platform-web/src/rulesets/game/index.ts":
          'export { rules } from "./rules";\n',
        "apps/platform-web/src/rulesets/game/rules.ts":
          "export const rules = { initial: 1 };\n",
        "apps/platform-web/src/rulesets/game/validation.ts":
          "export const validate = (): boolean => true;\n",
        "apps/platform-web/src/rulesets/game/model.ts":
          "export interface Model { readonly value: number }\n",
        "apps/platform-web/src/rulesets/game/approval.ts":
          'export const approval = "fixture";\n',
        "packages/core/src/index.ts": "export const version = 1;\n",
        "packages/core/src/public.ts": "export const value = 1;\n"
      }
    });
    writeJson(root, "tsconfig.json", {
      compilerOptions: {
        baseUrl: ".",
        module: "ESNext",
        moduleResolution: "Bundler",
        paths: {
          "#rules/*": ["apps/platform-web/src/rulesets/game/*"]
        }
      }
    });
    const absoluteApproval = join(
      root,
      "apps/platform-web/src/rulesets/game/approval"
    );
    writeFileSync(
      join(root, "apps/platform-web/src/main.ts"),
      [
        'import { publicRules } from "./rulesets/game";',
        'import { rules } from "./rulesets/game/rules";',
        'import { validate } from "./rulesets/game/validation";',
        'import { rules as aliasedRules } from "#rules/rules";',
        `import { approval } from ${JSON.stringify(absoluteApproval)};`,
        'import type { Model } from "./rulesets/game/model";',
        "export { aliasedRules, approval, publicRules, rules, validate };",
        "export type { Model };"
      ].join("\n")
    );

    const violations = checkWorkspaceBoundaries(root).violations;
    for (const offending of [
      "./rulesets/game/rules",
      "./rulesets/game/validation",
      "#rules/rules",
      absoluteApproval,
      "./rulesets/game/model"
    ])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "ruleset-internal-import",
          offending,
          file: "apps/platform-web/src/main.ts"
        })
      );
    expect(violations).not.toContainEqual(
      expect.objectContaining({
        rule: "ruleset-internal-import",
        offending: "./rulesets/game"
      })
    );
  });

  test("rejects framework, DOM adapter, and app-layer imports from rulesets", () => {
    const specifiers = [
      "vue",
      "quasar",
      "pinia",
      "pixi.js",
      "../../adapters/dom",
      "../../features/play",
      "../../platform",
      "../../renderer/pixi",
      "../../stores/game",
      "../../pages/play",
      "../../boot/client",
      "@meshwork/platform-web"
    ];
    const root = createRulesetFixture(
      specifiers
        .map(specifier => `import ${JSON.stringify(specifier)};`)
        .join("\n")
    );

    expect(checkWorkspaceBoundaries(root).violations).toEqual(
      expect.arrayContaining(
        specifiers.map(offending =>
          expect.objectContaining({
            rule: "ruleset-import",
            offending,
            file: "apps/platform-web/src/rulesets/game/index.ts"
          })
        )
      )
    );
  });

  test("rejects authority-bearing module imports from rulesets", () => {
    const specifiers = [
      "./network",
      "./storage",
      "./filesystem",
      "./process",
      "./env",
      "./clock",
      "./random",
      "node:fs",
      "node:process",
      "bun:sqlite",
      "ws",
      "idb-keyval"
    ];
    const root = createRulesetFixture(
      specifiers
        .map(specifier => `export * from ${JSON.stringify(specifier)};`)
        .join("\n")
    );

    expect(checkWorkspaceBoundaries(root).violations).toEqual(
      expect.arrayContaining(
        specifiers.map(offending =>
          expect.objectContaining({ rule: "ruleset-import", offending })
        )
      )
    );
  });

  test("rejects undeclared core exports and relative imports outside rulesets", () => {
    const root = createRulesetFixture(
      [
        'import "@meshwork/core/private";',
        'import "../../../other-app/src/rulesets/game";'
      ].join("\n")
    );

    expect(checkWorkspaceBoundaries(root).violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: "ruleset-import",
          offending: "@meshwork/core/private"
        }),
        expect.objectContaining({
          rule: "ruleset-import",
          offending: "../../../other-app/src/rulesets/game"
        })
      ])
    );
  });

  test("rejects require and every dynamic import form from rulesets", () => {
    const root = createRulesetFixture(
      [
        'const legacy = require("./legacy");',
        'const lazy = import("./helpers");',
        "const moduleName = './helpers';",
        "const indirect = import(moduleName);",
        "export { indirect, lazy, legacy };"
      ].join("\n")
    );

    expect(checkWorkspaceBoundaries(root).violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: "ruleset-import",
          offending: "./legacy"
        }),
        expect.objectContaining({
          rule: "ruleset-import",
          offending: "./helpers"
        }),
        expect.objectContaining({
          rule: "ruleset-import",
          offending: "import()"
        })
      ])
    );
  });

  test("rejects clock, timer, and randomness ambient authority", () => {
    const root = createRulesetFixture(
      [
        "Date.now();",
        "performance.now();",
        "setTimeout(() => undefined, 0);",
        "requestAnimationFrame(() => undefined);",
        "Math.random();",
        'Math["random"]();',
        "crypto.getRandomValues(new Uint8Array(1));",
        'crypto["randomUUID"]();'
      ].join("\n")
    );
    const violations = checkWorkspaceBoundaries(root).violations;

    for (const offending of [
      "Date",
      "performance",
      "setTimeout",
      "requestAnimationFrame",
      "Math.random",
      "crypto.getRandomValues",
      "crypto.randomUUID"
    ])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "ruleset-ambient-authority",
          offending,
          file: "apps/platform-web/src/rulesets/game/index.ts"
        })
      );
  });

  test("rejects ambient roots through aliases, destructuring, and computed access", () => {
    const root = createRulesetFixture(
      [
        "const load = require;",
        'load("./helpers");',
        "const { random } = Math;",
        "random();",
        'globalThis["crypto"];'
      ].join("\n")
    );
    const violations = checkWorkspaceBoundaries(root).violations;

    for (const offending of ["require", "Math", "globalThis"])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "ruleset-ambient-authority",
          offending,
          file: "apps/platform-web/src/rulesets/game/index.ts"
        })
      );
  });

  test("rejects browser, network, worker, and storage ambient authority", () => {
    const root = createRulesetFixture(
      [
        "window.location.href;",
        "document.body;",
        "navigator.userAgent;",
        'fetch("/state");',
        "new XMLHttpRequest();",
        'new WebSocket("ws://example.invalid");',
        'new Worker("worker.js");',
        "localStorage.length;",
        "sessionStorage.length;",
        'indexedDB.open("rules");'
      ].join("\n")
    );
    const violations = checkWorkspaceBoundaries(root).violations;

    for (const offending of [
      "window",
      "document",
      "navigator",
      "fetch",
      "XMLHttpRequest",
      "WebSocket",
      "Worker",
      "localStorage",
      "sessionStorage",
      "indexedDB"
    ])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "ruleset-ambient-authority",
          offending
        })
      );
  });

  test("rejects runtime globals, import.meta, and global-object bypasses", () => {
    const root = createRulesetFixture(
      [
        "process.env.NODE_ENV;",
        "Bun.env.NODE_ENV;",
        "import.meta.url;",
        "globalThis.fetch;",
        "self.fetch;"
      ].join("\n")
    );
    const violations = checkWorkspaceBoundaries(root).violations;

    for (const offending of [
      "process",
      "Bun",
      "import.meta",
      "globalThis",
      "self"
    ])
      expect(violations).toContainEqual(
        expect.objectContaining({
          rule: "ruleset-ambient-authority",
          offending
        })
      );
  });
});
