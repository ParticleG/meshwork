import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const componentPaths = [
  "../src/features/library/PackageLibraryView.vue",
  "../src/features/library/PackageDetailView.vue",
  "../src/features/library/HomePackageActions.vue",
  "../src/features/play/MicroTacticsPlayView.vue",
  "../src/features/library/components/DeletePackagePanel.vue",
  "../src/features/library/components/DigestText.vue",
  "../src/features/library/components/OperationStatus.vue",
  "../src/features/library/components/PackageActions.vue",
  "../src/features/library/components/PackageFacts.vue",
  "../src/features/installer/PackageInstallView.vue",
  "../src/features/installer/PackageInstallReview.vue"
] as const;

async function componentSources(): Promise<readonly string[]> {
  return Promise.all(
    componentPaths.map(path => readFile(new URL(path, import.meta.url), "utf8"))
  );
}

describe("package UI accessibility contract", () => {
  test("provides named controls and assertive or polite live status regions", async () => {
    const status = await readFile(
      new URL(
        "../src/features/library/components/OperationStatus.vue",
        import.meta.url
      ),
      "utf8"
    );
    const library = await readFile(
      new URL(
        "../src/features/library/PackageLibraryView.vue",
        import.meta.url
      ),
      "utf8"
    );
    const installer = await readFile(
      new URL(
        "../src/features/installer/PackageInstallView.vue",
        import.meta.url
      ),
      "utf8"
    );
    const deletion = await readFile(
      new URL(
        "../src/features/library/components/DeletePackagePanel.vue",
        import.meta.url
      ),
      "utf8"
    );

    expect(status).toContain('role="alert"');
    expect(status).toContain('aria-live="assertive"');
    expect(status).toContain('role="status"');
    expect(status).toContain('aria-live="polite"');
    expect(status).toContain(
      "Stage: {{ status.stage }} · Code: {{ status.code }}"
    );
    expect(library).toContain(
      'aria-label="Filter installed packages by title, coordinate, or digest"'
    );
    expect(installer).toContain('aria-label="Choose local .nmesh archive"');
    expect(installer).toContain('label="Confirm installation"');
    expect(installer).toContain('label="Cancel and remove staged package"');
    expect(deletion).toContain(
      'label="I understand that forced deletion affects the listed active game, save, or replay references"'
    );
    expect(deletion).toContain('label="Delete exact package"');
  });

  test("offers five named verified launches and static play dispatch", async () => {
    const home = await readFile(
      new URL(
        "../src/features/library/HomePackageActions.vue",
        import.meta.url
      ),
      "utf8"
    );
    const playRoute = await readFile(
      new URL("../src/pages/index/play/[gameId].vue", import.meta.url),
      "utf8"
    );

    expect(home).toContain('label="Verify and launch Disk Flipping"');
    expect(home).toContain('label="Verify and launch Falling Blocks"');
    expect(home).toContain('label="Verify and launch Micro Tactics"');
    expect(home).toContain('label="Verify and launch Match Three"');
    expect(home).toContain('label="Verify and launch Capsule Virus"');
    expect(home).toContain('class="meshwork-game-grid"');
    expect(home).toContain("grid-template-columns: repeat(5");
    expect(home.match(/:loading="launchingGameId ===/g)).toHaveLength(5);
    expect(home).toContain("launchingGameId !== null");
    expect(playRoute).toContain(
      'import MicroTacticsPlayView from "../../../features/play/MicroTacticsPlayView.vue"'
    );
    expect(playRoute).toContain("component: MicroTacticsPlayView");
    expect(playRoute).toContain("component: MatchThreePlayView");
    expect(playRoute).toContain("component: CapsuleVirusPlayView");
    expect(playRoute).not.toMatch(
      /import\s*\(\s*[^)]*(?:micro-tactics|match-three|capsule-virus)/i
    );
  });

  test("uses a fixed named detail route while carrying both validated digest params", async () => {
    const library = await readFile(
      new URL(
        "../src/features/library/PackageLibraryView.vue",
        import.meta.url
      ),
      "utf8"
    );
    const detailPage = await readFile(
      new URL(
        "../src/pages/index/library/[packageDigest].vue",
        import.meta.url
      ),
      "utf8"
    );

    expect(library).toContain("name: '//library/[packageDigest]'");
    expect(library).toContain("params: { packageDigest: item.packageDigest }");
    expect(library).toContain("query: { archiveDigest: item.archiveDigest }");
    expect(library).not.toMatch(/`\/library\/\$\{/);
    expect(detailPage).toContain("route.query.archiveDigest");
    expect(detailPage).toContain(':archive-digest="archiveDigest"');
  });
});

describe("package-controlled rendering boundary", () => {
  test("keeps every package-facing component free of HTML, style, source, and href sinks", async () => {
    const sources = await componentSources();

    for (const source of sources) {
      expect(source).not.toMatch(/\bv-html\b/);
      expect(source).not.toMatch(/\bv-text\b/);
      expect(source).not.toMatch(
        /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/
      );
      expect(source).not.toMatch(/\s:?(?:href|src|style)\s*=/);
      expect(source).not.toMatch(/javascript:/i);
    }
  });
});
