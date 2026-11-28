import {
  NMESH_SETTING_CATEGORIES,
  type NmeshSettingCategory,
  type NmeshSettingSpec,
  type ValidatedNmeshPackage
} from "@meshwork/package-format";
import { coordinate } from "../../runtime/engine/protocol";

/** Editors the platform provides itself; the settings view maps each id to its component. */
export type SpecialEditorId = "input-bindings";
export type SpecialEditor = {
  readonly id: SpecialEditorId;
  readonly category: NmeshSettingCategory;
};

/**
 * Platform editors, shown in their category before the package settings. A
 * new special editor adds an entry here and its component to the view.
 */
export const SPECIAL_EDITORS: readonly SpecialEditor[] = [
  { id: "input-bindings", category: "controls" }
];

export type SettingEntry = {
  readonly key: string;
  readonly spec: NmeshSettingSpec;
};
/** The settings one package declares in a category, in declaration order. */
export type PackageSettings = {
  readonly pkg: ValidatedNmeshPackage;
  readonly coordinate: string;
  readonly settings: readonly SettingEntry[];
};
export type SettingsTab = {
  readonly category: NmeshSettingCategory;
  readonly special: readonly SpecialEditorId[];
  readonly packages: readonly PackageSettings[];
};

/**
 * The categories that have content, in preset order. Within a category the
 * root application comes first, then its dependencies in graph order.
 */
export function settingsTabs(
  graph: readonly ValidatedNmeshPackage[],
  root: string,
  special: readonly SpecialEditor[] = SPECIAL_EDITORS
): SettingsTab[] {
  const packages = [
    ...graph.filter(pkg => pkg.manifest.package.id === root),
    ...graph.filter(pkg => pkg.manifest.package.id !== root)
  ];
  return NMESH_SETTING_CATEGORIES.flatMap(category => {
    const editors = special
      .filter(editor => editor.category === category)
      .map(editor => editor.id);
    const groups = packages.flatMap(pkg => {
      const settings = Object.entries(pkg.manifest.settings ?? {})
        .filter(([, spec]) => spec.category === category)
        .map(([key, spec]) => ({ key, spec }));
      const { id, version } = pkg.manifest.package;
      return settings.length > 0
        ? [{ pkg, coordinate: coordinate(id, version), settings }]
        : [];
    });
    return editors.length > 0 || groups.length > 0
      ? [{ category, special: editors, packages: groups }]
      : [];
  });
}
