// Each application maps its own public nmesh import aliases to author sources for type checking.
for await (const config of new Bun.Glob("demos/*/tsconfig.json").scan(".")) {
  const child = Bun.spawn(
    ["bun", "x", "--no-install", "tsc", "--noEmit", "-p", config],
    { stdout: "inherit", stderr: "inherit" }
  );
  const code = await child.exited;
  if (code !== 0) process.exit(code);
}
export {};
