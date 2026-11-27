import { ModuleGraph } from "./module-graph";
import type { GuestProgram, GuestRequest, GuestResponse } from "./protocol";
import { JavaScriptModules } from "./quickjs";
import { WasmModules } from "./wasm";

let started = false;
let javascript: JavaScriptModules | undefined;
let program: GuestProgram | undefined;

async function dispatch(request: GuestRequest): Promise<void> {
  let response: GuestResponse;
  try {
    if (request.kind === "start") {
      if (started) throw new Error("Guest worker already started");
      started = true;
      const graph = new ModuleGraph(request.packages, request.root);
      const wasm = new WasmModules(graph, (file, name, signature) => {
        if (!javascript) throw new Error("Missing guest JavaScript runtime");
        return javascript.link(file, name, signature);
      });
      for (const file of graph.files.values()) {
        if (file.type !== "js") continue;
        javascript = await JavaScriptModules.create(graph, wasm);
        break;
      }
      if (graph.root.type === "wasm") program = wasm.program(graph.root);
      else if (javascript && graph.root.type === "js")
        program = javascript.program(graph.root);
      else throw new Error("Unsupported guest application entry");
      response = { id: request.id, ok: true, value: null };
    } else {
      if (!program) throw new Error("Guest worker has not started");
      javascript?.beginCall();
      const value = program.call(request.operation, request.args);
      response = { id: request.id, ok: true, value };
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message.slice(0, 1_024)
        : "Guest worker failed";
    response = { id: request.id, ok: false, message };
  }
  globalThis.postMessage(response);
}

globalThis.addEventListener("message", (event: MessageEvent<GuestRequest>) => {
  void dispatch(event.data);
});
