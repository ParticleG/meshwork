import { describe, expect, test } from "bun:test";
import {
  MAX_EDGE_COST,
  MAX_GRAPH_EDGES,
  MAX_LOCATION_ID_LENGTH,
  MAX_TOPOLOGY_LOCATIONS,
  createGraphTopology,
  createHexTopology,
  createSquareTopology,
  hexLocationId,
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
  validateTopology,
  type GraphTopology,
  type HexCoordinate,
  type Topology
} from "../src/index";

function expectDeepFrozen(value: unknown): void {
  if (value !== null && typeof value === "object") {
    expect(Object.isFrozen(value)).toBe(true);
    for (const child of Object.values(value)) expectDeepFrozen(child);
  }
}

function jsonRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const squareChain = createSquareTopology(3, 1);
const hexChain = createHexTopology([
  { q: 2, r: 0 },
  { q: 0, r: 0 },
  { q: 1, r: 0 }
]);
const graphChain = createGraphTopology([
  { id: "C", edges: [] },
  { id: "A", edges: [{ to: "B", cost: 1 }] },
  { id: "B", edges: [{ to: "C", cost: 1 }] }
]);

const chainFixtures: readonly {
  readonly name: string;
  readonly topology: Topology;
  readonly ids: readonly string[];
}[] = [
  {
    name: "square",
    topology: squareChain,
    ids: ["square:0,0", "square:1,0", "square:2,0"]
  },
  {
    name: "hex",
    topology: hexChain,
    ids: ["hex:0,0", "hex:1,0", "hex:2,0"]
  },
  { name: "graph", topology: graphChain, ids: ["A", "B", "C"] }
];

describe("common logical topology conformance", () => {
  for (const fixture of chainFixtures) {
    test(`${fixture.name} chain has canonical members, paths, and ranges`, () => {
      const [first, middle, last] = fixture.ids as readonly [
        string,
        string,
        string
      ];
      expect(topologyLocations(fixture.topology)).toEqual(fixture.ids);
      expect(topologyHasLocation(fixture.topology, middle)).toBe(true);
      expect(topologyHasLocation(fixture.topology, "not-a-member")).toBe(false);
      expect(topologyNeighbors(fixture.topology, first)).toEqual([
        { locationId: middle, cost: 1 }
      ]);
      expect(topologyDistance(fixture.topology, first, last)).toBe(2);
      expect(topologyShortestPath(fixture.topology, first, last)).toEqual({
        locations: [first, middle, last],
        cost: 2
      });
      expect(topologyShortestPath(fixture.topology, first, first)).toEqual({
        locations: [first],
        cost: 0
      });
      expect(topologyRange(fixture.topology, first, 1)).toEqual([
        { locationId: first, cost: 0, path: [first] },
        { locationId: middle, cost: 1, path: [first, middle] }
      ]);
      expectDeepFrozen(topologyLocations(fixture.topology));
      expectDeepFrozen(topologyNeighbors(fixture.topology, first));
      expectDeepFrozen(topologyShortestPath(fixture.topology, first, last));
      expectDeepFrozen(topologyRange(fixture.topology, first, 2));
    });
  }

  test("all variants survive strict JSON round trips", () => {
    for (const { topology } of chainFixtures) {
      const copy = jsonRoundTrip(topology);
      expect(() => validateTopology(copy)).not.toThrow();
      expect(copy).toEqual(topology);
      expectDeepFrozen(topology);
    }
  });
});

