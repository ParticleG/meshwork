import { add } from "@probe/math";
import { probeScene } from "@probe/template";
import { get } from "meshwork:settings";

const PACKAGE = "@external/compose-probe";
const PALETTE = { teal: "#73bdcb", amber: "#e0a43a", violet: "#9b7fd1" };
const BADGES = { wasm: "W", json: "J", net: "N" };
const actions = [
  {
    id: "network",
    label: "Fetch loopback JSON",
    bindings: [[{ device: "key", code: "KeyF" }]]
  },
  {
    id: "write",
    label: "Write local data",
    bindings: [[{ device: "key", code: "KeyW" }]]
  },
  {
    id: "read",
    label: "Read local data",
    bindings: [[{ device: "key", code: "KeyR" }]]
  }
];

export function initial(seed, settings) {
  return {
    answer: add(20, 22),
    request: 0,
    pending: null,
    result: "ready",
    settings
  };
}

export function update(state, input) {
  // The host has already applied this input's changes, so `get()` has them.
  if (input.type === "settings") return { ...state, settings: get() };
  if (input.type === "effect" && input.id === state.pending?.id) {
    const { ok, data, error } = input.value;
    const result = ok ? JSON.stringify(data) : `denied/failed: ${error}`;
    return {
      ...state,
      pending: null,
      result: `${state.pending.kind}: ${result}`
    };
  }
  if (input.type !== "press" || state.pending !== null) return state;

  const request = state.request + 1;
  const id = `probe-${request}`;
  let pending;
  if (input.id === "network") {
    pending = { id, kind: "network", url: "http://127.0.0.1:7687/probe.json" };
  } else if (input.id === "write") {
    pending = {
      id,
      kind: "userData.set",
      key: "probe-value",
      value: { answer: state.answer }
    };
  } else if (input.id === "read") {
    pending = { id, kind: "userData.get", key: "probe-value" };
  } else return state;
  return { ...state, request, pending, result: `${pending.kind}: waiting` };
}

// Every setting type shows up in the scene: color, cells, image, and status.
export function view(state) {
  const scene = probeScene(state.answer, state.result, actions, state.pending);
  const settings = state.settings;
  const color = PALETTE[settings.palette[0]] ?? PALETTE.teal;
  const cells = settings.highlight
    ? scene.cells.map(cell => ({ ...cell, color }))
    : [...scene.cells];
  for (let index = 0; index < settings.markers; index += 1)
    cells.push({
      x: 1 + index,
      y: 0,
      text: "•",
      color,
      label: `Marker ${index + 1}`
    });
  if (settings.portrait)
    cells.push({
      x: 7,
      y: 0,
      image: { package: PACKAGE, setting: "portrait" },
      label: `Portrait ${settings.portrait.width}×${settings.portrait.height}`
    });
  settings.badges.forEach((badge, index) =>
    cells.push({ x: index, y: 1, text: BADGES[badge], label: `Badge ${badge}` })
  );
  cells.push({
    x: 0,
    y: 2,
    text: settings.greeting,
    label: `Greeting: ${settings.greeting}`
  });
  const payload = settings.payload
    ? `${settings.payload.bytes} B ${settings.payload.mediaType}`
    : "none";
  return {
    ...scene,
    width: 8,
    height: 3,
    cells,
    status: `${scene.status} — scale ${settings.scale}x · extra ${JSON.stringify(settings.extra)} · payload ${payload}`
  };
}
