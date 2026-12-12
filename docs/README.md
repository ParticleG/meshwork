# Meshwork v2

Meshwork is an offline package host. The browser installs archives; it never installs an npm dependency on behalf of a guest. A game is not a web route, Vue component, platform approval table entry, or native callback. All five demos have the same authority and use the same loader as an imported application. No registry, account, remote deployment or cloud service is required.

## Repository and distribution

- `demos/`: real author projects. Each `nmesh.json` describes one independently distributable unit. TypeScript is an authoring language, compiled to an ES module before packing. The browser receives no TypeScript sources from the platform bundle.
- `packages/package-format`: archive validation, reproducible packing, exact dependency resolution and the public `meshwork-nmesh` CLI. See the [format reference](../packages/package-format/README.md).
- `packages/core`: optional pure simulation, topology, seeded randomness, grid and scheduler helpers. Authors may compile these into their games. They are not an ambient host API.
- `apps/platform-web/src/runtime`: package catalog, storage, VM client, permission broker and session driver. The UI only consumes validated scenes and sends semantic inputs.

`bun run build` packs the example catalog separately from the shell. Distribute the resulting `.nmesh` files from `apps/platform-web/public/assets/catalog/`. For an update, install an archive at a **new version**; overwriting an installed coordinate with different content is an error. Authoring or installing changes to applications does not require a new platform build. Select dependencies and application files together for an atomic local import, or install dependencies first.

## Package graph

The four kinds are `application`, `lib`, `assets` and `template`. Applications are launch roots. A template can be imported and extended, or unpacked and edited. Each dependency **key** is a module import name, mapped to an exact `{ id, version }` coordinate. An author may change a dependency implementation without changing an import site. Dependencies declare their own dependencies. Cycles, missing imports and ambiguous coordinates are not a precedence system. Launch resolves the reachable graph and pins its logical package digests. A digest establishes content identity, not provenance.

```json
{
  "formatVersion": 2,
  "abi": 2,
  "package": {
    "id": "@example/counter",
    "version": "1.0.0",
    "kind": "application",
    "title": "Counter"
  },
  "entry": "main.js",
  "dependencies": {},
  "permissions": { "network": [], "userData": false },
  "settings": {
    "stepSize": {
      "type": "integer",
      "label": "Step size",
      "category": "gameplay",
      "live": true,
      "minimum": 1,
      "maximum": 10,
      "default": 1
    }
  }
}
```

Its `main.js` can be as small as:

```js
import { get } from "meshwork:settings";

export function initial() {
  return 0;
}
export function update(state, input) {
  return input.type === "press" && input.id === "increment"
    ? state + get().stepSize
    : state;
}
export function view(state) {
  return {
    width: 1,
    height: 1,
    status: `Count: ${state}`,
    cells: [{ x: 0, y: 0, text: String(state) }],
    actions: [
      {
        id: "increment",
        label: "Add",
        bindings: [
          [{ device: "key", code: "Space" }],
          [{ device: "pad", button: 0 }]
        ]
      }
    ]
  };
}
```

Applications declare the runtime interface they target with `abi`. This platform runs interface 2 only. An application without `abi`, or with another value, stays installed and listed but does not launch, and its records do not open.

## Execution and capabilities

JavaScript modules run in QuickJS inside a disposable worker, not the window or the worker's native JavaScript realm. WebAssembly runs inside the worker with checked imports and bounded memory. A worker is a scheduling and termination boundary; it is **not** what prevents a JS module from accessing the browser. No guest receives a DOM node, filesystem, IndexedDB handle, `fetch`, network credentials or host evaluation function. A lib executes with its importing application's authority. Review the whole graph before granting capabilities.

`initial(seed, settings)`, `update(state, input)` and `view(state)` exchange bounded JSON. `settings` is the application's own resolved settings object. Keep authoritative state, including RNG and scheduler state, in the returned data. `view` should be a pure projection. For portable reproducibility, do not use wall time or ambient randomness; derive time from the `at` field every input carries. A Wasm application exports `memory`, `alloc(len)` and the three application functions. Each function receives `(ptr, len)` for a UTF-8 JSON argument array (`[seed,settings]`, `[state,input]`, or `[state]`) and returns an `i64` encoding the result pointer in the high 32 bits and byte length in the low 32 bits. Numeric Wasm library exports may be imported by other packages. No WASI environment is attached.

Guest modules use synchronous ES module evaluation. A call exchanges at most 1 MiB of JSON (depth 64, 100,000 items). The worker enforces a JS interrupt and the host terminates a stalled worker independently. Wasm memory must specify a maximum: at most 128 non-shared 64 KiB pages per module. Numeric imports can resolve declared library functions in either language; JSON data is not a callable import. See [`runtime/engine`](../apps/platform-web/src/runtime/engine) for the checked binary interface and graph-wide limits.

