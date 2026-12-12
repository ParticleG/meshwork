import type { TouchOrientation } from "../../input/types";

/** CSS pixels reserved for the immersive toolbar and its two-line scene status. */
export const PLAY_HEADER_HEIGHT = 84;

export interface PlayViewport {
  width: number;
  height: number;
  /** Total horizontal and vertical safe-area insets in CSS pixels. */
  insetX: number;
  insetY: number;
}

/** The adapter sees the remaining stage, which can be landscape even in a short portrait window. */
export function liveStageOrientation(viewport: PlayViewport): TouchOrientation {
  return viewport.width - viewport.insetX >
    viewport.height - viewport.insetY - PLAY_HEADER_HEIGHT
    ? "landscape"
    : "portrait";
}

/** Rotate the safe viewport first; the play header always comes off the top. */
export function playStageAspect(
  viewport: PlayViewport,
  orientation: TouchOrientation
): number {
  const turn = liveStageOrientation(viewport) !== orientation;
  const width = viewport.width - viewport.insetX;
  const height = viewport.height - viewport.insetY;
  return (
    Math.max(1, turn ? height : width) /
    Math.max(1, (turn ? width : height) - PLAY_HEADER_HEIGHT)
  );
}
