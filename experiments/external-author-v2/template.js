import theme from "@probe/assets";

export function probeScene(answer, result, actions, pending) {
  return {
    width: 1,
    height: 1,
    cells: [
      {
        x: 0,
        y: 0,
        text: String(answer),
        label: theme.label,
        color: theme.color
      }
    ],
    status: `${theme.title}: WASM sum ${answer} — ${result}`,
    actions,
    effects: pending ? [pending] : []
  };
}