For static hosting, preserve the header split in [`production-server.ts`](../apps/platform-web/scripts/production-server.ts): only the guest worker script gets `'wasm-unsafe-eval'`; the document never gets `'unsafe-eval'`. Use a secure context (HTTPS or loopback) for service workers. Distribute the whole generated shell, including its matching `sw.js` and the VM chunks, for offline operation.

Meshwork checks for web app updates at startup and when you return to it. When an update is ready, choose **Update and reload** in the header or in the badged session menu during immersive play. Save any game in progress first. The update replaces the app shell, not your installed packages, records, settings, or input profiles. If upgrading from a version without this prompt, reopen or reload the page once while online.

For Vercel, use the repository root as the project root. [`vercel.ts`](../vercel.ts) builds the static SPA and uses the same document and guest worker policies as the local production server. Run `vercel deploy --environment=preview` against an existing Vercel project with a prior deployment: Vercel treats the first deployment to a new project as Production even if Preview is requested. No Vercel Functions or GitHub Pages changes are required.

| Host capability | Application contract                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input           | Every input carries `at`, a non-decreasing integer of active session milliseconds that stops while the page is hidden. Actions arrive as `{type:"press",id,at}` and `{type:"release",id,at}`; board cells as `{type:"cell",x,y,at}`. Declare each action's default `bindings` (chords of 1–4 controls). Users rebind them per application; see [Settings and controls](#settings-and-controls). |
| Rendering       | Return `width`, `height`, `cells`, `actions` and `status`. Cells support safe text, color, accessibility labels, pinned image resources, image settings (`{package,setting}`) and stable keys. `fromX`/`fromY` plus bounded frame sequences animate across cells.                                                                                                                               |
| Scheduling      | Set `wakeMs` in the scene to request one `{type:"tick",at}` once active time reaches the producing input's `at` plus `wakeMs`. A newer scene replaces the request; omit it to sleep. Compute gravity, repeat and timeouts from `at`, so a late tick catches up instead of drifting.                                                                                                             |
| Settings        | Declare typed `settings` in the manifest. JS packages read their own values with `import { get } from "meshwork:settings"`. Values marked `live` can change during a session; the application then receives `{type:"settings",at,changes}` and `get()` already returns the new values.                                                                                                          |
| Save and replay | The host records seed, exact pins, the initial settings, inputs (including settings changes), external results and state hashes. A Save replays and verifies the prefix, then enables live input. A Replay opens at the initial scene, verifies each recorded transition without issuing external effects, and paces playback by recorded `at`.                                                 |
| Network         | Declare exact HTTPS origins (HTTP loopback for local development), then request user consent at launch. Emit a `network` effect with `id`, `url` and optional `method:"POST"`, `value`. Requests omit credentials and referrers, do not follow redirects and cap request/response sizes. Cross-origin servers must permit CORS.                                                                 |
| User data       | Declare `userData:true` and obtain session consent. Emit `userData.get` or `userData.set`, including a bounded key and JSON value as appropriate. The store is local and namespaced by the pinned application graph, not a site-wide account.                                                                                                                                                   |

An effect result arrives as `{type:"effect",id,value:{ok:true,data}}` or `{type:"effect",id,value:{ok:false,error}}`. Emit effects only on the transition that requests them, then consume the response. Replaying or resuming the recorded prefix does not resend a request or repeat a user-data write. Library permissions do not add to the root's permission declaration. A granted network origin can receive data the app can read; grant only origins and data access you intend to combine.

## Settings and controls