describe("bounded square topology", () => {
  test("retains cardinal north, east, south, west neighbor ordering", () => {
    const topology = createSquareTopology(3, 3, "cardinal");
    expect(squareNeighbors(topology, { x: 1, y: 1 })).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 1 },
      { x: 1, y: 2 },
      { x: 0, y: 1 }
    ]);
    expect(squareNeighbors(topology, { x: 0, y: 0 })).toEqual([
      { x: 1, y: 0 },
      { x: 0, y: 1 }
    ]);
  });

  test("retains eight-way ordering and square member order", () => {
    const topology = createSquareTopology(3, 3, "eight-way");
    expect(squareNeighbors(topology, { x: 1, y: 1 })).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 1 },
      { x: 1, y: 2 },
      { x: 0, y: 1 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
      { x: 0, y: 0 }
    ]);
    expect(topologyLocations(topology)).toEqual([
      "square:0,0",
      "square:1,0",
      "square:2,0",
      "square:0,1",
      "square:1,1",
      "square:2,1",
      "square:0,2",
      "square:1,2",
      "square:2,2"
    ]);
  });

  test("uses canonical IDs, capabilities, and bounded rays", () => {
    const cardinal = createSquareTopology(4, 3);
    const eightWay = createSquareTopology(4, 3, "eight-way");
    expect(squareLocationId({ x: 0, y: -2 })).toBe("square:0,-2");
    expect(topologyCapabilities(cardinal)).toEqual({
      path: true,
      range: true,
      rayDirections: 4
    });
    expect(topologyCapabilities(eightWay).rayDirections).toBe(8);
    expect(topologyRay(cardinal, "square:1,1", 0)).toEqual(["square:1,0"]);
    expect(topologyRay(cardinal, "square:1,1", 1)).toEqual([
      "square:2,1",
      "square:3,1"
    ]);
    expect(topologyRay(eightWay, "square:1,1", 5)).toEqual(["square:2,2"]);
    expectDeepFrozen(topologyCapabilities(cardinal));
    expectDeepFrozen(topologyRay(cardinal, "square:1,1", 1));
  });

  test("rejects malformed bounds, coordinates, and canonical data", () => {
    expect(() => createSquareTopology(0, 2)).toThrow("positive safe integer");
    expect(() => createSquareTopology(MAX_TOPOLOGY_LOCATIONS + 1, 1)).toThrow(
      "exceeds"
    );
    expect(() => createSquareTopology(-0, 2)).toThrow("canonical");
    expect(() =>
      squareNeighbors(createSquareTopology(2, 2), { x: 2, y: 0 })
    ).toThrow("outside");
    expect(() =>
      squareNeighbors(createSquareTopology(2, 2), {
        x: 0,
        y: 0,
        extra: 1
      } as never)
    ).toThrow("unknown or missing");
    expect(() => squareLocationId({ x: -0, y: 0 })).toThrow("canonical");
    expect(topologyHasLocation(createSquareTopology(2, 2), "square:00,0")).toBe(
      false
    );
    expect(() =>
      topologyNeighbors(createSquareTopology(2, 2), "square:00,0")
    ).toThrow("canonical");

    const malformed = {
      ...createSquareTopology(2, 2),
      offsets: [
        { dx: 1, dy: 0 },
        { dx: 0, dy: -1 },
        { dx: 0, dy: 1 },
        { dx: -1, dy: 0 }
      ]
    };
    expect(() => validateSquareTopology(malformed)).toThrow(
      "canonical ordering"
    );
    expect(() =>
      validateSquareTopology({ ...createSquareTopology(2, 2), extra: true })
    ).toThrow("unknown or missing");
  });
});

describe("bounded axial hex topology", () => {
  const radiusTwoCoordinates: HexCoordinate[] = [];
  for (let q = -2; q <= 2; q += 1) {
    for (let r = -2; r <= 2; r += 1) {
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= 2)
        radiusTwoCoordinates.push({ q, r });
    }
  }
  const radiusTwo = createHexTopology([...radiusTwoCoordinates].reverse());

  test("canonicalizes shuffled coordinates by q then r", () => {
    expect(topologyLocations(radiusTwo)).toHaveLength(19);
    expect(topologyLocations(radiusTwo)).toEqual(
      [...radiusTwoCoordinates]
        .sort((left, right) => left.q - right.q || left.r - right.r)
        .map(hexLocationId)
    );
    expect(hexLocationId({ q: -2, r: 1 })).toBe("hex:-2,1");
    expect(() => validateHexTopology(jsonRoundTrip(radiusTwo))).not.toThrow();
    expect(() =>
      validateHexTopology({
        ...radiusTwo,
        cells: [...radiusTwo.cells].reverse()
      })
    ).toThrow("canonical");
  });

  test("uses E, NE, NW, W, SW, SE neighbor and ray ordering", () => {
    expect(topologyNeighbors(radiusTwo, "hex:0,0")).toEqual([
      { locationId: "hex:1,0", cost: 1 },
      { locationId: "hex:1,-1", cost: 1 },
      { locationId: "hex:0,-1", cost: 1 },
      { locationId: "hex:-1,0", cost: 1 },
      { locationId: "hex:-1,1", cost: 1 },
      { locationId: "hex:0,1", cost: 1 }
    ]);
    expect(topologyCapabilities(radiusTwo)).toEqual({
      path: true,
      range: true,
      rayDirections: 6
    });
    expect(topologyRay(radiusTwo, "hex:0,0", 0)).toEqual([
      "hex:1,0",
      "hex:2,0"
    ]);
    expect(topologyRay(radiusTwo, "hex:0,0", 4)).toEqual([
      "hex:-1,1",
      "hex:-2,2"
    ]);
    expect(topologyRange(radiusTwo, "hex:0,0", 2)).toHaveLength(19);
  });
  test("chooses the complete canonical-rank path on equal cost", () => {
    expect(topologyShortestPath(radiusTwo, "hex:-1,0", "hex:1,-1")).toEqual({
      locations: ["hex:-1,0", "hex:0,-1", "hex:1,-1"],
      cost: 2
    });
  });
});

