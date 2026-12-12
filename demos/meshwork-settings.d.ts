/**
 * Supplied by the Meshwork host for each importing package: `get()` returns
 * that package's own current settings, deep-frozen. Never a dependency.
 */
declare module "meshwork:settings" {
  export function get(): Readonly<Record<string, unknown>>;
}
