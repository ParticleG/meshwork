import { useI18n } from "vue-i18n";
import type { BindingTarget, InputProfile } from "../../../input/types";
import { describeChord } from "../control-labels";

/** Readable names for the layers, targets and bindings of an input profile. */
export function useBindingText() {
  const { t } = useI18n();

  function layer(profile: InputProfile, index: number): string {
    return (
      profile.layers[index] ??
      t("settings.input.missingLayer", { number: index + 1 })
    );
  }

  function target(profile: InputProfile, value: BindingTarget): string {
    if (value.kind === "layer")
      return t("settings.input.switchTo", {
        layer: layer(profile, value.layer),
        mode: t(`settings.input.mode.${value.mode}`)
      });
    const action = profile.actions.find(({ id }) => id === value.action);
    return action?.label || value.action;
  }

  /** "chord → target (layer)" for the binding at `index`. */
  function binding(profile: InputProfile, index: number): string {
    const found = profile.bindings[index];
    return found === undefined
      ? ""
      : t("settings.input.bindingText", {
          chord: describeChord(found.chord, profile.touch),
          target: target(profile, found.target),
          layer: layer(profile, found.layer)
        });
  }

  return { layer, target, binding };
}
