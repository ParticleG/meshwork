import {
  validateNmeshArchive,
  type NmeshAuthorManifest,
  type NmeshSettings
} from "@meshwork/package-format";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { archiveFilename, catalogRoot } from "./pack-demos";

const repositoryRoot = join(import.meta.dir, "..");
const formatRoot = join(repositoryRoot, "packages/package-format");
const fixtureRoot = join(repositoryRoot, "experiments/external-author-v2");
const outputRoot = join(repositoryRoot, "dist/external-author-v2");
const holdAlias = "@meshwork/hold";
const repeatHold = { id: "@external/repeat-hold", version: "1.0.0" };
const numeric = { id: "@external/probe-math", version: "1.0.0" };
const assets = { id: "@external/probe-assets", version: "1.0.0" };
const template = { id: "@external/probe-template", version: "1.0.0" };

function run(cwd: string, argv: string[]): string {
  const result = Bun.spawnSync(argv, { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0)
    throw new Error(`${argv.join(" ")} failed:\n${result.stderr.toString()}`);
  return result.stdout.toString();
}

async function main(): Promise<void> {
  const externalRoot = await mkdtemp(
    join(tmpdir(), "meshwork-external-author-")
  );
  try {
    const fromCheckout = relative(
      await realpath(repositoryRoot),
      await realpath(externalRoot)
    );
    if (
      !isAbsolute(fromCheckout) &&
      fromCheckout !== ".." &&
      !fromCheckout.startsWith(`..${sep}`)
    )
      throw new Error(
        "The external author workspace must be outside the checkout"
      );
    const candidateTarball = run(externalRoot, [
      "npm",
      "pack",
      formatRoot,
      "--offline",
      "--ignore-scripts",
      "--silent"
    ]).trim();
    const moduleRoot = join(externalRoot, "node_modules");
    const candidate = join(moduleRoot, "@meshwork/package-format");
    await mkdir(candidate, { recursive: true });
    run(externalRoot, [
      "tar",
      "-xzf",
      candidateTarball,
      "--strip-components=1",
      "-C",
      candidate
    ]);
    // Install the already-present runtime dependency as a real copy, not a workspace link.
    const fflate = await realpath(join(formatRoot, "node_modules/fflate"));
    await cp(fflate, join(moduleRoot, "fflate"), { recursive: true });
    const { bin } = await Bun.file(join(candidate, "package.json")).json();
    if (typeof bin?.["meshwork-nmesh"] !== "string")
      throw new Error("Packed package does not expose the meshwork-nmesh CLI");
    const cli = join(candidate, bin["meshwork-nmesh"]);
    const archives: string[] = [];

    async function pack(
      name: string,
      descriptor: NmeshAuthorManifest,
      files: Readonly<Record<string, Uint8Array>>
    ): Promise<void> {
      const source = join(externalRoot, "author", name);
      await mkdir(source, { recursive: true });
      await writeFile(join(source, "nmesh.json"), JSON.stringify(descriptor));
      for (const [path, bytes] of Object.entries(files)) {
        const destination = join(source, path);
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, bytes);
      }
      const filename = `${name}.nmesh`;
      const archive = join(externalRoot, filename);
      run(externalRoot, [
        "node",
        cli,
        "pack",
        source,
        "--output",
        archive,
        "--json"
      ]);
      run(externalRoot, ["node", cli, "validate", archive, "--json"]);
      archives.push(filename);
    }

    // (module (func (export "add") (param i32 i32) (result i32)
    //   local.get 0 local.get 1 i32.add))
    const hex = await readFile(join(fixtureRoot, "numeric.wasm.hex"), "utf8");
    await pack(
      "probe-math",
      {
        formatVersion: 2,
        package: { ...numeric, kind: "lib" },
        entry: "main.wasm",
        dependencies: {}
      },
      { "main.wasm": Buffer.from(hex.replace(/\s/g, ""), "hex") }
    );
    await pack(
      "probe-assets",
      {
        formatVersion: 2,
        package: { ...assets, kind: "assets" },
        entry: "data.json",
        dependencies: {}
      },
      { "data.json": await readFile(join(fixtureRoot, "theme.json")) }
    );
    await pack(
      "probe-template",
      {
        formatVersion: 2,
        package: { ...template, kind: "template" },
        entry: "main.js",
        dependencies: { "@probe/assets": assets }
      },
      { "main.js": await readFile(join(fixtureRoot, "template.js")) }
    );
    // Settings cover every type; the portrait image and the binary payload
    // are this package's own default files.
    const probeSettings: NmeshSettings = await Bun.file(
      join(fixtureRoot, "probe-settings.json")
    ).json();
    const portrait = await readFile(
      join(fixtureRoot, "portrait.png.hex"),
      "utf8"
    );
    await pack(
      "compose-probe",
      {
        formatVersion: 2,
        package: {
          id: "@external/compose-probe",
          version: "1.0.0",
          kind: "application",
          title: "External composition probe"
        },
        abi: 2,
        entry: "main.js",
        dependencies: { "@probe/math": numeric, "@probe/template": template },
        permissions: { network: ["http://127.0.0.1:7687"], userData: true },
        settings: probeSettings
      },
      {
        "main.js": await readFile(join(fixtureRoot, "probe.js")),
        // A 16×16 RGB PNG: a teal disc with a light ring on a dark square.
        "portrait.png": Buffer.from(portrait.replace(/\s/g, ""), "hex"),
        "payload.json": await readFile(join(fixtureRoot, "payload.json"))
      }
    );
    await pack(
      "repeat-hold",
      {
        formatVersion: 2,
        package: { ...repeatHold, kind: "lib" },
        entry: "main.js",
        dependencies: {}
      },
      { "main.js": await readFile(join(fixtureRoot, "repeat-hold.js")) }
    );

    const firstPartyName = archiveFilename(
      "@meshwork/game-falling-blocks",
      "3.0.0"
    );
    const firstParty = await validateNmeshArchive(
      await readFile(join(catalogRoot, firstPartyName))
    );
    // The repackaged application keeps its runtime interface and settings.
    const { files, ...author } = firstParty.manifest;
    if (
      author.package.kind !== "application" ||
      author.abi !== 2 ||
      !author.dependencies[holdAlias]
    )
      throw new Error(
        `Expected a first-party interface 2 application declaring ${holdAlias}`
      );
    const payload: Record<string, Uint8Array> = Object.create(null);
    for (const name of Object.keys(files))
      payload[name] = firstParty.entries[name]!;
    const baseline = {
      ...author,
      package: {
        ...author.package,
        id: "@external/falling-blocks",
        version: "1.0.0"
      }
    };
    await pack("hold-baseline", baseline, payload);
    await pack(
      "hold-repeat",
      {
        ...baseline,
        package: { ...baseline.package, version: "1.1.0" },
        dependencies: { ...baseline.dependencies, [holdAlias]: repeatHold }
      },
      payload
    );

    await mkdir(outputRoot, { recursive: true });
    for (const filename of archives)
      await copyFile(join(externalRoot, filename), join(outputRoot, filename));
    console.log(
      `Packed ${archives.length} external author archives in ${outputRoot}`
    );
    console.log(`First-party dependencies: ${catalogRoot}`);
  } finally {
    await rm(externalRoot, { recursive: true, force: true });
  }
}

await main();
