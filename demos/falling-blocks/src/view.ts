import { wakeDelay } from "@meshwork/autorepeat";
import { pieceCells, type Piece } from "@meshwork/falling-rotation-centers";
import { canHold } from "@meshwork/hold";
import { HEIGHT, WIDTH, dropDistance } from "./mechanics";
import type {
  Active,
  Control,
  Scene,
  SceneAction,
  SceneCell,
  State
} from "./types";

const PIECE_TEXT: Readonly<Record<Piece, string>> = {
  bar: "I",
  square: "O",
  tee: "T",
  "skew-left": "S",
  "skew-right": "Z",
  "hook-left": "J",
  "hook-right": "L"
};
const PIECE_COLOR: Readonly<Record<Piece, string>> = {
  bar: "#4ea5b9",
  square: "#c7b84d",
  tee: "#8a68a6",
  "skew-left": "#b85d62",
  "skew-right": "#5d9f68",
  "hook-left": "#5876a3",
  "hook-right": "#c78945"
};
const GHOST_COLOR = "#8b949e";
const FLASH_COLOR = "#ece7d5";
const PANEL_LABEL_X = WIDTH + 1;
const PANEL_PIECE_X = PANEL_LABEL_X + 1;
const PANEL_PIECE_WIDTH = 4;
const DISPLAY_WIDTH = PANEL_PIECE_X + PANEL_PIECE_WIDTH;
const HOLD_Y = 1;
const FIRST_NEXT_Y = 5;
const NEXT_SPACING = 3;

const key = (code: string): readonly Control[] => [{ device: "key", code }];
const pad = (button: number): readonly Control[] => [{ device: "pad", button }];
const stick = (axis: number, direction: -1 | 1): readonly Control[] => [
  { device: "axis", axis, direction }
];
const gesture = (
  name: Extract<Control, { device: "gesture" }>["gesture"]
): readonly Control[] => [{ device: "gesture", gesture: name }];

// Default bindings; players remap them per application.
const MOVEMENT_ACTIONS: readonly SceneAction[] = [
  {
    id: "move-left",
    label: "Move left",
    bindings: [key("ArrowLeft"), pad(14), stick(0, -1), gesture("swipe-left")]
  },
  {
    id: "move-right",
    label: "Move right",
    bindings: [key("ArrowRight"), pad(15), stick(0, 1), gesture("swipe-right")]
  },
  {
    id: "soft-drop",
    label: "Soft drop",
    bindings: [key("ArrowDown"), pad(13), stick(1, 1), gesture("long-press")]
  },
  {
    id: "rotate-clockwise",
    label: "Rotate clockwise",
    bindings: [key("ArrowUp"), key("KeyX"), pad(12), pad(0), gesture("tap")]
  },
  {
    id: "rotate-counterclockwise",
    label: "Rotate counterclockwise",
    bindings: [key("KeyZ"), pad(2), gesture("two-finger-tap")]
  },
  {
    id: "hard-drop",
    label: "Hard drop",
    bindings: [key("Space"), pad(1), gesture("swipe-down")]
  }
];
const ALL_ACTIONS: readonly SceneAction[] = [
  ...MOVEMENT_ACTIONS,
  {
    id: "hold",
    label: "Hold",
    bindings: [
      key("KeyC"),
      key("ShiftLeft"),
      key("ShiftRight"),
      pad(4),
      pad(5),
      gesture("swipe-up")
    ]
  }
];

function addActive(cells: SceneCell[], state: State, active: Active): void {
  const shape = pieceCells(active.piece, active.rotation);
  const distance = dropDistance(active, state.board);
  const text = PIECE_TEXT[active.piece];
  const color = PIECE_COLOR[active.piece];
  for (const [index, block] of shape.entries()) {
    const x = active.origin.x + block.x;
    const y = active.origin.y + block.y;
    cells.push({
      x,
      y,
      text,
      color,
      label: `Falling ${text} piece`,
      key: `active:${state.spawnCount}:${index}`
    });
    if (
      state.settings.ghost &&
      distance > 0 &&
      !shape.some(cell => cell.x === block.x && cell.y === block.y + distance)
    ) {
      cells.push({
        x,
        y: y + distance,
        text: "·",
        color: GHOST_COLOR,
        label: `${text} landing preview`,
        key: `ghost:${state.spawnCount}:${index}`
      });
    }
  }
}

