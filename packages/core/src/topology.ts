import { canonicalSerialize, freezeJson, type JsonObject } from "./json";

export const MAX_TOPOLOGY_LOCATIONS = 4096;
export const MAX_GRAPH_EDGES = 16384;
export const MAX_LOCATION_ID_LENGTH = 128;
export const MAX_EDGE_COST = 2_147_483_647;

export type TopologyLocationId = string;

export interface SquareCoordinate extends JsonObject {
  readonly x: number;
  readonly y: number;
}

export interface SquareOffset extends JsonObject {
  readonly dx: number;
  readonly dy: number;
}

export type SquareNeighborhood = "cardinal" | "eight-way";

export interface SquareTopology extends JsonObject {
  readonly kind: "square";
  readonly width: number;
  readonly height: number;
  readonly neighborhood: SquareNeighborhood;
  readonly offsets: readonly SquareOffset[];
}

export interface HexCoordinate extends JsonObject {
  readonly q: number;
  readonly r: number;
}

export interface HexCell extends JsonObject {
  readonly id: TopologyLocationId;
  readonly q: number;
  readonly r: number;
  readonly neighbors: readonly TopologyLocationId[];
}

export interface HexTopology extends JsonObject {
  readonly kind: "hex";
  readonly cells: readonly HexCell[];
}

export interface GraphEdge extends JsonObject {
  readonly to: TopologyLocationId;
  readonly cost: number;
}

export interface GraphNode extends JsonObject {
  readonly id: TopologyLocationId;
  readonly edges: readonly GraphEdge[];
}

export interface GraphTopology extends JsonObject {
  readonly kind: "graph";
  readonly directed: boolean;
  readonly nodes: readonly GraphNode[];
}

export type Topology = SquareTopology | HexTopology | GraphTopology;

export interface TopologyNeighbor extends JsonObject {
  readonly locationId: TopologyLocationId;
  readonly cost: number;
}

export interface TopologyPath extends JsonObject {
  readonly locations: readonly TopologyLocationId[];
  readonly cost: number;
}

export interface TopologyRangeLocation extends JsonObject {
  readonly locationId: TopologyLocationId;
  readonly cost: number;
  readonly path: readonly TopologyLocationId[];
}

export interface TopologyCapabilities extends JsonObject {
  readonly path: true;
  readonly range: true;
  readonly rayDirections: number;
}

const CARDINAL_OFFSETS: readonly SquareOffset[] = freezeJson([
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 }
]);

const EIGHT_WAY_OFFSETS: readonly SquareOffset[] = freezeJson([
  ...CARDINAL_OFFSETS,
  { dx: 1, dy: -1 },
  { dx: 1, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: -1 }
]);

const HEX_OFFSETS: readonly HexCoordinate[] = freezeJson([
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 }
]);

const SQUARE_RAY_OFFSETS: readonly SquareOffset[] = freezeJson([
  ...CARDINAL_OFFSETS,
  { dx: 1, dy: -1 },
  { dx: 1, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: -1 }
]);

function assertExactKeys(
  value: Record<string, unknown>,
  expected: readonly string[],
  name: string
): void {
  const keys = Object.keys(value);
  if (
    keys.length !== expected.length ||
    expected.some(key => !Object.prototype.hasOwnProperty.call(value, key))
  ) {
    throw new TypeError(`${name} contains unknown or missing fields`);
  }
}

function assertCanonicalInteger(
  value: unknown,
  name: string
): asserts value is number {
  if (!Number.isSafeInteger(value) || Object.is(value, -0))
    throw new TypeError(`${name} must be a canonical safe integer`);
}

