import { describe, expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";

const appRoot = resolve(import.meta.dir, "..");
const boundaryRoots = [
  resolve(appRoot, "src/platform"),
  resolve(appRoot, "scripts/production-server.ts")
];

const forbiddenBoundaries = [
  {
    name: "HTML mutation",
    pattern:
      /\bv-html\b|\.\s*(?:innerHTML|outerHTML)\s*=|\.\s*insertAdjacentHTML\s*\(/
  },
  {
    name: "string evaluation",
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(/
  },
  {
    name: "dynamic script, worker, or frame",
    pattern:
      /createElement\s*\(\s*["'](?:script|iframe|frame)["']|\bnew\s+(?:Shared)?Worker\s*\(|serviceWorker\s*\.\s*register\s*\(|\bimportScripts\s*\(/
  },
  {
    name: "dynamic network",
    pattern:
      /\bfetch\s*\(|\bnew\s+(?:XMLHttpRequest|WebSocket|EventSource)\s*\(/
  },
  {
    name: "dynamic style injection",
    pattern:
      /\.\s*(?:cssText|textContent)\s*=|setAttribute\s*\(\s*["']style["']|\bnew\s+CSSStyleSheet\s*\(/
  }
] as const;

async function sourceFiles(path: string): Promise<string[]> {
  if (extname(path)) {
    return [path];
  }

  const entries = await readdir(path, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(entry => {
      const child = join(path, entry.name);
      return entry.isDirectory()
        ? sourceFiles(child)
        : Promise.resolve([child]);
    })
  );
  return nested.flat().filter(pathname => /\.(?:ts|tsx|vue)$/.test(pathname));
}

describe("package-data browser sink boundary", () => {
  test("keeps platform and security sources free of executable browser sinks", async () => {
    const files = (await Promise.all(boundaryRoots.map(sourceFiles))).flat();
    const violations: string[] = [];

    for (const filename of files) {
      const source = await readFile(filename, "utf8");
      for (const boundary of forbiddenBoundaries) {
        const match = boundary.pattern.exec(source);
        if (match) {
          const line = source.slice(0, match.index).split("\n").length;
          violations.push(
            `${relative(appRoot, filename)}:${line}: ${boundary.name}`
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });
});

describe("platform-owned offline execution boundary", () => {
  test("keeps worker registration and policy fixed outside package data", async () => {
    const boot = await readFile(
      resolve(appRoot, "src/boot/offline.ts"),
      "utf8"
    );
    const worker = await readFile(resolve(appRoot, "public/sw.js"), "utf8");

    expect(boot).toMatch(
      /serviceWorker\.register\(\s*createWorkerScriptUrl\(environment\.trustedTypes\)/
    );
    expect(boot.match(/serviceWorker\.register\s*\(/g)).toHaveLength(1);
    expect(boot).not.toMatch(/manifest|package|record/i);
    expect(boot).toContain('"meshwork-offline-worker"');
    expect(boot).toContain('OFFLINE_WORKER_URL = "/sw.js"');
    expect(worker).not.toMatch(
      /importScripts|postMessage|trustedTypes|eval\s*\(/
    );
    expect(worker).not.toMatch(/package|record|indexedDB/i);
  });
});
