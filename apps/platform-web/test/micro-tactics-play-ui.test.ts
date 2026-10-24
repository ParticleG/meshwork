import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  findFirstPartyPlayRoute,
  FIRST_PARTY_PLAY_ROUTES
} from "../src/platform/play-routes";
import { parsePlayRecordRouteQuery } from "../src/features/play/usePackageLaunch";

async function microPlaySource(): Promise<string> {
  return readFile(
    new URL("../src/features/play/MicroTacticsPlayView.vue", import.meta.url),
    "utf8"
  );
}

describe("Micro Tactics static play UI", () => {
  test("routes only through the allowlisted local component", async () => {
    const routeSource = await readFile(
      new URL("../src/pages/index/play/[gameId].vue", import.meta.url),
      "utf8"
    );

    expect(FIRST_PARTY_PLAY_ROUTES["micro-tactics"]).toBe(
      "/play/micro-tactics"
    );
    expect(findFirstPartyPlayRoute("micro-tactics")).toBe(
      "/play/micro-tactics"
    );
    expect(routeSource).toContain(
      'import MicroTacticsPlayView from "../../../features/play/MicroTacticsPlayView.vue"'
    );
    expect(routeSource).toContain('"micro-tactics": Object.freeze({');
    expect(routeSource).toContain("component: MicroTacticsPlayView");
    expect(routeSource).not.toMatch(/import\s*\(\s*[^)]*micro-tactics/i);
  });

  test("exposes named phase and projection controls with explicit invalid and busy states", async () => {
    const source = await microPlaySource();

    for (const label of [
      'aria-label="Skip movement phase"',
      'aria-label="Skip action phase"',
      'aria-label="End current turn"',
      'aria-label="Battlefield projection"'
    ])
      expect(source).toContain(label);
    for (const mode of [
      'mode: "hex"',
      'mode: "square-orthographic"',
      'mode: "square-isometric"'
    ])
      expect(source).toContain(mode);
    expect(source).toContain(':disable="!canSkipMove"');
    expect(source).toContain(':disable="!canSkipAct"');
    expect(source).toContain(':disable="!canEndTurn"');
    expect(source).toContain("launcher.switching.value ||");
    expect(source).toContain("projectionSwitching.value ||");
    expect(source).toContain("await host.setProjection(mode)");
    expect(source).toContain("const mine = ++viewOperationGeneration");
    expect(source).toContain("launcher.host.value === host");
    expect(source).toContain("if (owns()) projectionError.value");
    expect(source).toContain("viewOperationGeneration += 1");
    expect(source).toContain("presentationRetrying.value = false");
    expect(source).toContain("recordWriting.value");
    expect(source).not.toMatch(
      /@(?:click|pointerdown|mousedown)="[^"]*(?:cell|unit|destination)/i
    );
  });

  test("presents lifecycle, turn, phase, selection, winner, and exact launch identity", async () => {
    const source = await microPlaySource();

    for (const fact of [
      "Lifecycle",
      "Turn",
      "Phase",
      "Selection",
      "Winner",
      "Game package",
      "Rules package",
      "Rules approval",
      "Lock digest",
      "Resource"
    ])
      expect(source).toContain(`>${fact}<`);
    expect(source).toContain('role="alert"');
    expect(source).toContain('aria-live="assertive"');
    expect(source).toContain('label="Retry package launch"');
    expect(source).toMatch(/The prior exact\s+resource remains active/);
    expect(source).toContain('label="New game"');
    expect(source).toContain('label="Retry presentation"');
    expect(source).toContain('data-testid="micro-retry-presentation"');
    expect(source).toMatch(
      /authoritative snapshot\s+and transcript remain unchanged/
    );
    expect(source).toMatch(/The prior\s+projection remains selected/);
  });
});

describe("Micro Tactics exact record UI seam", () => {
  test("accepts a bounded composite route identity through the shared parser", () => {
    expect(
      parsePlayRecordRouteQuery({
        recordKind: "replay",
        recordId: "micro-tactics.local_01"
      })
    ).toEqual({
      identity: { kind: "replay", id: "micro-tactics.local_01" },
      error: null
    });
  });

  test("strictly verifies before restore and stores the exact activated descriptor", async () => {
    const source = await microPlaySource();
    const inspect = source.indexOf(
      "await records.open(recordRoute.identity, {"
    );
    const activate = source.indexOf(
      "await records.activateAndOpen(recordRoute.identity, {"
    );

    expect(inspect).toBeGreaterThan(-1);
    expect(activate).toBeGreaterThan(inspect);
    expect(source).toContain('inspected.record.gameId !== "micro-tactics"');
    expect(source).toContain('opened.record.gameId !== "micro-tactics"');
    expect(source).toContain("expectedDescriptor = opened.descriptor");
    expect(source).toContain("launcher.launch(target, expectedDescriptor)");
    expect(source).toContain('gameId: "micro-tactics"');
    expect(source).toContain("transcript: transcript as ReplayTranscript");
    expect(source).toContain("descriptor\n    });");
    expect(source).toContain('data-testid="micro-tactics-save"');
    expect(source).toContain('data-testid="micro-tactics-store-replay"');
    expect(source).toContain('data-testid="micro-resource-select"');
  });
});