A package declares typed settings in `nmesh.json`: `boolean`, `integer`, `number`, `string`, `choice` (single or multiple values), `json`, `image` and `binary`. Each setting has a label, a category (`gameplay`, `controls`, `display`, `audio`, `accessibility` or `other`), bounds and a default. Image and binary defaults are files of the declaring package. See the [format reference](../packages/package-format/README.md#settings) for the exact rules. Applications, libraries and templates may declare settings; a package only ever reads its own.

Each application has one settings page, reached from the game page and the package details. It groups the settings of the application and every package in its graph into category tabs. Values are stored per application id, so they carry over to new versions while still matching their schema. A game starts with the resolved values; changing a `live` setting during a game is recorded, so Saves and Replays reproduce it. The resolution order is package default, then a reserved platform layer, then the user's value. The platform layer can also lock a key; this build supplies no platform values.

The **Controls** tab edits the input profile of the application: up to four layers with hold, toggle and one-shot switching, chords of up to four controls on any device, and conflict warnings. Supported controls are keyboard keys, gamepad buttons and stick directions, mouse buttons and wheel, on-screen touch controls (several can be held at once), tap, double-tap, two-finger tap, long-press and swipe gestures, device tilt and shake. Tilt and shake require a user gesture to grant motion access on some browsers. The page exports and imports the whole settings document, including the profile, as JSON.

On the game page, select **Play** or **Resume save** to start the session and request browser fullscreen. **Pause** stops the game clock and releases held controls. **Resume** continues the same session without requesting fullscreen again. Replays still start automatically.

Live play uses an immersive stage by default on touch-first devices or when on-screen controls are shown. The session menu controls browser fullscreen and immersive layout separately. Press Back twice within two seconds to leave a game. If the browser exits fullscreen first, that exit counts as the first Back and the layout stays unchanged. Using the menu to exit fullscreen does not trigger the warning.

Translucent controls float over the board; tap or swipe between them to reach the board itself. In **Controls**, choose **Portrait** or **Landscape** to position buttons over the first scene. Each layout is saved separately; live play uses the landscape layout only when its stage is wider than tall. Input profiles use version 2: an older stored profile falls back to defaults, and importing a settings file with an older profile is rejected.

## Finding and replacing a game rule

Open [`demos/falling-blocks/nmesh.json`](../demos/falling-blocks/nmesh.json). The composition is in the manifest, not in platform registration code:

| Author project                                                              | Responsibility                                                                                                                                 |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [`falling-rotation-centers`](../demos/falling-rotation-centers/src/main.ts) | Tetromino geometry in all four orientations around the piece-specific center.                                                                  |
| [`falling-srs-kicks`](../demos/falling-srs-kicks/src/main.ts)               | Ordered SRS displacement candidates for each rotation transition and piece family. The application tries the candidates against its own board. |
| [`falling-preview`](../demos/falling-preview/src/main.ts)                   | Upcoming queue and refill policy; drawing from the queue advances it. Its `previewCount` setting (1–6) is read through `meshwork:settings`.    |
| [`falling-hold`](../demos/falling-hold/src/main.ts)                         | `canHold` allows one exchange per lock. `exchangeHold` returns the held and incoming pieces; an empty slot draws from the queue.               |
| [`autorepeat`](../demos/autorepeat/src/main.ts)                             | Delayed auto-repeat computed from input `at`. Falling Blocks and Capsule Virus pass their own `repeatDelay` and `repeatInterval` settings.     |

The ES module in the packed app still imports `@meshwork/hold`. It does not contain the implementation of that dependency. In an author project, point that alias at a different exact coordinate and distribute a new app version. The host neither knows nor interprets the words “Hold” and “SRS”.

## Reproducing the external author check

1. Run `bun run build`, then `bun scripts/pack-external-author.ts`. The second command packs seven new archives in a temporary author workspace via the public CLI; it does not rebuild the shell. The two `@external/falling-blocks` versions reuse the bytes of the first-party Falling Blocks 3.0.0 application.
2. Run `bun run --cwd apps/platform-web serve:production`. Open the printed loopback URL online once and wait for the service worker to control the page. Switch the browser offline and reload.
3. On the import page, select the `.nmesh` files in `dist/external-author-v2/`. The two `@external/falling-blocks` versions share their application bytes. With `1.0.0`, pressing Hold uses up the exchange until the next lock. With `1.1.0`, the same input immediately exchanges the pieces a second time.
4. Open **External composition probe** without granting any capabilities. Its JS app imports a numeric Wasm library and a template with a transitive JSON asset. The board shows `42`; fetching and local-data actions return a denial. The probe declares one setting of every type; change them on its settings page and the board, colors, image and status follow.
5. Turn off browser offline mode and start `bun scripts/serve-external-author-probe.ts`. Reopen the probe, granting only the loopback origin and local data. Fetch returns `loopback-ok`; write then read returns `{"answer":42}`. The probe does not contact any remote service.
6. To compare Records, make a move in a game and create both record types. Resume the Save and submit a further input. Open the Replay: it starts at the initial board, plays the recorded inputs at their recorded pace and accepts no new game input.

## Optional roadmap

Registry and publishing, portable records, cloud saves, replay sharing and authoritative multiplayer are optional, unscheduled candidates. Their prerequisites and decision rules are in the [roadmap](roadmap.md); none is part of the current contract.

## Compatibility and historical evidence

Format v2 is an intentional break from the declarative v1 approvals, fixed game routes and v1 records. There is no converter or compatibility execution path. Runtime interface 2 replaced the earlier `action` input, `tickMs` and key/button action fields; applications built for interface 1 stay installed but do not launch. Back up an old browser profile before switching if its records still matter to you. Deleting v2 site storage also deletes installed packages, records, settings, input profiles and user data. The original gates, hashes and future planning are archived in [G0–G7 history](history/g7/README.md); they describe the former system, not the current security or authoring contract.
