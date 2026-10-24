export {
  JsonValidationError,
  assertJsonValue,
  canonicalSerialize,
  cloneJson,
  freezeJson,
  isJsonValue
} from "./json";
export type { JsonArray, JsonObject, JsonPrimitive, JsonValue } from "./json";

export {
  canPlaceGridCells,
  findFirstPlaceableGridTransform,
  transformGridCells
} from "./grid";
export type { GridBounds, GridCell, GridTransform } from "./grid";

export { canonicalHash, sha256 } from "./hash";

export {
  createRngCursor,
  createRngState,
  drawInt,
  drawUint32,
  drawUnit,
  shuffle,
  validateRngState
} from "./rng";
export type { RngCursor, RngDraw, RngShuffle, RngState } from "./rng";

export {
  MAX_SCHEDULER_ID_LENGTH,
  compareSchedulerItems,
  createSchedulerCursor,
  createSchedulerState,
  extractSchedulerDue,
  validateSchedulerState
} from "./scheduler";
export type {
  SchedulerCursor,
  SchedulerExtraction,
  SchedulerItem,
  SchedulerSchedule,
  SchedulerState
} from "./scheduler";

export {
  CORE_SEMANTICS_VERSION,
  command,
  createSession,
  logicalTick,
  replay,
  restoreSession,
  validateSnapshot
} from "./simulation";
export type {
  AcceptedDecision,
  AcceptedReplayRecord,
  AcceptedTransition,
  CommandEnvelope,
  DeterministicRules,
  DomainEvent,
  LogicalTickEnvelope,
  ReferenceSession,
  RejectedDecision,
  RejectedReplayRecord,
  RejectedTransition,
  ReplayRecord,
  ReplayTranscript,
  Revision,
  RuleContext,
  RuleDecision,
  SimulationInput,
  Snapshot,
  SnapshotBody,
  TransitionResult
} from "./simulation";

export {
  createGraphTopology,
  createHexTopology,
  createSquareTopology,
  hexLocationId,
  MAX_EDGE_COST,
  MAX_GRAPH_EDGES,
  MAX_LOCATION_ID_LENGTH,
  MAX_TOPOLOGY_LOCATIONS,
  squareLocationId,
  squareNeighbors,
  topologyCapabilities,
  topologyDistance,
  topologyHasLocation,
  topologyLocations,
  topologyNeighbors,
  topologyRange,
  topologyRay,
  topologyShortestPath,
  validateGraphTopology,
  validateHexTopology,
  validateSquareTopology,
  validateTopology
} from "./topology";
export type {
  GraphEdge,
  GraphNode,
  GraphTopology,
  HexCell,
  HexCoordinate,
  HexTopology,
  SquareCoordinate,
  SquareNeighborhood,
  SquareOffset,
  SquareTopology,
  Topology,
  TopologyCapabilities,
  TopologyLocationId,
  TopologyNeighbor,
  TopologyPath,
  TopologyRangeLocation
} from "./topology";
