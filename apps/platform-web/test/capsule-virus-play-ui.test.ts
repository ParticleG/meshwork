import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { parsePlayRecordRouteQuery } from "../src/features/play/usePackageLaunch";

async function capsulePlaySource(): Promise<string> {
  return readFile(
    new URL("../src/features/play/CapsuleVirusPlayView.vue", import.meta.url),
    "utf8"
  );
}

function normalizeSource(source: string): string {
  return source.replace(/\s+/g, " ");
}

describe("Capsule / Virus package-aware play UI", () => {
  test("registers the allowlisted local view without changing the generic route contract", async () => {
    const routeSource = await readFile(
      new URL("../src/pages/index/play/[gameId].vue", import.meta.url),
      "utf8"
    );

    expect(routeSource).toContain(
      'import CapsuleVirusPlayView from "../../../features/play/CapsuleVirusPlayView.vue"'
    );
    expect(routeSource).toContain('"capsule-virus": Object.freeze({');
    expect(routeSource).toContain("component: CapsuleVirusPlayView");
    expect(routeSource).toContain("PLAY_VIEW_BY_GAME_ID");
    for (const gameId of [
      "disk-flipping",
      "falling-blocks",
      "match-three",
      "micro-tactics",
      "capsule-virus"
    ])
      expect(routeSource).toContain(`FIRST_PARTY_PLAY_ROUTES['${gameId}']`);
  });

  test("offers complete session, input, animation, resource, and recovery controls with no unfinished UI", async () => {
    const source = await capsulePlaySource();

    for (const testId of [
      "capsule-virus-start",
      "capsule-virus-restart",
      "capsule-virus-save",
      "capsule-virus-store-replay",
      "capsule-virus-unload",
      "capsule-move-left",
      "capsule-move-right",
      "capsule-rotate-left",
      "capsule-rotate-right",
      "capsule-soft-drop",
      "capsule-hard-drop",
      "capsule-skip-animations",
      "capsule-retry-presentation"
    ])
      expect(source).toContain(`data-testid="${testId}"`);
    for (const action of [
      "move-left",
      "move-right",
      "rotate-counterclockwise",
      "rotate-clockwise",
      "soft-drop",
      "hard-drop"
    ])
      expect(source).toContain(`submitControlAction('${action}')`);
    for (const unfinished of ["TODO", "Coming soon", "placeholder UI"])
      expect(source).not.toContain(unfinished);
  });

  test("pins exact package, approval, lock, and resource identity", async () => {
    const source = await capsulePlaySource();

    expect(source).toContain('gameId: "capsule-virus"');
    expect(source).toContain("launcher.identity.value.rulesApproval");
    expect(source).toContain(
      "requireCapsuleVirusConfig(descriptor.rulesDefaults)"
    );
    expect(source).toContain('aria-label="Exact package identity"');
    for (const label of [
      "Game package",
      "Rules package",
      "Rules approval",
      "Lock digest",
      "Resource"
    ])
      expect(source).toContain(label);
    expect(source).toContain("launcher.selectResource(resource.reference)");
    expect(source).toContain('host.suspend("resource")');
    expect(source).toContain('host.resume("resource")');
  });

  test("renders authoritative virus, capsule, tick, lifecycle, and terminal status facts", async () => {
    const source = await capsulePlaySource();

    for (const testId of [
      "capsule-lifecycle",
      "capsule-revision",
      "capsule-logical-tick",
      "capsule-virus-count",
      "capsule-half-count",
      "capsule-status",
      "capsule-live-status",
      "capsule-board-state"
    ])
      expect(source).toContain(`data-testid="${testId}"`);
    expect(source).toContain("const activeCapsuleAvailable = computed");
    expect(source).toContain('view.value.status === "won"');
    expect(source).toContain('view.value.status === "lost"');
    expect(source).toContain("view.value.virusCount");
    expect(source).toContain("view.value.capsuleHalves");
    expect(source).toContain("view.value.logicalTick");
  });

  test("exposes full, accelerated, skipped, and immediate convergence as presentation-only operations", async () => {
    const source = normalizeSource(await capsulePlaySource());

    for (const mode of ["full", "accelerated", "skipped"])
      expect(source).toContain(`mode: "${mode}"`);
    expect(source).toContain("host.setAnimationMode(mode)");
    expect(source).toContain("host.skipAnimations()");
    expect(source).toContain(
      "never changes the board, RNG, scheduler, transcript, or result"
    );
  });

  test("watches exact query identity and atomically relinquishes stale record authority", async () => {
    const source = await capsulePlaySource();

    expect(source).toContain("const recordRequestKey = computed");
    expect(source).toContain("watch(recordRequestKey");
    expect(source).toContain("const mine = ++recordGeneration");
    expect(source).toContain(
      "controller.signal.aborted || mine !== recordGeneration"
    );
    expect(source).toContain("pendingInitialSession = null");
    expect(source).toContain("initialSeed = CAPSULE_VIRUS_DEFAULT_SEED");
    expect(source).toContain("openedRecordKind.value = null");
    expect(source).toContain("unload();\n  void start();");
    expect(source).toContain("launcher.dispose()");
  });

  test("revalidates exact offline records, forbids fallback, and keeps replay read-only", async () => {
    const source = normalizeSource(await capsulePlaySource());

    expect(source).toContain("await records.open(recordRoute.identity, {");
    expect(source).toContain(
      "await records.activateAndOpen(recordRoute.identity, {"
    );
    expect(source).toContain('inspected.record.gameId !== "capsule-virus"');
    expect(source).toContain('opened.record.gameId !== "capsule-virus"');
    expect(source).toContain("expectedDescriptor = opened.descriptor");
    expect(source).toContain("launcher.launch(target, expectedDescriptor)");
    expect(source).toContain("createSession: opened.createReplaySession");
    expect(source).toContain("transcript: opened.record.transcript");
    expect(source).toContain("ReplayPlaybackControls");
    expect(source).toContain('id="record-mode-status"');
    expect(source).toContain(
      "launcher.status.value !== 'ready' || operationBusy || openedRecordKind === 'replay'"
    );
    expect(source).toContain(
      "No game was started and no fallback package was selected."
    );
    expect(source).toContain("getBrowserRecordPlatformService()");
    expect(source).toContain("records.createRecord({");
  });

  test("provides one renderer mount, explicit help, grouped controls, live status, and strict cleanup markup", async () => {
    const source = await capsulePlaySource();

    expect(source.match(/ref="mountElement"/g)).toHaveLength(1);
    expect(source).toContain('data-testid="capsule-virus-pixi-mount"');
    expect(source).toContain(
      'aria-describedby="capsule-board-help capsule-board-state record-mode-status"'
    );
    expect(source).toContain('aria-label="Capsule controls"');
    expect(source).toContain("mapCapsuleVirusTouchAction(action)");
    expect(source).toContain('aria-label="Resolution animation mode"');
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('aria-live="assertive"');
    expect(source).toContain('aria-atomic="true"');
    expect(source).toContain("new ResizeObserver");
    expect(source).toContain("resizeObserver?.disconnect()");
    expect(source).toContain(
      'document.removeEventListener("visibilitychange", applyDocumentVisibility)'
    );
    expect(source).toContain("onBeforeUnmount");
  });
});

describe("Capsule / Virus exact record query", () => {
  test("accepts repository-compatible IDs and rejects malformed query values", () => {
    for (const [kind, id] of [
      ["replay", "capsule-virus replay/棋局"],
      ["save", "界".repeat(42) + "ab"]
    ] as const)
      expect(
        parsePlayRecordRouteQuery({ recordKind: kind, recordId: id })
      ).toEqual({
        identity: { kind, id },
        error: null
      });

    for (const query of [
      { recordKind: "replay" },
      { recordKind: "save", recordId: "" },
      { recordKind: "replay", recordId: ["record"] },
      { recordKind: "save", recordId: "界".repeat(43) }
    ])
      expect(parsePlayRecordRouteQuery(query).error).not.toBeNull();
  });
});
