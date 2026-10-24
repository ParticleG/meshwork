import { describe, expect, test } from "bun:test";
import {
  isNmeshGameManifest,
  isNmeshResourceManifest,
  validateNmeshArchive
} from "@meshwork/package-format";
import {
  createBundledPackageCatalog,
  type BundledPackageCatalog,
  type InstalledPackageRecord
} from "../../../src/platform/packages/bundled";
import { DISK_FLIPPING_APPROVAL } from "../../../src/rulesets/disk-flipping";
import { FALLING_BLOCKS_APPROVAL } from "../../../src/rulesets/falling-blocks";
import { FALLING_BLOCKS_APPROVAL as FALLING_BLOCKS_V2_APPROVAL } from "../../../src/rulesets/falling-blocks-v2";
import { resolveExactLock } from "../../../src/platform/packages/resolver";
import { MICRO_TACTICS_APPROVAL } from "../../../src/rulesets/micro-tactics";
import { MATCH_THREE_APPROVAL } from "../../../src/rulesets/match-three";
import { CAPSULE_VIRUS_APPROVAL } from "../../../src/rulesets/capsule-virus";

const EXPECTED_COORDINATES = Object.freeze([
  ["@meshwork/game-disk-flipping", "0.1.0", "game"],
  ["@meshwork/rules-disk-flipping", "0.1.0", "rules"],
  ["@meshwork/game-falling-blocks", "0.1.0", "game"],
  ["@meshwork/rules-falling-blocks", "0.1.0", "rules"],
  ["@meshwork/resources-plain", "0.1.0", "resource"],
  ["@meshwork/resources-contrast", "0.1.0", "resource"],
  ["@meshwork/game-micro-tactics", "0.1.0", "game"],
  ["@meshwork/rules-micro-tactics", "0.1.0", "rules"],
  ["@meshwork/resources-plain", "0.2.0", "resource"],
  ["@meshwork/resources-contrast", "0.2.0", "resource"],
  ["@meshwork/game-match-three", "0.1.0", "game"],
  ["@meshwork/rules-match-three", "0.1.0", "rules"],
  ["@meshwork/resources-plain", "0.3.0", "resource"],
  ["@meshwork/resources-contrast", "0.3.0", "resource"],
  ["@meshwork/game-capsule-virus", "0.1.0", "game"],
  ["@meshwork/rules-capsule-virus", "0.1.0", "rules"],
  ["@meshwork/resources-plain", "0.4.0", "resource"],
  ["@meshwork/resources-contrast", "0.4.0", "resource"],
  ["@meshwork/game-falling-blocks", "0.2.0", "game"],
  ["@meshwork/rules-falling-blocks", "0.2.0", "rules"],
  ["@meshwork/resources-plain", "0.5.0", "resource"],
  ["@meshwork/resources-contrast", "0.5.0", "resource"]
] as const);

