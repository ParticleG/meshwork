import {
  packNmesh,
  resolvePackages,
  validateNmeshArchive,
  type NmeshAuthorManifest,
  type NmeshEntry,
  type NmeshPackageKind,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import type { GuestSettingsSnapshot } from "../src/runtime/engine/protocol";
import { createGuestClient } from "../src/runtime/engine/transport";

const encoder = new TextEncoder();

export async function guestPackage(
  name: string,
  kind: NmeshPackageKind,
  entry: NmeshEntry,
  contents: string | Uint8Array,
  dependencies: NmeshAuthorManifest["dependencies"] = {},
  files: Readonly<Record<string, string>> = {},
  version = "1.0.0"
): Promise<ValidatedNmeshPackage> {
  const packed = await packNmesh({
    manifest: {
      formatVersion: 2,
      package: { id: `@engine/${name}`, version, kind },
      ...(kind === "application" ? { abi: 2 } : {}),
      entry,
      dependencies
    },
    files: {
      ...Object.fromEntries(
        Object.entries(files).map(([path, text]) => [
          path,
          encoder.encode(text)
        ])
      ),
      [entry]:
        typeof contents === "string" ? encoder.encode(contents) : contents
    }
  });
  return validateNmeshArchive(packed.bytes);
}

export function openGuest(
  root: ValidatedNmeshPackage,
  installed: readonly ValidatedNmeshPackage[] = [],
  settings: GuestSettingsSnapshot = {}
) {
  return createGuestClient(
    resolvePackages(root, installed),
    root,
    settings,
    () =>
      new Worker(
        new URL("../src/runtime/engine/guest-worker.ts", import.meta.url),
        { type: "module" }
      )
  );
}

const i32 = 0x7f;
const i64 = 0x7e;

function leb(value: number): number[] {
  const bytes: number[] = [];
  do {
    const next = value >>> 7;
    bytes.push((value & 0x7f) | (next ? 0x80 : 0));
    value = next;
  } while (value);
  return bytes;
}

function signed(value: bigint): number[] {
  const bytes: number[] = [];
  for (;;) {
    const byte = Number(value & 0x7fn);
    value >>= 7n;
    if ((value === 0n && !(byte & 0x40)) || (value === -1n && byte & 0x40)) {
      bytes.push(byte);
      return bytes;
    }
    bytes.push(byte | 0x80);
  }
}

function vector(items: readonly (readonly number[])[]): number[] {
  return [...leb(items.length), ...items.flat()];
}

function section(id: number, items: readonly (readonly number[])[]): number[] {
  const bytes = vector(items);
  return [id, ...leb(bytes.length), ...bytes];
}

function nameBytes(name: string): number[] {
  const bytes = encoder.encode(name);
  return [...leb(bytes.length), ...bytes];
}

function type(args: readonly number[], result: number): number[] {
  return [0x60, args.length, ...args, 1, result];
}

function fnExport(name: string, index: number): number[] {
  return [...nameBytes(name), 0, ...leb(index)];
}

function body(code: readonly number[]): number[] {
  // No local declarations; parameters are available through local.get.
  return [...leb(code.length + 2), 0, ...code, 0x0b];
}

function binary(
  sections: readonly (readonly number[])[]
): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, ...sections.flat()]);
}

export function wasmScalars(importFromJs = false): Uint8Array<ArrayBuffer> {
  const firstLocal = importFromJs ? 1 : 0;
  return binary([
    section(1, [type([i32], i32), type([i64], i64)]),
    ...(importFromJs
      ? [section(2, [[...nameBytes("bridge"), ...nameBytes("add"), 0, 0]])]
      : []),
    section(3, [[0], [1]]),
    section(7, [
      fnExport("adjust", firstLocal),
      fnExport("increment64", firstLocal + 1)
    ]),
    section(10, [
      // param + 1, or invoke the declared JS add function for the same result.
      body(importFromJs ? [0x20, 0, 0x10, 0] : [0x20, 0, 0x41, 1, 0x6a]),
      body([0x20, 0, 0x42, 1, 0x7c])
    ])
  ]);
}

interface ApplicationOptions {
  readonly imports?: readonly (readonly [string, string])[];
  readonly memory?: readonly number[];
  readonly initial?: readonly number[];
}

/** An `initial` body returning `(i64(ptr) << 32) | i64(len)`, its own request JSON. */
export const echoRequest = [0x20, 0, 0xad, 0x42, 32, 0x86, 0x20, 1, 0xad, 0x84];

export function wasmApplication({
  imports = [],
  memory = [1, 1, 1],
  initial
}: ApplicationOptions = {}): Uint8Array<ArrayBuffer> {
  const scene = '{"width":1,"height":1,"cells":[],"actions":[],"status":"0"}';
  const sceneBytes = encoder.encode(scene);
  const scenePointer = 128n;
  const result = [0x42, ...signed((32n << 32n) | 1n)];
  const calls = imports.flatMap((_, index) => [0x10, ...leb(index)]);
  const firstLocal = imports.length;
  return binary([
    section(1, [type([i32], i32), type([i32, i32], i64)]),
    ...(imports.length
      ? [
          section(
            2,
            imports.map(([source, name]) => [
              ...nameBytes(source),
              ...nameBytes(name),
              0,
              0
            ])
          )
        ]
      : []),
    section(3, [[0], [1], [1], [1]]),
    section(5, [memory]),
    section(7, [
      [...nameBytes("memory"), 2, 0],
      fnExport("alloc", firstLocal),
      fnExport("initial", firstLocal + 1),
      fnExport("update", firstLocal + 2),
      fnExport("view", firstLocal + 3)
    ]),
    section(10, [
      // One reusable request buffer at address 0. Tests pass single-digit seeds and states.
      body([0x41, 0]),
      // result[0] = ascii(import_n(...import_1(digit(input[1]))))
      body(
        initial ?? [
          0x41,
          32,
          0x20,
          0,
          0x2d,
          0,
          1,
          0x41,
          48,
          0x6b,
          ...calls,
          0x41,
          48,
          0x6a,
          0x3a,
          0,
          0,
          ...result
        ]
      ),
      // result[0] = ascii(digit(input[1]) + digit(input[len - 3])): the state digit
      // plus the single-digit `at` that ends the input, as in `[6,{…,"at":1}]`.
      body([
        0x41,
        32,
        0x20,
        0,
        0x2d,
        0,
        1,
        0x20,
        0,
        0x20,
        1,
        0x6a,
        0x41,
        3,
        0x6b,
        0x2d,
        0,
        0,
        0x41,
        48,
        0x6b,
        0x6a,
        0x3a,
        0,
        0,
        ...result
      ]),
      // Patch the scene's status digit from [state].
      body([
        0x41,
        ...signed(scenePointer + BigInt(scene.indexOf('"0"') + 1)),
        0x20,
        0,
        0x2d,
        0,
        1,
        0x3a,
        0,
        0,
        0x42,
        ...signed((scenePointer << 32n) | BigInt(sceneBytes.length))
      ])
    ]),
    section(11, [
      [
        0,
        0x41,
        ...signed(scenePointer),
        0x0b,
        ...leb(sceneBytes.length),
        ...sceneBytes
      ]
    ])
  ]);
}
