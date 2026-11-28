import { expect, test } from "bun:test";
import type { JsonValue } from "@meshwork/core";
import { packNmesh, validateNmeshArchive } from "@meshwork/package-format";
import { createBroker } from "../src/runtime/capabilities";

async function application(network: string[], userData: boolean) {
  const { bytes } = await packNmesh({
    manifest: {
      formatVersion: 2,
      package: {
        id: "@example/permissions",
        kind: "application",
        version: "1.0.0"
      },
      abi: 2,
      entry: "main.js",
      dependencies: {},
      permissions: { network, userData }
    },
    files: {
      "main.js": new TextEncoder().encode("export const initial = () => null;")
    }
  });
  return (await validateNmeshArchive(bytes)).manifest;
}

test("network and user data require both declaration and consent; redirects cannot expand either grant", async () => {
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      requests++;
      if (new URL(request.url).pathname === "/redirect")
        return Response.redirect(new URL("/unexpected", request.url));
      return Response.json(await request.json());
    }
  });
  const values = new Map<string, JsonValue>();
  const storage = {
    async readUser(ns: string, key: string) {
      return values.get(`${ns}:${key}`) ?? null;
    },
    async writeUser(ns: string, key: string, v: JsonValue) {
      values.set(`${ns}:${key}`, v);
    }
  };
  try {
    const origin = server.url.origin;
    const app = await application([origin], true);
    const declared = { network: [origin], userData: true };
    const none = { network: [], userData: false };
    const signal = new AbortController().signal;
    const post = {
      kind: "network",
      id: "send",
      url: `${origin}/message`,
      method: "POST",
      value: { message: "hello" }
    } as const;
    const put = {
      kind: "userData.set",
      id: "write",
      key: "score",
      value: 42
    } as const;
    for (const broker of [
      createBroker(app, none, "A", storage, signal),
      createBroker(await application([], false), declared, "A", storage, signal)
    ]) {
      expect(await broker(post)).toEqual({
        ok: false,
        error: "Network permission denied"
      });
      expect(await broker(put)).toEqual({
        ok: false,
        error: "User data permission denied"
      });
    }
    expect(requests).toBe(0);
    expect(values.size).toBe(0);
    const allowed = createBroker(app, declared, "A", storage, signal);
    expect(await allowed(post)).toEqual({
      ok: true,
      data: { message: "hello" }
    });
    expect(await allowed({ ...post, url: `${origin}/redirect` })).toMatchObject(
      { ok: false }
    );
    expect(requests).toBe(2);
    expect(await allowed(put)).toEqual({ ok: true, data: null });
    const read = { kind: "userData.get", id: "read", key: "score" } as const;
    expect(await allowed(read)).toEqual({ ok: true, data: 42 });
    expect(
      await createBroker(app, declared, "B", storage, signal)(read)
    ).toEqual({ ok: true, data: null });
  } finally {
    await server.stop(true);
  }
});