describe("directed weighted graph topology", () => {
  const diamond = createGraphTopology([
    { id: "D", edges: [] },
    { id: "C", edges: [{ to: "D", cost: 1 }] },
    {
      id: "A",
      edges: [
        { to: "C", cost: 1 },
        { to: "B", cost: 1 }
      ]
    },
    { id: "B", edges: [{ to: "D", cost: 1 }] }
  ]);
  const weightedDisconnected = createGraphTopology([
    { id: "D", edges: [] },
    { id: "B", edges: [] },
    { id: "C", edges: [{ to: "B", cost: 1 }] },
    {
      id: "A",
      edges: [
        { to: "B", cost: 5 },
        { to: "C", cost: 1 }
      ]
    }
  ]);

  test("canonicalizes shuffled nodes and edges with raw UTF-16 comparison", () => {
    const raw = createGraphTopology([
      { id: "\ue000", edges: [] },
      { id: "Z", edges: [] },
      { id: "😀", edges: [] }
    ]);
    expect(topologyLocations(raw)).toEqual(["Z", "😀", "\ue000"]);
    expect(topologyLocations(diamond)).toEqual(["A", "B", "C", "D"]);
    expect(topologyNeighbors(diamond, "A")).toEqual([
      { locationId: "B", cost: 1 },
      { locationId: "C", cost: 1 }
    ]);
    expect(() => validateGraphTopology(jsonRoundTrip(diamond))).not.toThrow();
  });

  test("directed diamond is valid and ties use the complete rank sequence", () => {
    expect(diamond.directed).toBe(true);
    expect(topologyShortestPath(diamond, "A", "D")).toEqual({
      locations: ["A", "B", "D"],
      cost: 2
    });
    expect(topologyDistance(diamond, "D", "A")).toBeNull();
    expect(topologyShortestPath(diamond, "D", "A")).toBeNull();
  });

  test("minimizes positive total cost and preserves disconnected behavior", () => {
    expect(topologyShortestPath(weightedDisconnected, "A", "B")).toEqual({
      locations: ["A", "C", "B"],
      cost: 2
    });
    expect(topologyDistance(weightedDisconnected, "A", "D")).toBeNull();
    expect(topologyRange(weightedDisconnected, "A", 1)).toEqual([
      { locationId: "A", cost: 0, path: ["A"] },
      { locationId: "C", cost: 1, path: ["A", "C"] }
    ]);
  });

  test("bounds strictly improving weighted merged paths", () => {
    const prefixIds = Array.from(
      { length: 3000 },
      (_, index) => `P${String(index).padStart(4, "0")}`
    );
    const branchIds = Array.from(
      { length: 12 },
      (_, index) => `B${String(index).padStart(2, "0")}`
    );
    const sinkIds = Array.from(
      { length: 1000 },
      (_, index) => `S${String(index).padStart(4, "0")}`
    );
    const topology = createGraphTopology([
      { id: "origin", edges: [{ to: prefixIds[0]!, cost: 1 }] },
      ...prefixIds.map((id, index) => ({
        id,
        edges:
          index + 1 < prefixIds.length
            ? [{ to: prefixIds[index + 1]!, cost: 1 }]
            : branchIds.map((to, branch) => ({
                to,
                cost: branch + 1
              }))
      })),
      ...branchIds.map((id, branch) => ({
        id,
        edges: sinkIds.map(to => ({
          to,
          cost: (branchIds.length - branch) * 2
        }))
      })),
      ...sinkIds.map(id => ({ id, edges: [] }))
    ]);

    expect(topologyShortestPath(topology, "origin", sinkIds[999]!)).toEqual({
      locations: [
        "origin",
        ...prefixIds,
        branchIds[branchIds.length - 1]!,
        sinkIds[999]!
      ],
      cost: prefixIds.length + branchIds.length + 2
    });
  });

  test("makes graph geometry absence explicit", () => {
    expect(topologyCapabilities(diamond)).toEqual({
      path: true,
      range: true,
      rayDirections: 0
    });
    expect(() => topologyRay(diamond, "A", 0)).toThrow("no geometric");
  });

  test("enforces reciprocal equal-cost edges for undirected graphs", () => {
    const undirected = createGraphTopology(
      [
        { id: "B", edges: [{ to: "A", cost: 2 }] },
        { id: "A", edges: [{ to: "B", cost: 2 }] }
      ],
      false
    );
    expect(undirected.directed).toBe(false);
    expect(topologyDistance(undirected, "B", "A")).toBe(2);
    expect(() =>
      createGraphTopology(
        [
          { id: "A", edges: [{ to: "B", cost: 2 }] },
          { id: "B", edges: [] }
        ],
        false
      )
    ).toThrow("reciprocal");
  });

  test("rejects invalid IDs, destinations, duplicates, and costs", () => {
    expect(() => createGraphTopology([{ id: "", edges: [] }])).toThrow(
      "nonempty"
    );
    expect(() =>
      createGraphTopology([
        { id: "A", edges: [] },
        { id: "A", edges: [] }
      ])
    ).toThrow("duplicate node");
    expect(() =>
      createGraphTopology([{ id: "A", edges: [{ to: "B", cost: 1 }] }])
    ).toThrow("does not exist");
    expect(() =>
      createGraphTopology([
        {
          id: "A",
          edges: [
            { to: "A", cost: 1 },
            { to: "A", cost: 2 }
          ]
        }
      ])
    ).toThrow("duplicate edge");
    expect(() =>
      createGraphTopology([{ id: "A", edges: [{ to: "A", cost: 0 }] }])
    ).toThrow("between 1");
    expect(() =>
      createGraphTopology([
        { id: "A", edges: [{ to: "A", cost: MAX_EDGE_COST + 1 }] }
      ])
    ).toThrow("between 1");
    expect(() =>
      createGraphTopology([
        { id: "x".repeat(MAX_LOCATION_ID_LENGTH + 1), edges: [] }
      ])
    ).toThrow("UTF-16");
  });
});

