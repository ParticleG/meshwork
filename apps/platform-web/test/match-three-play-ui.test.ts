import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  findFirstPartyPlayRoute,
  FIRST_PARTY_PLAY_ROUTES
} from "../src/platform/play-routes";
import { parsePlayRecordRouteQuery } from "../src/features/play/usePackageLaunch";

async function matchPlaySource(): Promise<string> {
  return readFile(
    new URL("../src/features/play/MatchThreePlayView.vue", import.meta.url),
    "utf8"
  );
}

describe("Match Three package-aware play UI", () => {
  test("registers the allowlisted local view and unsupported-route choice", async () => {
    const routeSource = await readFile(
      new URL("../src/pages/index/play/[gameId].vue", import.meta.url),
      "utf8"
    );

    expect(FIRST_PARTY_PLAY_ROUTES["match-three"]).toBe("/play/match-three");
    expect(findFirstPartyPlayRoute("match-three")).toBe("/play/match-three");
    expect(routeSource).toContain(
      'import MatchThreePlayView from "../../../features/play/MatchThreePlayView.vue"'
    );
    expect(routeSource).toContain('"match-three": Object.freeze({');
    expect(routeSource).toContain("component: MatchThreePlayView");
    expect(routeSource).toContain('label="Open Match Three"');
    expect(routeSource).not.toMatch(/import\s*\(\s*[^)]*match-three/i);
  });

  test("offers start, restart, save, replay, unload, and presentation retry without placeholder UI", async () => {
    const source = await matchPlaySource();

    for (const testId of [
      "match-three-start",
      "match-three-restart",
      "match-three-save",
      "match-three-store-replay",
      "match-three-unload",
      "match-retry-presentation"
    ])
      expect(source).toContain(`data-testid="${testId}"`);
    expect(source).toContain("await host.retryPresentation()");
    expect(source).toContain("launcher.restart()");
    expect(source).toContain("launcher.dispose()");
    expect(source).not.toMatch(/placeholder|coming soon|not implemented/i);
  });

  test("presents exact package identity and Plain-to-Contrast resource replacement", async () => {
    const source = await matchPlaySource();

    expect(source).toContain('gameId: "match-three"');
    expect(source).toContain("launcher.identity.value.gamePackage");
    expect(source).toContain("launcher.identity.value.rulesPackage");
    expect(source).toContain("launcher.identity.value.rulesApproval");
    expect(source).toContain("launcher.identity.value.lockDigest");
    expect(source).toContain("launcher.identity.value.resourcePackage");
    expect(source).toContain('data-testid="match-resource-select"');
    expect(source).toContain("launcher.selectResource(resource.reference)");
    expect(source).toContain("host.suspend()");
    expect(source).toContain("else applyDocumentVisibility()");
    expect(source).toContain("Switching Plain or Contrast presentation");
    expect(source).toContain('data-testid="resource-error"');
    expect(source).not.toContain("resource.label");
  });

  test("exposes full, accelerated, skipped, and immediate convergence controls as presentation-only operations", async () => {
    const source = await matchPlaySource();

    for (const mode of ["full", "accelerated", "skipped"])
      expect(source).toContain(`mode: "${mode}"`);
    expect(source).toContain("host.setAnimationMode(mode)");
    expect(source).toContain("host.skipAnimations()");
    expect(source).toContain('data-testid="match-skip-animations"');
    expect(source).toMatch(
      /never changes score,\s+moves, replay, or\s+randomness/
    );
  });

  test("renders authoritative score, moves, status, result, and accessible live presentation errors in HTML", async () => {
    const source = await matchPlaySource();

    for (const testId of [
      "match-score",
      "match-target",
      "match-moves",
      "match-status",
      "match-result",
      "match-live-status"
    ])
      expect(source).toContain(`data-testid="${testId}"`);
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('aria-live="assertive"');
    expect(source).toContain('role="alert"');
    expect(source).toContain('role="status"');
    expect(source).not.toContain('tabindex="0"');
    expect(source).toContain('aria-label="Interactive Match Three board"');
    expect(source).toContain('aria-describedby="match-board-help"');
  });
  test("wires visibility and resize lifecycle and cleans both up on unload", async () => {
    const source = await matchPlaySource();

    expect(source).toContain("new ResizeObserver");
    expect(source).toContain("resizeObserver.observe(target)");
    expect(source).toContain("resizeObserver?.disconnect()");
    expect(source).toContain(
      'document.addEventListener("visibilitychange", applyDocumentVisibility)'
    );
    expect(source).toContain(
      'document.removeEventListener("visibilitychange", applyDocumentVisibility)'
    );
    expect(source).toContain("onBeforeUnmount(() => {");
    expect(source).toContain("watch(recordRequestKey");
    expect(source).toContain("const recordRoute = requestedRecordRoute.value");
    expect(source).toMatch(
      /watch\(recordRequestKey,[\s\S]*unload\(\);[\s\S]*void start\(\)/
    );
  });
});

describe("Match Three exact record seam", () => {
  test("accepts bounded save and replay route identities", () => {
    expect(
      parsePlayRecordRouteQuery({
        recordKind: "replay",
        recordId: "match-three.seed-8"
      })
    ).toEqual({
      identity: { kind: "replay", id: "match-three.seed-8" },
      error: null
    });
    expect(
      parsePlayRecordRouteQuery({ recordKind: "save", recordId: "bad/id" })
    ).toEqual({
      identity: { kind: "save", id: "bad/id" },
      error: null
    });
  });

  test("verifies and pins the exact descriptor while replay uses a fresh read-only playback source", async () => {
    const source = await matchPlaySource();

    expect(source).toContain("await records.open(recordRoute.identity, {");
    expect(source).toContain(
      "await records.activateAndOpen(recordRoute.identity, {"
    );
    expect(source).toContain('inspected.record.gameId !== "match-three"');
    expect(source).toContain('opened.record.gameId !== "match-three"');
    expect(source).toContain("expectedDescriptor = opened.descriptor");
    expect(source).toContain("launcher.launch(target, expectedDescriptor)");
    expect(source).toContain("createSession: opened.createReplaySession");
    expect(source).toContain("transcript: opened.record.transcript");
    expect(source).toContain("ReplayPlaybackControls");
    expect(source).toContain("openedRecordKind === 'replay'");
    expect(source).toContain("transcript: transcript as ReplayTranscript");
    expect(source).toContain("descriptor\n    });");
    const recordWrite = source.slice(
      source.indexOf("await records.createRecord({"),
      source.indexOf(
        "if (owns())",
        source.indexOf("await records.createRecord({")
      )
    );
    expect(recordWrite).not.toMatch(/animationMode|presentation|renderer/i);
  });

  test("keeps record storage available independently of cascade animation progress", async () => {
    const source = await matchPlaySource();
    const canStore = source.slice(
      source.indexOf("const canStoreRecord"),
      source.indexOf("const presentationBusy")
    );

    expect(canStore).toContain("launcher.host.value?.currentTranscript");
    expect(canStore).not.toMatch(/animat|queue|cascade|renderer/i);
  });
});
