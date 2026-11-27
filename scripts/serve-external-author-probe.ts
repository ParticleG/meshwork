const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 7687,
  routes: {
    "/probe.json": Response.json(
      { message: "loopback-ok" },
      { headers: { "Access-Control-Allow-Origin": "*" } }
    )
  },
  fetch() {
    return new Response("Not found", { status: 404 });
  }
});

console.log(`External author probe: ${new URL("/probe.json", server.url)}`);