function addMini(
  cells: SceneCell[],
  piece: Piece,
  y: number,
  label: string,
  slot: string
): void {
  const shape = pieceCells(piece, 0);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  for (const block of shape) {
    minX = Math.min(minX, block.x);
    minY = Math.min(minY, block.y);
    maxX = Math.max(maxX, block.x);
  }
  const width = maxX - minX + 1;
  const left = PANEL_PIECE_X + Math.floor((PANEL_PIECE_WIDTH - width) / 2);
  for (const [index, block] of shape.entries()) {
    cells.push({
      x: left + block.x - minX,
      y: y + block.y - minY,
      text: PIECE_TEXT[piece],
      color: PIECE_COLOR[piece],
      label: `${label}: ${PIECE_TEXT[piece]} piece`,
      key: `${slot}:${piece}:${index}`
    });
  }
}

function lockFrame(cells: SceneCell[], lock: NonNullable<State["lastLock"]>) {
  const { landed, rows } = lock;
  const flashed = new Map<number, SceneCell>();
  for (const block of pieceCells(landed.piece, landed.rotation)) {
    const x = landed.origin.x + block.x;
    const y = landed.origin.y + block.y;
    const text = PIECE_TEXT[landed.piece];
    flashed.set(y * DISPLAY_WIDTH + x, {
      x,
      y,
      text,
      color: FLASH_COLOR,
      label: `Locked ${text} piece`,
      key: `flash:${x}:${y}`
    });
  }
  for (const y of rows) {
    for (let x = 0; x < WIDTH; x++) {
      flashed.set(y * DISPLAY_WIDTH + x, {
        x,
        y,
        color: FLASH_COLOR,
        label: `Cleared row ${y + 1}`,
        key: `flash:${x}:${y}`
      });
    }
  }
  return {
    duration: rows.length ? 240 : 140,
    cells: [
      ...cells.filter(cell => !flashed.has(cell.y * DISPLAY_WIDTH + cell.x)),
      ...flashed.values()
    ]
  };
}

export function view(state: State): Scene {
  const cells: SceneCell[] = [];
  for (const [y, row] of state.board.entries()) {
    for (const [x, piece] of row.entries()) {
      if (piece === null) continue;
      const text = PIECE_TEXT[piece];
      cells.push({
        x,
        y,
        text,
        color: PIECE_COLOR[piece],
        label: `Locked ${text} piece`,
        key: `board:${x}:${y}`
      });
    }
  }
  const { active, held } = state;
  if (active !== null) addActive(cells, state, active);

  cells.push({
    x: PANEL_LABEL_X,
    y: HOLD_Y,
    text: "H",
    label: "Hold",
    key: "hold-label"
  });
  if (held === null) {
    cells.push({
      x: PANEL_PIECE_X + 1,
      y: HOLD_Y,
      text: "–",
      label: "Hold: empty",
      key: "hold-empty"
    });
  } else addMini(cells, held, HOLD_Y, "Hold", "held");
  cells.push({
    x: PANEL_LABEL_X,
    y: FIRST_NEXT_Y - 1,
    text: "N",
    label: "Upcoming pieces",
    key: "next-label"
  });
  for (const [index, piece] of state.next.entries()) {
    const y = FIRST_NEXT_Y + index * NEXT_SPACING;
    cells.push({
      x: PANEL_LABEL_X,
      y,
      text: String(index + 1),
      label: `Next ${index + 1}`,
      key: `next-label:${index}`
    });
    addMini(cells, piece, y, `Next ${index + 1}`, `next:${index}`);
  }

  const holdReady = active !== null && canHold(state.holdUsed);
  const holdText = held === null ? "empty" : PIECE_TEXT[held];
  const holdState = holdReady
    ? "ready"
    : active && state.holdUsed
      ? "used"
      : "unavailable";
  const next = state.next.map(piece => PIECE_TEXT[piece]).join(" ") || "–";
  const playing = state.status === "playing";
  const heading = playing ? "" : "Game over · ";
  const scene: Scene = {
    width: DISPLAY_WIDTH,
    height: Math.max(HEIGHT, FIRST_NEXT_Y + NEXT_SPACING * state.next.length),
    cells,
    actions: active === null ? [] : holdReady ? ALL_ACTIONS : MOVEMENT_ACTIONS,
    status: `${heading}Score: ${state.score} · Lines: ${state.lines} · Next: ${next} · Hold: ${holdText} (${holdState})`
  };
  // Wake for the next gravity step, lock deadline, or held-action repeat.
  if (playing && active !== null)
    scene.wakeMs = wakeDelay(state.now, [
      state.gravityAt,
      state.lockAt,
      ...Object.values(state.repeats)
    ]);
  if (state.lastLock !== null)
    scene.frames = [lockFrame(cells, state.lastLock)];
  return scene;
}