const G4_PACKAGE_IDENTITIES = Object.freeze([
  [
    "@meshwork/game-disk-flipping",
    "0.1.0",
    "sha256:ab24516bb71c77036971888ec69660828344dff248f80b15c8584903a6345d4f",
    "sha256:8ec57ff36c9ec425d8a371c078be0821d93d77c27ece9f6eab11c0d3ab594a5b",
    758
  ],
  [
    "@meshwork/rules-disk-flipping",
    "0.1.0",
    "sha256:77016041f6f5ff47a749652a096a8c9f5fa39616c24d747b4260d3129654df81",
    "sha256:6c0a683d934420e94bcb201b1892473af40c226a72e67de97175f2081169066b",
    661
  ],
  [
    "@meshwork/game-falling-blocks",
    "0.1.0",
    "sha256:57ef6ef7df5ab6f52374eac80676b220708d03d02a4be95b1c8e0a592761fda1",
    "sha256:9911f85dc89947d3a60f1fc64b4dd24eceeb253173be6ebd1b06e0ed28fe0b69",
    751
  ],
  [
    "@meshwork/rules-falling-blocks",
    "0.1.0",
    "sha256:d690c7b03f2c2fe6f7f1bed16fc01827280040b654b302c3bfd02fcd43836882",
    "sha256:1fc86d8f10e2defe6ff0fc898c6884d1c94ae0909d5d939f0a74d28f6f658479",
    714
  ],
  [
    "@meshwork/resources-plain",
    "0.1.0",
    "sha256:960cfffc3957c26e3dad7d65221a2bee9e180871682becdead85bc1976e0c334",
    "sha256:04fda8558bfb1785334cd8ce6f7ec34e79dfe497bad2c3e86298c28da2e013fc",
    862
  ],
  [
    "@meshwork/resources-contrast",
    "0.1.0",
    "sha256:7bb8b74ee8cc77773e8ddaaa87415436d8e45d46446be34a022847dc6637d0d4",
    "sha256:bf4298b5c0c87f68c76ce40c97d5387e082dbccb610aa02b5537fab72c2ae8b2",
    833
  ],
  [
    "@meshwork/game-micro-tactics",
    "0.1.0",
    "sha256:97bb3c7429b404bdf125aeea2434ec23eb6e5d1812dfd5a8e068de745c181895",
    "sha256:fc9b93208097e6834209816b0a7eba057702f575455938d5760066e4e15968ae",
    755
  ],
  [
    "@meshwork/rules-micro-tactics",
    "0.1.0",
    "sha256:30f0e3d6b469afdb0b16f39924e0202acfbade67e2c5e619d0783d4c235367a8",
    "sha256:7aee1c1056f20da36b7dc92ecc9a9a396417562bb3378c3b2648fe8f4d9e85ee",
    1276
  ],
  [
    "@meshwork/resources-plain",
    "0.2.0",
    "sha256:298e2af193ebc0409b82fa426084b8e1e66ee2eceb0193d97d29881515e4f2cf",
    "sha256:cc1bc6318d8bf252cafa28a65bba1948a217896aead9fb7f607d45cd7afc77fc",
    1011
  ],
  [
    "@meshwork/resources-contrast",
    "0.2.0",
    "sha256:b5b68d4721ac3becc53ac7cbfc700edbdaf25fb191a480fdb7c8c4271f9629c3",
    "sha256:f6fb2845311623de7a63ae5e525b08cf58ae2d78b3d5e7f5ea6a52190cd2c025",
    950
  ]
] as const);

const G4_LOCK_IDENTITIES = Object.freeze({
  "disk-flipping":
    "sha256:4f30b5b92d729f455b5139a34598a108eadbddc2824ad6d58a801e6a441e0a58",
  "falling-blocks":
    "sha256:e346d10a6c2d24ba43747fa6f1bad3f560247e376e0d756180662cf7577173c3",
  "micro-tactics":
    "sha256:9cb8dad93ddbb03555bbc5a61d20ff4ebc7812ce0ac2d2a3708d05bf37d7c88f"
} as const);

const G5_PACKAGE_IDENTITIES = Object.freeze([
  [
    "@meshwork/game-match-three",
    "0.1.0",
    "sha256:a3005c426f442ad31bf9156b44704c233cb8c499764d3bd3532748b0251dbff4",
    "sha256:29956265efb8cc146b2be0b6631b2b07ee5cd639a20983a5c927e70942fe3ce0",
    756
  ],
  [
    "@meshwork/rules-match-three",
    "0.1.0",
    "sha256:b3e002cfa056c9db956f0af7e42f915a144242df826ff836015357d77fe59e3c",
    "sha256:350b88aa3010e3964e760a207d49211dc5c24f378065f89463873e91ddf0bf1b",
    792
  ],
  [
    "@meshwork/resources-plain",
    "0.3.0",
    "sha256:b0efce210aa5c6b19a5cda8a77cb5f61a73643e9a58f5dab3adb7d71e954fcde",
    "sha256:6041aa0da05752f6341dfccd15b11b21945cf6ae08329575c7c96d2015d63f3a",
    1130
  ],
  [
    "@meshwork/resources-contrast",
    "0.3.0",
    "sha256:38c87d8781933bb3d321259947041011ce205ceafecbe6ccddd9df02e034b987",
    "sha256:8ebbdf65c79f33b8ce3d37d3fed2beee3310a1cd4938e07fce384104d557e4e9",
    1035
  ]
] as const);
const MATCH_THREE_LOCK_DIGEST =
  "sha256:9f199c4cde06efdd63574c72233fd3b18088a5778eadf55f4cc2686e279e14c0";

