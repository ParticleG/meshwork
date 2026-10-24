import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { findFirstPartyPlayRoute } from "../src/platform/play-routes";

const recordComponentPaths = [
  "../src/features/records/SessionRecordLibraryView.vue",
  "../src/features/records/SessionRecordDetailView.vue",
  "../src/features/records/components/DeleteRecordPanel.vue",
  "../src/features/records/components/RecordOperationStatus.vue",
  "../src/features/records/components/RecordSummaryFacts.vue"
] as const;

async function recordComponentSources(): Promise<readonly string[]> {
  return Promise.all(
    recordComponentPaths.map(path =>
      readFile(new URL(path, import.meta.url), "utf8")
    )
  );
}

describe("session record UI accessibility contract", () => {
  test("uses named headings, controls, explicit status text, and live regions", async () => {
    const [library, detail, deletion, status, facts] =
      await recordComponentSources();

    expect(library).toContain('aria-labelledby="records-title"');
    expect(library).toContain('id="saves-heading"');
    expect(library).toContain('id="replays-heading"');
    expect(library).toContain('aria-live="polite"');
    expect(library).toContain("Offline mode");
    expect(library).toContain("'Retry verification'");
    expect(detail).toContain('aria-labelledby="record-detail-title"');
    expect(detail).toContain('aria-label="Breadcrumb"');
    expect(detail).toContain('label="Retry strict verification"');
    expect(detail).toContain('v-if="library.selectedCanPlay.value"');
    expect(status).toContain('role="alert"');
    expect(status).toContain('aria-live="assertive"');
    expect(status).toContain('role="status"');
    expect(status).toContain(
      "Action: {{ status.action }} · Code: {{ status.code }}"
    );
    expect(deletion).toContain(
      "A save and replay with the same ID are different owners"
    );
    expect(deletion).toContain("release its exact package pins");
    expect(deletion).toContain('label="Cancel deletion"');
    expect(facts).toContain("Exact composite owner");
    expect(facts).toContain("Exact lock digest");
  });

  test("carries both composite identity fields through a fixed detail query", async () => {
    const library = await readFile(
      new URL(
        "../src/features/records/SessionRecordLibraryView.vue",
        import.meta.url
      ),
      "utf8"
    );
    const detailPage = await readFile(
      new URL("../src/pages/index/records/view.vue", import.meta.url),
      "utf8"
    );
    const controller = await readFile(
      new URL(
        "../src/features/records/useSessionRecordLibrary.ts",
        import.meta.url
      ),
      "utf8"
    );

    expect(library).toContain("sessionRecordDetailRoute(item.identity)");
    expect(controller).toContain(
      "`/records/view?kind=${encodeURIComponent(identity.kind)}&id=${encodeURIComponent(identity.id)}`"
    );
    expect(detailPage).toContain("route.query.kind");
    expect(detailPage).toContain("route.query.id");
    expect(detailPage).toContain(':kind="kind"');
    expect(detailPage).toContain(':record-id="recordId"');
    expect(controller).not.toMatch(/\/records\/view\?id=\$\{/);
  });

  test("strictly reopens on route visits and uses only allowlisted play paths", async () => {
    const detail = await readFile(
      new URL(
        "../src/features/records/SessionRecordDetailView.vue",
        import.meta.url
      ),
      "utf8"
    );
    const controller = await readFile(
      new URL(
        "../src/features/records/useSessionRecordLibrary.ts",
        import.meta.url
      ),
      "utf8"
    );

    expect(detail).toContain("await library.selectRecord(identity)");
    expect(detail).toContain("[props.kind, props.recordId]");
    expect(detail).toContain("{ immediate: true }");
    expect(findFirstPartyPlayRoute("disk-flipping")).toBe(
      "/play/disk-flipping"
    );
    expect(findFirstPartyPlayRoute("falling-blocks")).toBe(
      "/play/falling-blocks"
    );
    expect(findFirstPartyPlayRoute("micro-tactics")).toBe(
      "/play/micro-tactics"
    );
    expect(findFirstPartyPlayRoute("unregistered-game")).toBeUndefined();
    expect(controller).toContain(
      "recordKind=${encodeURIComponent(record.kind)}"
    );
    expect(controller).toContain("recordId=${encodeURIComponent(record.id)}");
    expect(controller).not.toContain("fetch(");
  });
});

describe("hostile record rendering boundary", () => {
  test("keeps record-facing components free of executable markup and URL sinks", async () => {
    const sources = await recordComponentSources();

    for (const source of sources) {
      expect(source).not.toMatch(/\bv-html\b/);
      expect(source).not.toMatch(/\bv-text\b/);
      expect(source).not.toMatch(
        /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/
      );
      expect(source).not.toMatch(/\s:?(?:href|src|style)\s*=/);
      expect(source).not.toMatch(/javascript:/i);
      expect(source).not.toMatch(/<iframe|<object|<embed/i);
    }
  });

  test("adds one fixed Records destination to the shell navigation", async () => {
    const shell = await readFile(
      new URL("../src/pages/index.vue", import.meta.url),
      "utf8"
    );

    expect(shell).toContain(
      '{ label: "Records", icon: "save", to: "/records" }'
    );
  });
});
