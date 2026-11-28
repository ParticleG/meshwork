import type { StoredRecord, ValidatedNmeshPackage } from "../runtime/platform";

export function routeValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function readLaunchSeed(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) return null;
  const seed = Number(value);
  return seed <= 0xffffffff ? seed : null;
}

export function packageDetailsPath(item: ValidatedNmeshPackage): string {
  return `/library/${encodeURIComponent(item.packageDigest)}`;
}

/** The settings page of an application, for one installed version of it. */
export function settingsPath(id: string, version: string): string {
  return `/settings?app=${encodeURIComponent(id)}&version=${encodeURIComponent(version)}`;
}

export function packagePlayTarget(item: ValidatedNmeshPackage) {
  const { id, version } = item.manifest.package;
  return {
    name: "//play/[gameId]" as const,
    params: { gameId: id },
    query: { version }
  };
}

export function recordPlayTarget(record: Pick<StoredRecord, "kind" | "id">) {
  return {
    path: record.kind === "replay" ? "/replay" : "/records/view",
    query: { id: record.id }
  };
}