describe("strict hostile and noncanonical input rejection", () => {
  test("rejects accessors and symbol keys without invoking accessors", () => {
    let invoked = false;
    const accessor = {
      kind: "square",
      get width() {
        invoked = true;
        return 2;
      },
      height: 2,
      neighborhood: "cardinal",
      offsets: []
    };
    expect(() => validateSquareTopology(accessor)).toThrow("accessor");
    expect(invoked).toBe(false);

    const symbolTopology = {
      ...createSquareTopology(1, 1),
      [Symbol("hostile")]: true
    };
    expect(() => validateTopology(symbolTopology)).toThrow("symbol");
  });

  test("rejects sparse arrays, noncanonical numbers, and serialized reordering", () => {
    const sparse: unknown[] = [];
    sparse.length = 1;
    expect(() => createHexTopology(sparse as readonly HexCoordinate[])).toThrow(
      "sparse"
    );
    expect(() => createHexTopology([{ q: -0, r: 0 }])).toThrow("canonical");
    expect(() =>
      createHexTopology([
        { q: 0, r: 0 },
        { q: 0, r: 0 }
      ])
    ).toThrow("duplicate coordinates");
    expect(() =>
      createGraphTopology([{ id: "A", edges: [{ to: "A", cost: -0 }] }])
    ).toThrow("canonical");

    const graph = createGraphTopology([
      { id: "B", edges: [] },
      { id: "A", edges: [] }
    ]);
    const noncanonical: GraphTopology = {
      ...graph,
      nodes: [...graph.nodes].reverse()
    };
    expect(() => validateGraphTopology(noncanonical)).toThrow("canonical");
  });

  test("enforces location and graph-edge allocation limits", () => {
    expect(() =>
      createHexTopology(
        Array.from({ length: MAX_TOPOLOGY_LOCATIONS + 1 }, (_, q) => ({
          q,
          r: 0
        }))
      )
    ).toThrow("4096");

    const nodeCount = Math.ceil(Math.sqrt(MAX_GRAPH_EDGES + 1));
    const ids = Array.from({ length: nodeCount }, (_, index) => `n${index}`);
    expect(() =>
      createGraphTopology(
        ids.map(id => ({
          id,
          edges: ids.map(to => ({ to, cost: 1 }))
        }))
      )
    ).toThrow("16384");
  });

  test("rejects invalid query members, costs, and ray directions", () => {
    expect(() =>
      topologyDistance(squareChain, "square:0,0", "square:3,0")
    ).toThrow("not a member");
    expect(() => topologyRange(squareChain, "square:0,0", -1)).toThrow(
      "nonnegative"
    );
    expect(() => topologyRange(squareChain, "square:0,0", -0)).toThrow(
      "canonical"
    );
    expect(() => topologyRay(squareChain, "square:0,0", 4)).toThrow(
      "not supported"
    );
  });
});
