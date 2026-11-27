import { add } from "@probe/math";
import { probeScene } from "@probe/template";

const actions = [
  { id: "network", label: "Fetch loopback JSON" },
  { id: "write", label: "Write local data" },
  { id: "read", label: "Read local data" }
];

export function initial() {
  return { answer: add(20, 22), request: 0, pending: null, result: "ready" };
}

export function update(state, input) {
  if (input.type === "effect" && input.id === state.pending?.id) {
    const { ok, data, error } = input.value;
    const result = ok ? JSON.stringify(data) : `denied/failed: ${error}`;
    return {
      ...state,
      pending: null,
      result: `${state.pending.kind}: ${result}`
    };
  }
  if (input.type !== "action" || state.pending !== null) return state;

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

export function view(state) {
  return probeScene(state.answer, state.result, actions, state.pending);
}
