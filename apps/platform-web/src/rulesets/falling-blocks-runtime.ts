import {
  getActivePieceCells as legacyActiveCells,
  type FallingBlocksApproval as LegacyApproval,
  type FallingBlocksCommand as LegacyCommand,
  type FallingBlocksEvent as LegacyEvent,
  type FallingBlocksRules as LegacyRules,
  type FallingBlocksState as LegacyState
} from "./falling-blocks";
import {
  getActivePieceCells as enhancedActiveCells,
  type FallingBlocksApproval as EnhancedApproval,
  type FallingBlocksCommand as EnhancedCommand,
  type FallingBlocksEvent as EnhancedEvent,
  type FallingBlocksRules as EnhancedRules,
  type FallingBlocksState as EnhancedState
} from "./falling-blocks-v2";

export type FallingBlocksRuntimeState = LegacyState | EnhancedState;
export type FallingBlocksRuntimeCommand = LegacyCommand | EnhancedCommand;
export type FallingBlocksRuntimeEvent = LegacyEvent | EnhancedEvent;
export type FallingBlocksRuntimeApproval = LegacyApproval | EnhancedApproval;
export type FallingBlocksRuntimeRules = LegacyRules | EnhancedRules;

export function getFallingBlocksActiveCells(state: FallingBlocksRuntimeState) {
  return state.schemaVersion === 2
    ? enhancedActiveCells(state)
    : legacyActiveCells(state);
}
