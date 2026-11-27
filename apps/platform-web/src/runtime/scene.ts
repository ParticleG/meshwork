import type { JsonValue } from "@meshwork/core";

export type Input =
  | { type: "action"; id: string }
  | { type: "cell"; x: number; y: number }
  | { type: "tick" }
  | { type: "effect"; id: string; value: JsonValue };
export type ImageRef = { package: string; path: string };
export type Cell = {
  x: number;
  y: number;
  text?: string;
  color?: string;
  label?: string;
  key?: string;
  fromX?: number;
  fromY?: number;
  image?: ImageRef;
};
export type Action = {
  id: string;
  label: string;
  key?: string;
  keys?: string[];
  buttons?: number[];
};
export type Frame = { duration: number; cells: Cell[] };
export type Effect =
  | {
      kind: "network";
      id: string;
      url: string;
      method?: "GET" | "POST";
      value?: JsonValue;
    }
  | {
      kind: "userData.get" | "userData.set";
      id: string;
      key: string;
      value?: JsonValue;
    };
export type Scene = {
  width: number;
  height: number;
  status: string;
  cells: Cell[];
  actions: Action[];
  tickMs?: number;
  frames?: Frame[];
  effects?: Effect[];
};

function object(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function integer(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}
function text(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length <= max;
}
function list(
  v: unknown,
  max: number,
  predicate: (item: unknown) => boolean
): boolean {
  return Array.isArray(v) && v.length <= max && v.every(predicate);
}
function cell(v: unknown): boolean {
  return (
    object(v) &&
    integer(v.x, -128, 255) &&
    integer(v.y, -128, 255) &&
    (v.fromX === undefined || integer(v.fromX, -128, 255)) &&
    (v.fromY === undefined || integer(v.fromY, -128, 255)) &&
    (v.label === undefined || text(v.label, 512)) &&
    (v.text === undefined || text(v.text, 256)) &&
    (v.key === undefined || text(v.key, 256)) &&
    (v.color === undefined ||
      (text(v.color, 32) &&
        /^(?:#[a-f\d]{3,4}|#[a-f\d]{6}(?:[a-f\d]{2})?|[a-z]+)$/i.test(
          v.color
        ))) &&
    (v.image === undefined ||
      (object(v.image) &&
        text(v.image.package, 256) &&
        text(v.image.path, 512)))
  );
}
function action(v: unknown): boolean {
  return (
    object(v) &&
    text(v.id, 256) &&
    text(v.label, 512) &&
    (v.key === undefined || text(v.key, 64)) &&
    (v.keys === undefined || list(v.keys, 32, k => text(k, 64))) &&
    (v.buttons === undefined || list(v.buttons, 32, b => integer(b, 0, 63)))
  );
}
function effect(v: unknown): boolean {
  if (!object(v) || !text(v.id, 256) || !v.id) return false;
  if (v.kind === "network")
    return (
      text(v.url, 2048) &&
      (v.method === undefined || v.method === "GET" || v.method === "POST")
    );
  return (
    (v.kind === "userData.get" || v.kind === "userData.set") &&
    text(v.key, 256) &&
    !!v.key &&
    (v.kind !== "userData.set" || v.value !== undefined)
  );
}

/** The guest has already crossed a bounded JSON bridge. Only validated fields drive host APIs. */
export function readScene(v: unknown): Scene {
  if (
    !object(v) ||
    !integer(v.width, 1, 128) ||
    !integer(v.height, 1, 128) ||
    v.width * v.height > 4096 ||
    !text(v.status, 8192) ||
    !list(v.cells, 8192, cell) ||
    !list(v.actions, 256, action) ||
    (v.tickMs !== undefined && !integer(v.tickMs, 16, 60000)) ||
    (v.frames !== undefined &&
      !list(
        v.frames,
        128,
        f =>
          object(f) && integer(f.duration, 1, 5000) && list(f.cells, 8192, cell)
      )) ||
    (v.effects !== undefined && !list(v.effects, 16, effect))
  ) {
    throw new Error("Application returned an invalid scene");
  }
  return v as Scene;
}
