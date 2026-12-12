import type {
  PlatformSettingsLayer,
  StoredSettingValue
} from "../../runtime/settings";
import type { AppSettings } from "../../runtime/storage";
import { isLocked } from "./setting-values";

/** A change to an application's stored settings, applied to the latest stored document. */
export type SettingsUpdate = (current: AppSettings) => AppSettings;

export function emptyAppSettings(application: string): AppSettings {
  return { application, values: {} };
}

/** The user's stored value, if any; values of other versions may not suit this one. */
export function userValue(
  settings: AppSettings,
  packageId: string,
  key: string
): unknown {
  const values = Object.hasOwn(settings.values, packageId)
    ? settings.values[packageId]
    : undefined;
  return values !== undefined && Object.hasOwn(values, key)
    ? values[key]
    : undefined;
}

export function setUserValue(
  settings: AppSettings,
  packageId: string,
  key: string,
  value: StoredSettingValue
): AppSettings {
  const values = Object.hasOwn(settings.values, packageId)
    ? settings.values[packageId]
    : undefined;
  return {
    ...settings,
    values: { ...settings.values, [packageId]: { ...values, [key]: value } }
  };
}

/** Removes the user's value, so the platform or package default applies again. */
export function removeUserValue(
  settings: AppSettings,
  packageId: string,
  key: string
): AppSettings {
  if (userValue(settings, packageId, key) === undefined) return settings;
  return resetKeys(settings, packageId, name => name !== key);
}

/** Keeps the values of one package that `keep` accepts; an emptied package entry is dropped. */
function resetKeys(
  settings: AppSettings,
  packageId: string,
  keep: (key: string) => boolean
): AppSettings {
  const values = { ...settings.values };
  const kept = Object.fromEntries(
    Object.entries(values[packageId] ?? {}).filter(([key]) => keep(key))
  );
  if (Object.keys(kept).length > 0) values[packageId] = kept;
  else delete values[packageId];
  return { ...settings, values };
}

/** Removes every user value of the given packages except values of locked keys. */
export function resetUserValues(
  settings: AppSettings,
  packageIds: readonly string[],
  locked: PlatformSettingsLayer["locked"]
): AppSettings {
  let next = settings;
  for (const packageId of new Set(packageIds))
    if (Object.hasOwn(next.values, packageId))
      next = resetKeys(next, packageId, key =>
        isLocked(locked, packageId, key)
      );
  return next;
}