const G6_PACKAGE_IDENTITIES = Object.freeze([
  [
    "@meshwork/game-capsule-virus",
    "0.1.0",
    "sha256:39e205c0ec21d8eea62677279a5b898bce30c37b1e83b2ca4d920842a59b04cc",
    "sha256:8dadbe265443dd22a051ee02574a46bf499749af3e27cf02227ee384c940ee2f",
    759
  ],
  [
    "@meshwork/rules-capsule-virus",
    "0.1.0",
    "sha256:5c1ad853d79320a414ea981ae95553aa26a8ddf8fa9603b86fb91cd1717e8b29",
    "sha256:131cdfe5e101de66fccfc62c506e7e1235b343e6692f14a11b9330acace843c4",
    766
  ],
  [
    "@meshwork/resources-plain",
    "0.4.0",
    "sha256:271bbdefbad49dd406d005435465f538e72383289945ca72e823e6639ceb8ba9",
    "sha256:9076e0cee2f66f5236a2cc566b502f41f85763325a3623b6e686a5074639128e",
    1187
  ],
  [
    "@meshwork/resources-contrast",
    "0.4.0",
    "sha256:69df930f7112349397a8f848d14b42f3ef51398e2d10645f3d4345bcb8f29ab9",
    "sha256:8dff2412c3d400e7cb599f7cdf1c23a4efdd23e417c21a6cf39eeed26717b740",
    1089
  ]
] as const);
const CAPSULE_VIRUS_LOCK_DIGEST =
  "sha256:3cdf663473296e8992335b91cedf7011dae5dcca0b270dd9ac6918087a552b03";

function packageById(
  catalog: BundledPackageCatalog,
  id: string,
  version = "0.1.0"
): InstalledPackageRecord {
  const record = catalog.packages.find(
    item =>
      item.manifest.package.id === id &&
      item.manifest.package.version === version
  );
  if (!record) throw new Error(`Missing test package ${id}@${version}`);
  return record;
}

function expectSameBytes(left: Uint8Array, right: Uint8Array): void {
  expect(left.byteLength).toBe(right.byteLength);
  expect(Array.from(left)).toEqual(Array.from(right));
}

function requireObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function sortedKeys(value: Record<string, unknown>): readonly string[] {
  return Object.keys(value).sort();
}

function assertFrozenMetadata(
  value: unknown,
  seen = new WeakSet<object>()
): void {
  if (
    value === null ||
    typeof value !== "object" ||
    value instanceof Uint8Array ||
    seen.has(value)
  )
    return;
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const item of Object.values(value)) assertFrozenMetadata(item, seen);
}

function palettePayload(
  record: InstalledPackageRecord
): Record<string, unknown> {
  return requireObject(
    record.payloads["resources/palette.json"],
    `${record.manifest.package.id} palette`
  );
}

