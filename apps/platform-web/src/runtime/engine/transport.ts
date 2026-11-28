import type { JsonValue } from "@meshwork/core";
import type { ValidatedNmeshPackage } from "@meshwork/package-format";
import { moduleType } from "./module-graph";
import {
  coordinate,
  encodeGuestArguments,
  encodeGuestValue,
  GUEST_BOOT_TIMEOUT_MS,
  GUEST_CALL_TIMEOUT_MS,
  type EnginePackage,
  type Guest,
  type GuestOperation,
  type GuestRequest,
  type GuestResponse,
  type GuestSettingsSnapshot
} from "./protocol";

const MAX_PACKAGES = 64;
const MAX_MODULES = 512;
const MAX_MODULE_BYTES = 1024 * 1024;
const MAX_GRAPH_BYTES = 16 * MAX_MODULE_BYTES;
const MAX_PENDING_CALLS = 16;

function packageModules(
  graph: readonly ValidatedNmeshPackage[]
): readonly EnginePackage[] {
  if (graph.length > MAX_PACKAGES)
    throw new RangeError("Guest graph exceeds the package limit");
  let moduleCount = 0;
  let graphBytes = 0;
  return graph.map(({ manifest, entries }) => {
    const modules: EnginePackage["entries"][number][] = [];
    for (const [path, bytes] of Object.entries(entries)) {
      if (!moduleType(path)) continue;
      if (!Object.hasOwn(manifest.files, path))
        throw new Error(`Undeclared guest module: ${path}`);
      if (bytes.byteLength > MAX_MODULE_BYTES)
        throw new RangeError(`Guest module exceeds the byte limit: ${path}`);
      if (
        ++moduleCount > MAX_MODULES ||
        (graphBytes += bytes.byteLength) > MAX_GRAPH_BYTES
      ) {
        throw new RangeError("Guest graph exceeds the module budget");
      }
      // Structured clone copies a view's full backing buffer. Never send unrelated archive bytes.
      const fullBuffer =
        bytes.buffer instanceof ArrayBuffer &&
        bytes.byteLength === bytes.buffer.byteLength;
      modules.push([
        path,
        fullBuffer ? (bytes as Uint8Array<ArrayBuffer>) : new Uint8Array(bytes)
      ]);
    }
    const { package: identity, entry, dependencies } = manifest;
    return {
      manifest: { package: identity, entry, dependencies },
      entries: modules
    };
  });
}

interface PendingRequest {
  readonly resolve: (value: JsonValue) => void;
  readonly reject: (reason: Error) => void;
  readonly cancelTimer: () => void;
}

export async function createGuestClient(
  graph: readonly ValidatedNmeshPackage[],
  root: ValidatedNmeshPackage,
  settings: GuestSettingsSnapshot,
  createWorker: () => Worker
): Promise<Guest> {
  const { id, version, kind } = root.manifest.package;
  const rootKey = coordinate(id, version);
  if (
    kind !== "application" ||
    !graph.some(
      pkg =>
        pkg.manifest.package.id === id &&
        pkg.manifest.package.version === version &&
        pkg.packageDigest === root.packageDigest
    )
  ) {
    throw new Error("Guest root must be an application in the resolved graph");
  }
  const packages = packageModules(graph);
  const encodedSettings = encodeGuestValue(settings);
  const worker = createWorker();
  const pending = new Map<number, PendingRequest>();
  let nextId = 0;
  let closed: Error | undefined;

  function stop(reason: Error): void {
    if (closed) return;
    closed = reason;
    worker.terminate();
    for (const { cancelTimer, reject } of pending.values()) {
      cancelTimer();
      reject(reason);
    }
    pending.clear();
  }

  worker.addEventListener("message", (event: MessageEvent<GuestResponse>) => {
    const reply = event.data;
    const request = pending.get(reply.id);
    if (!request) return;
    if (!reply.ok) {
      stop(new Error(reply.message));
      return;
    }
    pending.delete(reply.id);
    request.cancelTimer();
    request.resolve(reply.value);
  });
  worker.addEventListener("error", event => {
    event.preventDefault();
    stop(new Error("Guest worker failed"));
  });
  worker.addEventListener("messageerror", () =>
    stop(new Error("Guest worker returned an invalid message"))
  );

  async function request(
    message: GuestRequest,
    timeout: number,
    transfer: Transferable[] = []
  ): Promise<JsonValue> {
    if (closed) throw closed;
    if (pending.size >= MAX_PENDING_CALLS)
      throw new Error("Too many pending guest calls");
    const { promise, resolve, reject } = Promise.withResolvers<JsonValue>();
    const timer = setTimeout(() => {
      stop(
        new Error(
          message.kind === "start"
            ? "Guest startup timed out"
            : `Guest ${message.operation} timed out`
        )
      );
    }, timeout);
    pending.set(message.id, {
      resolve,
      reject,
      cancelTimer: () => clearTimeout(timer)
    });
    try {
      worker.postMessage(message, transfer);
    } catch (error) {
      stop(
        error instanceof Error
          ? error
          : new Error("Guest worker message could not be sent")
      );
    }
    return promise;
  }

  async function call(
    operation: GuestOperation,
    args: readonly JsonValue[],
    changes?: JsonValue
  ): Promise<JsonValue> {
    if (closed) throw closed;
    const bytes = encodeGuestArguments(args);
    const encoded =
      changes === undefined ? undefined : encodeGuestValue(changes);
    return request(
      {
        id: ++nextId,
        kind: "call",
        operation,
        args: bytes,
        ...(encoded ? { changes: encoded } : {})
      },
      GUEST_CALL_TIMEOUT_MS,
      encoded ? [bytes.buffer, encoded.buffer] : [bytes.buffer]
    );
  }

  await request(
    {
      id: ++nextId,
      kind: "start",
      packages,
      root: rootKey,
      settings: encodedSettings
    },
    GUEST_BOOT_TIMEOUT_MS,
    [encodedSettings.buffer]
  );
  return {
    initial: seed => call("initial", [seed]),
    update: (state, input) =>
      call(
        "update",
        [state, input],
        input.type === "settings" ? input.changes : undefined
      ),
    view: state => call("view", [state]),
    close: () => stop(new Error("Guest is closed"))
  };
}
