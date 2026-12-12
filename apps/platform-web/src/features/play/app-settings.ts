import {
  readAppSettings,
  writeAppSettings,
  type AppSettings
} from "../../runtime/platform";

let pending: Promise<unknown> = Promise.resolve();

/**
 * Rewrites one application's stored settings from the latest stored copy, one
 * update at a time, so storing input bindings never drops setting values and
 * the reverse.
 */
export function updateAppSettings(
  application: string,
  update: (current: AppSettings) => AppSettings
): Promise<void> {
  const result = pending.then(async () => {
    const current = (await readAppSettings(application)) ?? {
      application,
      values: {}
    };
    await writeAppSettings(update(current));
  });
  pending = result.catch(() => undefined);
  return result;
}