function validatePalette(value: Record<string, unknown>): readonly string[] {
  expect(sortedKeys(value)).toEqual(["palettes", "schemaVersion"]);
  expect(value.schemaVersion).toBe(1);
  const palettes = requireObject(value.palettes, "palettes");
  expect(sortedKeys(palettes)).toEqual(["diskFlipping", "fallingBlocks"]);
  const disk = requireObject(palettes.diskFlipping, "palettes.diskFlipping");
  expect(sortedKeys(disk)).toEqual([
    "board",
    "darkDisk",
    "grid",
    "legalMove",
    "lightDisk"
  ]);
  const falling = requireObject(
    palettes.fallingBlocks,
    "palettes.fallingBlocks"
  );
  expect(sortedKeys(falling)).toEqual([
    "background",
    "ghost",
    "grid",
    "pieces"
  ]);
  const pieces = requireObject(falling.pieces, "palettes.fallingBlocks.pieces");
  expect(sortedKeys(pieces)).toEqual([
    "bar",
    "hook-left",
    "hook-right",
    "skew-left",
    "skew-right",
    "square",
    "tee"
  ]);
  const colors = [
    ...Object.values(disk),
    falling.background,
    falling.grid,
    falling.ghost,
    ...Object.values(pieces)
  ];
  expect(colors).toHaveLength(15);
  for (const color of colors) {
    expect(typeof color).toBe("string");
    expect(color).toMatch(/^#[0-9a-f]{6}$/);
  }
  return colors as readonly string[];
}

describe("bundled first-party package catalog", () => {
  test("preserves eighteen prior coordinates and adds four enhanced Falling packages", async () => {
    const catalog = await createBundledPackageCatalog();
    expect(catalog.packages).toHaveLength(22);
    expect(catalog.defaultGameId).toBe("disk-flipping");
    expect(Object.keys(catalog.gameLocks).sort()).toEqual([
      "capsule-virus",
      "disk-flipping",
      "falling-blocks",
      "match-three",
      "micro-tactics"
    ]);
    expect(
      catalog.packages.map(record => [
        record.manifest.package.id,
        record.manifest.package.version,
        record.manifest.package.kind
      ])
    ).toEqual(EXPECTED_COORDINATES.map(coordinate => [...coordinate]));
    for (const record of catalog.packages) {
      expect(record.manifest.formatVersion).toBe(1);
      expect(record.manifest.apiVersion).toBe(1);
      expect(record.manifest.coreSemanticsVersion).toBe(2);
    }
  });

  test("preserves every G4 package, archive, byte, and lock identity literally", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const [
      id,
      version,
      packageDigest,
      archiveDigest,
      byteLength
    ] of G4_PACKAGE_IDENTITIES) {
      const record = packageById(catalog, id, version);
      expect(record.packageDigest).toBe(packageDigest);
      expect(record.archiveDigest).toBe(archiveDigest);
      expect(record.archiveBytes.byteLength).toBe(byteLength);
    }
    for (const [gameId, lockDigest] of Object.entries(G4_LOCK_IDENTITIES)) {
      const original = packageById(catalog, `@meshwork/game-${gameId}`);
      expect(
        resolveExactLock(
          original.packageDigest,
          catalog.packages,
          catalog.approvals
        ).lockDigest
      ).toBe(lockDigest);
    }
  });

  test("pins every new G5 package, archive, byte, and lock identity literally", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const [
      id,
      version,
      packageDigest,
      archiveDigest,
      byteLength
    ] of G5_PACKAGE_IDENTITIES) {
      const record = packageById(catalog, id, version);
      expect(record.packageDigest).toBe(packageDigest);
      expect(record.archiveDigest).toBe(archiveDigest);
      expect(record.archiveBytes.byteLength).toBe(byteLength);
    }
    expect(catalog.gameLocks["match-three"]?.lockDigest).toBe(
      MATCH_THREE_LOCK_DIGEST
    );
  });

  test("pins every new G6 package, archive, byte, and lock identity literally", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const [
      id,
      version,
      packageDigest,
      archiveDigest,
      byteLength
    ] of G6_PACKAGE_IDENTITIES) {
      const record = packageById(catalog, id, version);
      expect(record.packageDigest).toBe(packageDigest);
      expect(record.archiveDigest).toBe(archiveDigest);
      expect(record.archiveBytes.byteLength).toBe(byteLength);
    }
    expect(catalog.gameLocks["capsule-virus"]?.lockDigest).toBe(
      CAPSULE_VIRUS_LOCK_DIGEST
    );
  });

  test("recreates identical archive, package, and lock identities", async () => {
    const first = await createBundledPackageCatalog();
    const second = await createBundledPackageCatalog();
    for (const [id, version] of EXPECTED_COORDINATES) {
      const left = packageById(first, id, version);
      const right = packageById(second, id, version);
      expect(right.packageDigest).toBe(left.packageDigest);
      expect(right.archiveDigest).toBe(left.archiveDigest);
      expectSameBytes(right.archiveBytes, left.archiveBytes);
      expectSameBytes(
        first.archiveBytesByDigest[left.archiveDigest]!,
        left.archiveBytes
      );
      expectSameBytes(
        second.archiveBytesByDigest[right.archiveDigest]!,
        right.archiveBytes
      );
    }
    for (const gameId of [
      "disk-flipping",
      "falling-blocks",
      "micro-tactics",
      "match-three",
      "capsule-virus"
    ] as const) {
      const firstLock = first.gameLocks[gameId];
      const secondLock = second.gameLocks[gameId];
      if (!firstLock || !secondLock)
        throw new Error(`Missing bundled lock ${gameId}`);
      expect(secondLock.lockDigest).toBe(firstLock.lockDigest);
      expect(secondLock.lock).toEqual(firstLock.lock);
    }
  });

  test("binds each rules package digest to its reviewed first-party approval", async () => {
    const catalog = await createBundledPackageCatalog();
    const expectations = [
      {
        id: "@meshwork/rules-disk-flipping" as const,
        contract: "@meshwork/rules-disk-flipping/v1",
        publicApproval: DISK_FLIPPING_APPROVAL
      },
      {
        id: "@meshwork/rules-falling-blocks",
        contract: "@meshwork/rules-falling-blocks/v1",
        publicApproval: FALLING_BLOCKS_APPROVAL
      },
      {
        id: "@meshwork/rules-micro-tactics",
        contract: "@meshwork/rules-micro-tactics/v1",
        publicApproval: MICRO_TACTICS_APPROVAL
      },
      {
        id: "@meshwork/rules-match-three",
        contract: "@meshwork/rules-match-three/v1",
        publicApproval: MATCH_THREE_APPROVAL
      },
      {
        id: "@meshwork/rules-capsule-virus",
        contract: "@meshwork/rules-capsule-virus/v1",
        publicApproval: CAPSULE_VIRUS_APPROVAL
      },
      {
        id: "@meshwork/rules-falling-blocks",
        version: "0.2.0",
        contract: "@meshwork/rules-falling-blocks/v2",
        publicApproval: FALLING_BLOCKS_V2_APPROVAL
      }
    ];
    expect(catalog.approvals).toHaveLength(6);
    for (const expectation of expectations) {
      const rulesPackage = packageById(
        catalog,
        expectation.id,
        expectation.version ?? "0.1.0"
      );
      const approval = catalog.approvals.find(
        item => item.rulesPackageDigest === rulesPackage.packageDigest
      );
      expect(approval).toBeDefined();
      expect(approval?.rulesContract).toBe(expectation.contract);
      expect(approval?.implementationId).toBe(
        expectation.publicApproval.implementationId
      );
      expect(
        approval?.implementationDigest ===
          expectation.publicApproval.implementationDigest
      ).toBe(true);
      expect(approval?.apiVersion).toBe(1);
      expect(approval?.coreSemanticsVersion).toBe(2);
      expect(approval?.schemas.command).toBe(
        expectation.publicApproval.schemas.command
      );
      expect(approval?.schemas.state).toBe(
        expectation.publicApproval.schemas.state
      );
      expect(approval?.schemas.event).toBe(
        expectation.publicApproval.schemas.event
      );
    }
  });

  test("resolves every game with exact rules and resource versions", async () => {
    const catalog = await createBundledPackageCatalog();
    const expectedByGame = {
      "disk-flipping": {
        game: "@meshwork/game-disk-flipping",
        rules: "@meshwork/rules-disk-flipping",
        resourceVersion: "0.1.0"
      },
      "falling-blocks": {
        game: "@meshwork/game-falling-blocks",
        rules: "@meshwork/rules-falling-blocks",
        resourceVersion: "0.5.0"
      },
      "micro-tactics": {
        game: "@meshwork/game-micro-tactics",
        rules: "@meshwork/rules-micro-tactics",
        resourceVersion: "0.2.0"
      },
      "match-three": {
        game: "@meshwork/game-match-three",
        rules: "@meshwork/rules-match-three",
        resourceVersion: "0.3.0"
      },
      "capsule-virus": {
        game: "@meshwork/game-capsule-virus",
        rules: "@meshwork/rules-capsule-virus",
        resourceVersion: "0.4.0"
      }
    } as const;
    for (const gameId of [
      "disk-flipping",
      "falling-blocks",
      "micro-tactics",
      "match-three",
      "capsule-virus"
    ] as const) {
      const resolved = catalog.gameLocks[gameId];
      if (!resolved) throw new Error(`Missing bundled lock ${gameId}`);
      const nodeIds = resolved.lock.nodes.map(node => node.id).sort();
      expect(nodeIds).toEqual(
        [
          expectedByGame[gameId].game,
          expectedByGame[gameId].rules,
          "@meshwork/resources-plain",
          "@meshwork/resources-contrast"
        ].sort()
      );
      expect(
        resolved.lock.nodes
          .filter(node => node.kind === "resource")
          .map(node => node.version)
      ).toEqual([
        expectedByGame[gameId].resourceVersion,
        expectedByGame[gameId].resourceVersion
      ]);
      const gameVersion = gameId === "falling-blocks" ? "0.2.0" : "0.1.0";
      const game = packageById(
        catalog,
        expectedByGame[gameId].game,
        gameVersion
      );
      const gameManifest = game.manifest;
      expect(resolved.lock.rootPackageDigest).toBe(game.packageDigest);
      expect(resolved.lock.rulesApproval.rulesPackageDigest).toBe(
        packageById(catalog, expectedByGame[gameId].rules, gameVersion)
          .packageDigest
      );
      if (!isNmeshGameManifest(gameManifest))
        throw new Error("Expected game manifest");
      expect(gameManifest.game.defaultResources).toEqual([
        "@meshwork/resources-plain",
        "@meshwork/resources-contrast"
      ]);
      expect(game.payloads[gameManifest.game.config]).toMatchObject({
        defaultResourcePackage: "@meshwork/resources-plain"
      });
    }
  });

  test("ships declarative JSON-only archive entries with no external locations", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const record of catalog.packages) {
      const validated = await validateNmeshArchive(record.archiveBytes);
      expect(validated.packageDigest).toBe(record.packageDigest);
      expect(validated.archiveDigest).toBe(record.archiveDigest);
      expect(Object.keys(validated.entries)).toHaveLength(1);
      const documents = [
        JSON.stringify(validated.manifest),
        ...Object.entries(validated.entries).map(([path, bytes]) => {
          expect(path.endsWith(".json")).toBe(true);
          expect(path).not.toMatch(/\.(?:js|mjs|cjs|ts|wasm|html)$/i);
          return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        })
      ];
      expect(documents).toHaveLength(2);
      for (const text of documents) {
        expect(text).not.toMatch(/https?:\/\//i);
        expect(() => JSON.parse(text)).not.toThrow();
      }
      expect(Object.keys(record.entries)).toEqual(
        Object.keys(record.manifest.files)
      );
      expect(Object.keys(record.images)).toHaveLength(0);
    }
  });

  test("keeps resource palettes bounded and changes presentation values only", async () => {
    const catalog = await createBundledPackageCatalog();
    const plain = packageById(catalog, "@meshwork/resources-plain");
    const contrast = packageById(catalog, "@meshwork/resources-contrast");
    const plainManifest = plain.manifest;
    const contrastManifest = contrast.manifest;
    expect(plain.manifest.dependencies).toEqual([]);
    expect(contrast.manifest.dependencies).toEqual([]);
    if (
      !isNmeshResourceManifest(plainManifest) ||
      !isNmeshResourceManifest(contrastManifest)
    )
      throw new Error("Expected resource manifests");
    expect(plainManifest.resource.contracts).toEqual(
      contrastManifest.resource.contracts
    );
    expect(plainManifest.resource.assets).toEqual({});
    expect(contrastManifest.resource.assets).toEqual({});
    expect(plainManifest.resource.locales).toEqual(
      contrastManifest.resource.locales
    );
    const plainPayload = palettePayload(plain);
    const contrastPayload = palettePayload(contrast);
    const plainColors = validatePalette(plainPayload);
    const contrastColors = validatePalette(contrastPayload);
    expect(contrastColors).toHaveLength(plainColors.length);
    for (let index = 0; index < plainColors.length; index += 1)
      expect(contrastColors[index]).not.toBe(plainColors[index]);
    expect(contrastPayload.schemaVersion).toBe(plainPayload.schemaVersion);
  });

  test("keeps v1 resources legacy-only and adds strict v2 Micro palettes", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const id of [
      "@meshwork/resources-plain",
      "@meshwork/resources-contrast"
    ]) {
      const legacy = packageById(catalog, id, "0.1.0");
      const current = packageById(catalog, id, "0.2.0");
      if (
        !isNmeshResourceManifest(legacy.manifest) ||
        !isNmeshResourceManifest(current.manifest)
      )
        throw new Error("Expected resource manifests");
      expect(legacy.manifest.resource.contracts).toEqual([
        "@meshwork/rules-disk-flipping/v1",
        "@meshwork/rules-falling-blocks/v1"
      ]);
      expect(current.manifest.resource.contracts).toEqual([
        "@meshwork/rules-disk-flipping/v1",
        "@meshwork/rules-falling-blocks/v1",
        "@meshwork/rules-micro-tactics/v1"
      ]);
      const payload = palettePayload(current);
      expect(payload.schemaVersion).toBe(2);
      const palettes = requireObject(payload.palettes, "palettes");
      expect(sortedKeys(palettes)).toEqual([
        "diskFlipping",
        "fallingBlocks",
        "microTactics"
      ]);
      expect(
        sortedKeys(requireObject(palettes.microTactics, "microTactics"))
      ).toEqual([
        "attack",
        "background",
        "defeated",
        "grid",
        "movement",
        "plainTerrain",
        "playerOneUnit",
        "playerTwoUnit",
        "roughTerrain",
        "selection",
        "wallTerrain"
      ]);
    }
  });

  test("adds strict v3 Match palettes without changing legacy resources", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const id of [
      "@meshwork/resources-plain",
      "@meshwork/resources-contrast"
    ]) {
      const current = packageById(catalog, id, "0.3.0");
      if (!isNmeshResourceManifest(current.manifest))
        throw new Error("Expected resource manifest");
      expect(current.manifest.resource.contracts).toEqual([
        "@meshwork/rules-disk-flipping/v1",
        "@meshwork/rules-falling-blocks/v1",
        "@meshwork/rules-micro-tactics/v1",
        "@meshwork/rules-match-three/v1"
      ]);
      const payload = palettePayload(current);
      expect(payload.schemaVersion).toBe(3);
      const palettes = requireObject(payload.palettes, "palettes");
      expect(sortedKeys(palettes)).toEqual([
        "diskFlipping",
        "fallingBlocks",
        "matchThree",
        "microTactics"
      ]);
      const match = requireObject(palettes.matchThree, "matchThree");
      expect(sortedKeys(match)).toEqual([
        "background",
        "clear",
        "focus",
        "grid",
        "pieces",
        "selection",
        "shuffle"
      ]);
      expect(
        sortedKeys(requireObject(match.pieces, "matchThree.pieces"))
      ).toEqual(["blue", "green", "orange", "purple", "red", "yellow"]);
    }
  });

  test("adds strict v4 Capsule Virus palettes without changing prior resources", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const id of [
      "@meshwork/resources-plain",
      "@meshwork/resources-contrast"
    ]) {
      const current = packageById(catalog, id, "0.4.0");
      if (!isNmeshResourceManifest(current.manifest))
        throw new Error("Expected resource manifest");
      expect(current.manifest.resource.contracts).toEqual([
        "@meshwork/rules-disk-flipping/v1",
        "@meshwork/rules-falling-blocks/v1",
        "@meshwork/rules-micro-tactics/v1",
        "@meshwork/rules-match-three/v1",
        "@meshwork/rules-capsule-virus/v1"
      ]);
      const payload = palettePayload(current);
      expect(payload.schemaVersion).toBe(4);
      const palettes = requireObject(payload.palettes, "palettes");
      expect(sortedKeys(palettes)).toEqual([
        "capsuleVirus",
        "diskFlipping",
        "fallingBlocks",
        "matchThree",
        "microTactics"
      ]);
      const capsule = requireObject(palettes.capsuleVirus, "capsuleVirus");
      expect(sortedKeys(capsule)).toEqual([
        "background",
        "clear",
        "focus",
        "gravity",
        "grid",
        "link",
        "pieces",
        "virus"
      ]);
      expect(
        sortedKeys(requireObject(capsule.pieces, "capsuleVirus.pieces"))
      ).toEqual(["blue", "red", "yellow"]);
    }
  });

  test("adds v2 contract support without changing v4 palette bytes or old rules", async () => {
    const catalog = await createBundledPackageCatalog();
    for (const id of [
      "@meshwork/resources-plain",
      "@meshwork/resources-contrast"
    ]) {
      const previous = packageById(catalog, id, "0.4.0");
      const current = packageById(catalog, id, "0.5.0");
      if (!isNmeshResourceManifest(current.manifest))
        throw new Error("Expected resource manifest");
      expect(current.payloads).toEqual(previous.payloads);
      expect(current.manifest.resource.contracts).toContain(
        "@meshwork/rules-falling-blocks/v2"
      );
    }
    const legacy = packageById(
      catalog,
      "@meshwork/game-falling-blocks",
      "0.1.0"
    );
    const legacyLock = resolveExactLock(
      legacy.packageDigest,
      catalog.packages,
      catalog.approvals
    );
    expect(legacyLock.lock.rulesApproval.implementationId).toBe(
      FALLING_BLOCKS_APPROVAL.implementationId
    );
    expect(
      catalog.gameLocks["falling-blocks"]?.lock.rulesApproval.implementationId
    ).toBe(FALLING_BLOCKS_V2_APPROVAL.implementationId);
  });

  test("freezes all returned catalog metadata", async () => {
    const catalog = await createBundledPackageCatalog();
    assertFrozenMetadata(catalog);
    for (const record of catalog.packages) {
      assertFrozenMetadata(record.manifest);
      assertFrozenMetadata(record.payloads);
      assertFrozenMetadata(record.images);
    }
  });
});
