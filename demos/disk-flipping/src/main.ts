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
  type BoardCell
} from "@meshwork/template-board-controls";

type Scenario = "opening" | "forced-pass";
type DiskGame = {
  readonly scenario: Scenario;
  readonly position: DiskFlippingState;
  readonly flipped: readonly DiskFlippingCoordinate[];
  readonly passed: DiskFlippingPlayer | null;
};

const SIZE = DISK_FLIPPING_BOARD_SIZE;
const PLAYER_NAMES = { dark: "Dark", light: "Light" };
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

function startScenario(scenario: Scenario): DiskGame {
  return {
    scenario,
    position:
      scenario === "opening" ? createInitialDiskFlippingState() : practice,
    flipped: [],
    passed: null
  };
}

export const { initial, update, view } = createBoardApplication<
  DiskGame,
  typeof assets.palettes.plain
>({
  palettes: assets.palettes,
  initial: () => startScenario("opening"),
  restart: game => startScenario(game.scenario),
  update(game, input) {
    if (input.type === "action") {
      if (input.id === "scenario-opening") return startScenario("opening");
      if (input.id === "scenario-forced-pass")
        return startScenario("forced-pass");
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
    const { position, scenario } = game;
    const legal = new Set(
      listLegalMoves(position).map(({ x, y }) => y * SIZE + x)
    );
    const cells: BoardCell[] = [];
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const disk = position.board[y]![x]!;
        const available = legal.has(y * SIZE + x);
        cells.push({
          x,
          y,
          key: `square:${x},${y}`,
          text:
            disk === "dark"
              ? "●"
              : disk === "light"
                ? "○"
                : available
                  ? "·"
                  : "",
          color: disk
            ? palette[disk]
            : available
              ? palette.legal
              : palette.board,
          label: `${x + 1}, ${y + 1}: ${disk ? `${PLAYER_NAMES[disk]} disk` : available ? "Legal move" : "Empty"}`
        });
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
        scenario === "opening"
          ? {
              id: "scenario-forced-pass",
              label: assets.passPractice.title,
              key: "p"
            }
          : { id: "scenario-opening", label: "Opening board", key: "p" }
      ]
    };
    if (game.flipped.length === 0) return scene;

    const flipped = new Set(game.flipped.map(({ x, y }) => y * SIZE + x));
    return {
      ...scene,
      frames: [
        {
          duration: 110,
          cells: cells.map((cell, index) =>
            flipped.has(index)
              ? { ...cell, color: palette.legal, text: "◐" }
              : cell
          )
        }
      ]
    };
  }
});
