import assets from "@meshwork/disk-flipping-assets";
import {
  DISK_FLIPPING_BOARD_SIZE,
  createDiskFlippingPosition,
  createInitialDiskFlippingState,
  listLegalMoves,
  placeDisk,
  scoreDiskFlipping,
  type DiskFlippingCell,
  type DiskFlippingCoordinate,
  type DiskFlippingPlayer,
  type DiskFlippingState
} from "@meshwork/rules-disk-flipping";
import {
  createBoardApplication,
  type BoardCell,
  type BoardSettings
} from "@meshwork/template-board-controls";
import { get } from "meshwork:settings";

type Scenario = "opening" | "forced-pass";
/** Digest of each disk face's image setting; null draws the palette color. */
type DiskFaces = {
  readonly dark: string | null;
  readonly light: string | null;
};
type DiskGame = {
  readonly scenario: Scenario;
  readonly position: DiskFlippingState;
  readonly flipped: readonly DiskFlippingCoordinate[];
  readonly passed: DiskFlippingPlayer | null;
  readonly faces: DiskFaces;
};

const SIZE = DISK_FLIPPING_BOARD_SIZE;
const PLAYER_NAMES = { dark: "Dark", light: "Light" };
/** Image references name this package's own settings. */
const PACKAGE_ID = "@meshwork/game-disk-flipping";
const FACE_SETTINGS = { dark: "darkDisk", light: "lightDisk" } as const;
const practice = createDiskFlippingPosition(
  assets.passPractice.rows.map(row =>
    Array.from(row, (code): DiskFlippingCell => {
      if (code === "D") return "dark";
      if (code === "L") return "light";
      if (code === ".") return null;
      throw new TypeError(`Unknown disk in practice board: ${code}`);
    })
  ),
  "dark"
);

/** Image settings arrive as `{ sha256, mediaType, width, height }` or null. */
function imageDigest(value: unknown): string | null {
  return typeof value === "object" &&
    value !== null &&
    "sha256" in value &&
    typeof value.sha256 === "string"
    ? value.sha256
    : null;
}

function readFaces(settings: BoardSettings): DiskFaces {
  return {
    dark: imageDigest(settings[FACE_SETTINGS.dark]),
    light: imageDigest(settings[FACE_SETTINGS.light])
  };
}

function startScenario(scenario: Scenario, faces: DiskFaces): DiskGame {
  return {
    scenario,
    position:
      scenario === "opening" ? createInitialDiskFlippingState() : practice,
    flipped: [],
    passed: null,
    faces
  };
}

export const { initial, update, view } = createBoardApplication<
  DiskGame,
  typeof assets.palettes.plain
>({
  palettes: assets.palettes,
  initial: (_seed, settings) => startScenario("opening", readFaces(settings)),
  restart: game => startScenario(game.scenario, game.faces),
  update(game, input) {
    if (input.type === "settings") {
      // `get()` already reflects this input's changes to this package.
      const faces = readFaces(get());
      return faces.dark === game.faces.dark && faces.light === game.faces.light
        ? game
        : { ...game, faces };
    }
    if (input.type === "press") {
      if (input.id === "scenario-opening")
        return startScenario("opening", game.faces);
      if (input.id === "scenario-forced-pass")
        return startScenario("forced-pass", game.faces);
    }
    const player = game.position.activePlayer;
    if (input.type !== "cell" || player === null) return game;
    const decision = placeDisk(game.position, {
      schemaVersion: 1,
      kind: "place",
      player,
      x: input.x,
      y: input.y
    });
    if (!decision.accepted) return game;
    const flipped: DiskFlippingCoordinate[] = [];
    let passed: DiskFlippingPlayer | null = null;
    for (const event of decision.events) {
      if (event.kind === "flipped") flipped.push(...event.cells);
      else if (event.kind === "passed") passed = event.player;
    }
    return { ...game, position: decision.state, flipped, passed };
  },
  view(game, palette) {
    const { position, scenario, faces } = game;
    const legal = new Set(
      listLegalMoves(position).map(({ x, y }) => y * SIZE + x)
    );
    const cells: BoardCell[] = [];
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const disk = position.board[y]![x]!;
        const available = legal.has(y * SIZE + x);
        const cell: BoardCell = {
          x,
          y,
          key: `square:${x},${y}`,
          label: `${x + 1}, ${y + 1}: ${disk ? `${PLAYER_NAMES[disk]} disk` : available ? "Legal move" : "Empty"}`
        };
        if (disk && faces[disk] !== null) {
          cell.image = { package: PACKAGE_ID, setting: FACE_SETTINGS[disk] };
          cell.color = palette.board;
        } else {
          cell.text =
            disk === "dark"
              ? "●"
              : disk === "light"
                ? "○"
                : available
                  ? "·"
                  : "";
          cell.color = disk
            ? palette[disk]
            : available
              ? palette.legal
              : palette.board;
        }
        cells.push(cell);
      }
    }
    const score = position.result ?? scoreDiskFlipping(position.board);
    const title =
      scenario === "opening" ? "Opening board" : assets.passPractice.title;
    const turn = position.activePlayer
      ? `${PLAYER_NAMES[position.activePlayer]} to move`
      : score.winner === "draw"
        ? "Draw"
        : `${PLAYER_NAMES[score.winner]} wins`;
    const status = [title, turn, `Dark ${score.dark} · Light ${score.light}`];
    if (game.passed) status.push(`${PLAYER_NAMES[game.passed]} passes`);
    if (position.status === "playing") status.push(`${legal.size} legal moves`);

    const scene = {
      width: SIZE,
      height: SIZE,
      cells,
      status: status.join(" — "),
      actions: [
        {
          ...(scenario === "opening"
            ? { id: "scenario-forced-pass", label: assets.passPractice.title }
            : { id: "scenario-opening", label: "Opening board" }),
          bindings: [
            [{ device: "key" as const, code: "KeyP" }],
            [{ device: "pad" as const, button: 2 }]
          ]
        }
      ]
    };
    if (game.flipped.length === 0) return scene;

    const flipped = new Set(game.flipped.map(({ x, y }) => y * SIZE + x));
    return {
      ...scene,
      frames: [
        {
          duration: 110,
          // Flipping disks show the turn glyph, never a face image.
          cells: cells.map((cell, index) => {
            if (!flipped.has(index)) return cell;
            const { x, y, key, label } = cell;
            return { x, y, key, label, color: palette.legal, text: "◐" };
          })
        }
      ]
    };
  }
});