function assertPlainObject(
  value: unknown,
  name: string
): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${name} must be a plain JSON object`);
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError(`${name} must be a plain JSON object`);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "symbol")
      throw new TypeError(`${name} contains symbol keys`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      descriptor === undefined ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) {
      throw new TypeError(
        `${name}.${key} must be an enumerable data property; accessors are forbidden`
      );
    }
  }
}

function assertDenseArray(
  value: unknown,
  name: string,
  maximumLength: number
): asserts value is readonly unknown[] {
  if (!Array.isArray(value)) throw new TypeError(`${name} must be an array`);
  const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
  const length =
    lengthDescriptor !== undefined && "value" in lengthDescriptor
      ? lengthDescriptor.value
      : undefined;
  if (!Number.isSafeInteger(length) || (length as number) < 0)
    throw new TypeError(`${name} has an invalid array length`);
  if ((length as number) > maximumLength)
    throw new RangeError(`${name} exceeds ${maximumLength} entries`);

  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key === "symbol"))
    throw new TypeError(`${name} contains symbol keys`);
  if (keys.length !== (length as number) + 1)
    throw new TypeError(
      `${name} must be a dense array without sparse or extra fields`
    );
  for (const key of keys as string[]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (key === "length") {
      if (
        descriptor === undefined ||
        !("value" in descriptor) ||
        descriptor.enumerable ||
        descriptor.value !== length
      ) {
        throw new TypeError(`${name} has an invalid array length property`);
      }
      continue;
    }
    const index = Number(key);
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= (length as number) ||
      String(index) !== key ||
      descriptor === undefined ||
      !descriptor.enumerable ||
      !("value" in descriptor)
    ) {
      throw new TypeError(`${name} must be a dense array of data properties`);
    }
  }
}

function rawCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function validateSquareCoordinate(
  value: unknown,
  name: string
): asserts value is SquareCoordinate {
  assertPlainObject(value, name);
  assertExactKeys(value, ["x", "y"], name);
  assertCanonicalInteger(value.x, `${name}.x`);
  assertCanonicalInteger(value.y, `${name}.y`);
}

function validateSquareOffset(
  value: unknown,
  name: string
): asserts value is SquareOffset {
  assertPlainObject(value, name);
  assertExactKeys(value, ["dx", "dy"], name);
  assertCanonicalInteger(value.dx, `${name}.dx`);
  assertCanonicalInteger(value.dy, `${name}.dy`);
}

function validateHexCoordinate(
  value: unknown,
  name: string
): asserts value is HexCoordinate {
  assertPlainObject(value, name);
  assertExactKeys(value, ["q", "r"], name);
  assertCanonicalInteger(value.q, `${name}.q`);
  assertCanonicalInteger(value.r, `${name}.r`);
}

function validateGraphId(
  value: unknown,
  name: string
): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_LOCATION_ID_LENGTH
  ) {
    throw new TypeError(
      `${name} must be a nonempty string of at most ${MAX_LOCATION_ID_LENGTH} UTF-16 code units`
    );
  }
}

export function squareLocationId(
  coordinate: SquareCoordinate
): TopologyLocationId {
  validateSquareCoordinate(coordinate, "coordinate");
  return `square:${coordinate.x},${coordinate.y}`;
}

export function hexLocationId(coordinate: HexCoordinate): TopologyLocationId {
  validateHexCoordinate(coordinate, "coordinate");
  return `hex:${coordinate.q},${coordinate.r}`;
}

function parseCanonicalPair(
  id: unknown,
  prefix: "square" | "hex"
): readonly [number, number] {
  if (typeof id !== "string")
    throw new TypeError("Location ID must be a string");
  const match = new RegExp(`^${prefix}:(0|-?[1-9]\\d*),(0|-?[1-9]\\d*)$`).exec(
    id
  );
  if (match === null)
    throw new TypeError(
      `Location ID must use canonical ${prefix} integer spelling`
    );
  const first = Number(match[1]);
  const second = Number(match[2]);
  assertCanonicalInteger(first, "Location ID coordinate");
  assertCanonicalInteger(second, "Location ID coordinate");
  return [first, second];
}

function parseSquareLocationId(id: unknown): SquareCoordinate {
  const [x, y] = parseCanonicalPair(id, "square");
  return { x, y };
}

function parseHexLocationId(id: unknown): HexCoordinate {
  const [q, r] = parseCanonicalPair(id, "hex");
  return { q, r };
}

export function createSquareTopology(
  width: number,
  height: number,
  neighborhood: SquareNeighborhood = "cardinal"
): SquareTopology {
  assertCanonicalInteger(width, "Square width");
  assertCanonicalInteger(height, "Square height");
  if (width <= 0 || height <= 0)
    throw new RangeError("Square bounds must be positive safe integers");
  if (
    width > MAX_TOPOLOGY_LOCATIONS ||
    height > Math.floor(MAX_TOPOLOGY_LOCATIONS / width)
  ) {
    throw new RangeError(
      `Square topology exceeds ${MAX_TOPOLOGY_LOCATIONS} locations`
    );
  }
  if (neighborhood !== "cardinal" && neighborhood !== "eight-way")
    throw new TypeError("Square neighborhood must be cardinal or eight-way");
  return freezeJson({
    kind: "square",
    width,
    height,
    neighborhood,
    offsets: neighborhood === "cardinal" ? CARDINAL_OFFSETS : EIGHT_WAY_OFFSETS
  });
}

export function validateSquareTopology(
  value: unknown
): asserts value is SquareTopology {
  assertPlainObject(value, "Square topology");
  assertExactKeys(
    value,
    ["kind", "width", "height", "neighborhood", "offsets"],
    "Square topology"
  );
  if (value.kind !== "square")
    throw new TypeError("Square topology kind must be square");
  const expected = createSquareTopology(
    value.width as number,
    value.height as number,
    value.neighborhood as SquareNeighborhood
  );
  assertDenseArray(value.offsets, "Square topology.offsets", 8);
  if (value.offsets.length !== expected.offsets.length)
    throw new TypeError(
      "Square topology offsets do not match its neighborhood"
    );
  for (let index = 0; index < expected.offsets.length; index += 1) {
    const actual = value.offsets[index];
    validateSquareOffset(actual, `Square topology.offsets[${index}]`);
    const canonical = expected.offsets[index]!;
    if (actual.dx !== canonical.dx || actual.dy !== canonical.dy)
      throw new TypeError(
        "Square topology offsets must use canonical ordering"
      );
  }
}

export function squareNeighbors(
  topology: SquareTopology,
  coordinate: SquareCoordinate
): readonly SquareCoordinate[] {
  validateSquareTopology(topology);
  validateSquareCoordinate(coordinate, "coordinate");
  if (
    coordinate.x < 0 ||
    coordinate.x >= topology.width ||
    coordinate.y < 0 ||
    coordinate.y >= topology.height
  ) {
    throw new RangeError("Square coordinate is outside the bounded topology");
  }
  const neighbors: SquareCoordinate[] = [];
  for (const offset of topology.offsets) {
    const x = coordinate.x + offset.dx;
    const y = coordinate.y + offset.dy;
    if (x >= 0 && x < topology.width && y >= 0 && y < topology.height)
      neighbors.push({ x, y });
  }
  return freezeJson(neighbors);
}

export function createHexTopology(
  coordinates: readonly HexCoordinate[]
): HexTopology {
  assertDenseArray(coordinates, "coordinates", MAX_TOPOLOGY_LOCATIONS);
  if (coordinates.length === 0)
    throw new RangeError(
      `Hex topology must contain 1 to ${MAX_TOPOLOGY_LOCATIONS} locations`
    );
  const unique = new Map<string, HexCoordinate>();
  for (let index = 0; index < coordinates.length; index += 1) {
    const coordinate = coordinates[index];
    validateHexCoordinate(coordinate, `coordinates[${index}]`);
    const id = hexLocationId(coordinate);
    if (unique.has(id))
      throw new TypeError(
        "Hex topology must not contain duplicate coordinates"
      );
    unique.set(id, { q: coordinate.q, r: coordinate.r });
  }
  const ordered = [...unique.values()].sort(
    (left, right) => left.q - right.q || left.r - right.r
  );
  const cells = ordered.map(coordinate => {
    const neighbors: string[] = [];
    for (const offset of HEX_OFFSETS) {
      const q = coordinate.q + offset.q;
      const r = coordinate.r + offset.r;
      if (Number.isSafeInteger(q) && Number.isSafeInteger(r)) {
        const id = hexLocationId({ q, r });
        if (unique.has(id)) neighbors.push(id);
      }
    }
    return {
      id: hexLocationId(coordinate),
      q: coordinate.q,
      r: coordinate.r,
      neighbors
    };
  });
  return freezeJson({ kind: "hex", cells });
}

export function validateHexTopology(
  value: unknown
): asserts value is HexTopology {
  assertPlainObject(value, "Hex topology");
  assertExactKeys(value, ["kind", "cells"], "Hex topology");
  if (value.kind !== "hex")
    throw new TypeError("Hex topology kind must be hex");
  assertDenseArray(value.cells, "Hex topology.cells", MAX_TOPOLOGY_LOCATIONS);
  const coordinates: HexCoordinate[] = [];
  for (let index = 0; index < value.cells.length; index += 1) {
    const cell = value.cells[index];
    assertPlainObject(cell, `Hex topology.cells[${index}]`);
    assertExactKeys(
      cell,
      ["id", "q", "r", "neighbors"],
      `Hex topology.cells[${index}]`
    );
    if (typeof cell.id !== "string")
      throw new TypeError(`Hex topology.cells[${index}].id must be a string`);
    assertCanonicalInteger(cell.q, `Hex topology.cells[${index}].q`);
    assertCanonicalInteger(cell.r, `Hex topology.cells[${index}].r`);
    assertDenseArray(
      cell.neighbors,
      `Hex topology.cells[${index}].neighbors`,
      HEX_OFFSETS.length
    );
    for (const neighbor of cell.neighbors) {
      if (typeof neighbor !== "string")
        throw new TypeError("Hex neighbor IDs must be strings");
    }
    coordinates.push({ q: cell.q, r: cell.r });
  }
  const expected = createHexTopology(coordinates);
  if (canonicalSerialize(value) !== canonicalSerialize(expected))
    throw new TypeError(
      "Hex topology must use its exact canonical representation"
    );
}

function validateGraphEdge(
  value: unknown,
  name: string
): asserts value is GraphEdge {
  assertPlainObject(value, name);
  assertExactKeys(value, ["to", "cost"], name);
  validateGraphId(value.to, `${name}.to`);
  assertCanonicalInteger(value.cost, `${name}.cost`);
  if (value.cost <= 0 || value.cost > MAX_EDGE_COST)
    throw new RangeError(`${name}.cost must be between 1 and ${MAX_EDGE_COST}`);
}
function validateGraphNodeShape(
  value: unknown,
  name: string
): asserts value is GraphNode {
  assertPlainObject(value, name);
  assertExactKeys(value, ["id", "edges"], name);
  validateGraphId(value.id, `${name}.id`);
  assertDenseArray(value.edges, `${name}.edges`, MAX_GRAPH_EDGES);
}

export function createGraphTopology(
  nodes: readonly GraphNode[],
  directed = true
): GraphTopology {
  assertDenseArray(nodes, "nodes", MAX_TOPOLOGY_LOCATIONS);
  if (typeof directed !== "boolean")
    throw new TypeError("directed must be a boolean");
  if (nodes.length === 0)
    throw new RangeError(
      `Graph topology must contain 1 to ${MAX_TOPOLOGY_LOCATIONS} locations`
    );
  const ids = new Set<string>();
  let edgeCount = 0;
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!;
    validateGraphNodeShape(node, `nodes[${index}]`);
    if (ids.has(node.id))
      throw new TypeError("Graph topology must not contain duplicate node IDs");
    ids.add(node.id);
    edgeCount += node.edges.length;
    if (edgeCount > MAX_GRAPH_EDGES)
      throw new RangeError(`Graph topology exceeds ${MAX_GRAPH_EDGES} edges`);
  }
  for (let nodeIndex = 0; nodeIndex < nodes.length; nodeIndex += 1) {
    const node = nodes[nodeIndex]!;
    for (let edgeIndex = 0; edgeIndex < node.edges.length; edgeIndex += 1)
      validateGraphEdge(
        node.edges[edgeIndex],
        `nodes[${nodeIndex}].edges[${edgeIndex}]`
      );
  }
  const graphNodes: readonly GraphNode[] = nodes;
  const canonical: GraphNode[] = graphNodes
    .map(node => {
      const destinations = new Set<string>();
      const edges = node.edges
        .map(edge => {
          if (!ids.has(edge.to))
            throw new TypeError(
              `Graph edge destination ${edge.to} does not exist`
            );
          if (destinations.has(edge.to))
            throw new TypeError(
              "Graph nodes must not contain duplicate edge destinations"
            );
          destinations.add(edge.to);
          return { to: edge.to, cost: edge.cost };
        })
        .sort((left, right) => rawCompare(left.to, right.to));
      return { id: node.id, edges };
    })
    .sort((left, right) => rawCompare(left.id, right.id));
  if (!directed) {
    const lookup = new Map(canonical.map(node => [node.id, node]));
    for (const node of canonical) {
      for (const edge of node.edges) {
        const reverse = lookup
          .get(edge.to)!
          .edges.find(candidate => candidate.to === node.id);
        if (reverse === undefined || reverse.cost !== edge.cost)
          throw new TypeError(
            "Undirected graph edges must have reciprocal equal-cost edges"
          );
      }
    }
  }
  return freezeJson({ kind: "graph", directed, nodes: canonical });
}

export function validateGraphTopology(
  value: unknown
): asserts value is GraphTopology {
  assertPlainObject(value, "Graph topology");
  assertExactKeys(value, ["kind", "directed", "nodes"], "Graph topology");
  if (value.kind !== "graph")
    throw new TypeError("Graph topology kind must be graph");
  if (!Array.isArray(value.nodes))
    throw new TypeError("Graph topology.nodes must be an array");
  const expected = createGraphTopology(
    value.nodes as unknown as readonly GraphNode[],
    value.directed as boolean
  );
  if (canonicalSerialize(value) !== canonicalSerialize(expected))
    throw new TypeError(
      "Graph topology must use its exact canonical representation"
    );
}

export function validateTopology(value: unknown): asserts value is Topology {
  assertPlainObject(value, "Topology");
  if (value.kind === "square") validateSquareTopology(value);
  else if (value.kind === "hex") validateHexTopology(value);
  else if (value.kind === "graph") validateGraphTopology(value);
  else throw new TypeError("Topology kind must be square, hex, or graph");
}

export function topologyLocations(
  topology: Topology
): readonly TopologyLocationId[] {
  validateTopology(topology);
  if (topology.kind === "square") {
    const ids: string[] = [];
    for (let y = 0; y < topology.height; y += 1) {
      for (let x = 0; x < topology.width; x += 1)
        ids.push(squareLocationId({ x, y }));
    }
    return freezeJson(ids);
  }
  if (topology.kind === "hex")
    return freezeJson(topology.cells.map(cell => cell.id));
  return freezeJson(topology.nodes.map(node => node.id));
}

function hasLocationUnchecked(topology: Topology, id: string): boolean {
  if (topology.kind === "square") {
    try {
      const coordinate = parseSquareLocationId(id);
      return (
        coordinate.x >= 0 &&
        coordinate.x < topology.width &&
        coordinate.y >= 0 &&
        coordinate.y < topology.height
      );
    } catch {
      return false;
    }
  }
  if (topology.kind === "hex")
    return topology.cells.some(cell => cell.id === id);
  return topology.nodes.some(node => node.id === id);
}

function requireMember(
  topology: Topology,
  id: unknown,
  name: string
): asserts id is string {
  if (typeof id !== "string") throw new TypeError(`${name} must be a string`);
  if (!hasLocationUnchecked(topology, id)) {
    if (topology.kind === "square") parseSquareLocationId(id);
    else if (topology.kind === "hex") parseHexLocationId(id);
    else validateGraphId(id, name);
    throw new RangeError(`${name} is not a member of the topology`);
  }
}

export function topologyHasLocation(
  topology: Topology,
  id: TopologyLocationId
): boolean {
  validateTopology(topology);
  return typeof id === "string" && hasLocationUnchecked(topology, id);
}

function neighborsUnchecked(
  topology: Topology,
  id: string
): readonly TopologyNeighbor[] {
  if (topology.kind === "square") {
    const coordinate = parseSquareLocationId(id);
    const result: TopologyNeighbor[] = [];
    for (const offset of topology.offsets) {
      const x = coordinate.x + offset.dx;
      const y = coordinate.y + offset.dy;
      if (x >= 0 && x < topology.width && y >= 0 && y < topology.height) {
        result.push({
          locationId: squareLocationId({ x, y }),
          cost: 1
        });
      }
    }
    return result;
  }
  if (topology.kind === "hex") {
    return topology.cells
      .find(cell => cell.id === id)!
      .neighbors.map(locationId => ({ locationId, cost: 1 }));
  }
  return topology.nodes
    .find(node => node.id === id)!
    .edges.map(edge => ({ locationId: edge.to, cost: edge.cost }));
}

export function topologyNeighbors(
  topology: Topology,
  id: TopologyLocationId
): readonly TopologyNeighbor[] {
  validateTopology(topology);
  requireMember(topology, id, "location ID");
  return freezeJson(
    neighborsUnchecked(topology, id).map(neighbor => ({ ...neighbor }))
  );
}

interface SearchRecord {
  readonly id: string;
  readonly rank: number;
  readonly cost: number;
  readonly previous: SearchRecord | null;
  readonly length: number;
}

interface SearchHeap {
  readonly records: SearchRecord[];
  readonly positions: Map<string, number>;
}

function materializeLocations(record: SearchRecord): string[] {
  const result = Array.from({ length: record.length }, () => "");
  let current: SearchRecord | null = record;
  for (let index = result.length - 1; index >= 0; index -= 1) {
    result[index] = current!.id;
    current = current!.previous;
  }
  return result;
}

function compareSearchPaths(left: SearchRecord, right: SearchRecord): number {
  if (left === right) return 0;
  const leftLength = left.length;
  const rightLength = right.length;
  let leftCursor = left;
  let rightCursor = right;
  while (leftCursor.length > rightCursor.length)
    leftCursor = leftCursor.previous!;
  while (rightCursor.length > leftCursor.length)
    rightCursor = rightCursor.previous!;
  if (leftCursor === rightCursor) return leftLength - rightLength;
  while (leftCursor.previous !== rightCursor.previous) {
    leftCursor = leftCursor.previous!;
    rightCursor = rightCursor.previous!;
  }
  return leftCursor.rank - rightCursor.rank;
}

function compareSearchRecords(left: SearchRecord, right: SearchRecord): number {
  return left.cost - right.cost || compareSearchPaths(left, right);
}

function swapSearchRecords(
  heap: SearchHeap,
  left: number,
  right: number
): void {
  const leftRecord = heap.records[left]!;
  const rightRecord = heap.records[right]!;
  heap.records[left] = rightRecord;
  heap.records[right] = leftRecord;
  heap.positions.set(rightRecord.id, left);
  heap.positions.set(leftRecord.id, right);
}

function bubbleSearchRecordUp(heap: SearchHeap, start: number): void {
  let index = start;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (
      compareSearchRecords(heap.records[parent]!, heap.records[index]!) <= 0
    ) {
      break;
    }
    swapSearchRecords(heap, parent, index);
    index = parent;
  }
}

function bubbleSearchRecordDown(heap: SearchHeap, start: number): void {
  let index = start;
  while (true) {
    const left = index * 2 + 1;
    if (left >= heap.records.length) return;
    const right = left + 1;
    const child =
      right < heap.records.length &&
      compareSearchRecords(heap.records[right]!, heap.records[left]!) < 0
        ? right
        : left;
    if (compareSearchRecords(heap.records[index]!, heap.records[child]!) <= 0) {
      return;
    }
    swapSearchRecords(heap, index, child);
    index = child;
  }
}

function upsertSearchRecord(heap: SearchHeap, record: SearchRecord): void {
  const position = heap.positions.get(record.id);
  if (position === undefined) {
    const index = heap.records.length;
    heap.records.push(record);
    heap.positions.set(record.id, index);
    bubbleSearchRecordUp(heap, index);
    return;
  }

  heap.records[position] = record;
  bubbleSearchRecordUp(heap, position);
}

function popSearchRecord(heap: SearchHeap): SearchRecord {
  const first = heap.records[0]!;
  const last = heap.records.pop()!;
  heap.positions.delete(first.id);
  if (heap.records.length === 0) return first;

  heap.records[0] = last;
  heap.positions.set(last.id, 0);
  bubbleSearchRecordDown(heap, 0);
  return first;
}

function search(topology: Topology, origin: string): Map<string, SearchRecord> {
  const locations = topologyLocations(topology);
  const ranks = new Map(locations.map((id, index) => [id, index]));
  const initial: SearchRecord = {
    id: origin,
    rank: ranks.get(origin)!,
    cost: 0,
    previous: null,
    length: 1
  };
  const best = new Map<string, SearchRecord>([[origin, initial]]);
  const pending: SearchHeap = {
    records: [initial],
    positions: new Map([[origin, 0]])
  };
  while (pending.records.length > 0) {
    const current = popSearchRecord(pending);
    for (const neighbor of neighborsUnchecked(topology, current.id)) {
      const candidate: SearchRecord = {
        id: neighbor.locationId,
        rank: ranks.get(neighbor.locationId)!,
        cost: current.cost + neighbor.cost,
        previous: current,
        length: current.length + 1
      };
      const prior = best.get(candidate.id);
      if (
        prior !== undefined &&
        (prior.cost < candidate.cost ||
          (prior.cost === candidate.cost &&
            compareSearchPaths(prior, candidate) <= 0))
      ) {
        continue;
      }
      best.set(candidate.id, candidate);
      upsertSearchRecord(pending, candidate);
    }
  }
  return best;
}

export function topologyShortestPath(
  topology: Topology,
  from: TopologyLocationId,
  to: TopologyLocationId
): TopologyPath | null {
  validateTopology(topology);
  requireMember(topology, from, "from");
  requireMember(topology, to, "to");
  const result = search(topology, from).get(to);
  return result === undefined
    ? null
    : freezeJson({
        locations: materializeLocations(result),
        cost: result.cost
      });
}

export function topologyDistance(
  topology: Topology,
  from: TopologyLocationId,
  to: TopologyLocationId
): number | null {
  validateTopology(topology);
  requireMember(topology, from, "from");
  requireMember(topology, to, "to");
  return search(topology, from).get(to)?.cost ?? null;
}

export function topologyRange(
  topology: Topology,
  origin: TopologyLocationId,
  maxCost: number
): readonly TopologyRangeLocation[] {
  validateTopology(topology);
  requireMember(topology, origin, "origin");
  assertCanonicalInteger(maxCost, "maxCost");
  if (maxCost < 0) throw new RangeError("maxCost must be nonnegative");
  const found = search(topology, origin);
  return freezeJson(
    topologyLocations(topology).flatMap(locationId => {
      const record = found.get(locationId);
      return record !== undefined && record.cost <= maxCost
        ? [
            {
              locationId,
              cost: record.cost,
              path: materializeLocations(record)
            }
          ]
        : [];
    })
  );
}

export function topologyCapabilities(topology: Topology): TopologyCapabilities {
  validateTopology(topology);
  return freezeJson({
    path: true,
    range: true,
    rayDirections:
      topology.kind === "square"
        ? topology.offsets.length
        : topology.kind === "hex"
          ? HEX_OFFSETS.length
          : 0
  });
}

export function topologyRay(
  topology: Topology,
  origin: TopologyLocationId,
  directionIndex: number
): readonly TopologyLocationId[] {
  validateTopology(topology);
  requireMember(topology, origin, "origin");
  assertCanonicalInteger(directionIndex, "directionIndex");
  if (topology.kind === "graph")
    throw new TypeError("Graph topology has no geometric ray directions");
  const offsets = topology.kind === "square" ? SQUARE_RAY_OFFSETS : HEX_OFFSETS;
  if (
    directionIndex < 0 ||
    directionIndex >= topologyCapabilities(topology).rayDirections
  )
    throw new RangeError("directionIndex is not supported by this topology");
  const result: string[] = [];
  const offset = offsets[directionIndex]!;
  if (topology.kind === "square") {
    const start = parseSquareLocationId(origin);
    let x = start.x + (offset as SquareOffset).dx;
    let y = start.y + (offset as SquareOffset).dy;
    while (x >= 0 && x < topology.width && y >= 0 && y < topology.height) {
      result.push(squareLocationId({ x, y }));
      x += (offset as SquareOffset).dx;
      y += (offset as SquareOffset).dy;
    }
  } else {
    const start = parseHexLocationId(origin);
    let q = start.q + (offset as HexCoordinate).q;
    let r = start.r + (offset as HexCoordinate).r;
    while (Number.isSafeInteger(q) && Number.isSafeInteger(r)) {
      const id = hexLocationId({ q, r });
      if (!hasLocationUnchecked(topology, id)) break;
      result.push(id);
      q += (offset as HexCoordinate).q;
      r += (offset as HexCoordinate).r;
    }
  }
  return freezeJson(result);
}
