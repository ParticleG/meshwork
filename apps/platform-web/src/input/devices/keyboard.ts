import type { Control } from "../types";
import {
  browserEnvironment,
  onPageLeave,
  type DeviceEnvironment,
  type DeviceOptions
} from "./common";

export type KeyboardOptions = DeviceOptions & {
  /** True for bound keys; only those have their browser default (scrolling, shortcuts) suppressed. */
  consume?: (control: Control) => boolean;
  environment?: DeviceEnvironment;
};

/** The `KeyboardEvent.code` values a binding can name. */
const KEY_CODE = /^[A-Za-z0-9]{1,32}$/;
/** `<input>` types that do not take typed text. */
const NON_TEXT_INPUTS: Readonly<Record<string, true>> = {
  button: true,
  checkbox: true,
  color: true,
  file: true,
  hidden: true,
  image: true,
  radio: true,
  range: true,
  reset: true,
  submit: true
};

/** Typing into a text field never reaches bindings and is never suppressed. */
function editable(target: EventTarget | null): boolean {
  if (target === null) return false;
  if ("isContentEditable" in target && target.isContentEditable === true)
    return true;
  if (!("tagName" in target)) return false;
  const { tagName } = target;
  if (tagName === "TEXTAREA" || tagName === "SELECT") return true;
  return (
    tagName === "INPUT" &&
    "type" in target &&
    typeof target.type === "string" &&
    NON_TEXT_INPUTS[target.type] !== true
  );
}

/**
 * Reports physical keys by `KeyboardEvent.code`, so bindings follow key
 * positions on any layout. Presses come from `target`; auto-repeat and IME
 * composition are ignored. Releases are observed on the window, so a key let go
 * after focus left `target` still releases, and every held key is released
 * when the window loses focus or the page is hidden. Disposing releases held
 * keys too.
 */
export function attachKeyboard(
  target: EventTarget,
  options: KeyboardOptions
): () => void {
  const { emit, now, consume } = options;
  const environment = options.environment ?? browserEnvironment();
  const controller = new AbortController();
  const { signal } = controller;
  const held = new Set<string>();

  function releaseAll(): void {
    if (held.size === 0) return;
    const at = now();
    for (const code of held) {
      held.delete(code);
      emit({ kind: "up", control: { device: "key", code }, at });
    }
  }

  target.addEventListener(
    "keydown",
    event => {
      const key = event as KeyboardEvent;
      if (
        key.isComposing ||
        key.key === "Process" ||
        !KEY_CODE.test(key.code) ||
        editable(key.target)
      )
        return;
      const control: Control = { device: "key", code: key.code };
      // Repeats of a bound key are suppressed too, or holding it would scroll.
      if (consume?.(control)) key.preventDefault();
      if (key.repeat || held.has(key.code)) return;
      held.add(key.code);
      emit({ kind: "down", control, at: now() });
    },
    { signal }
  );
  environment.window.addEventListener(
    "keyup",
    event => {
      const key = event as KeyboardEvent;
      if (!held.delete(key.code)) return;
      const control: Control = { device: "key", code: key.code };
      if (consume?.(control)) key.preventDefault();
      emit({ kind: "up", control, at: now() });
    },
    { capture: true, signal }
  );
  onPageLeave(environment, signal, releaseAll);
  return () => {
    controller.abort();
    releaseAll();
  };
}
