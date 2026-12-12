import type { Control, InputSettings, TouchControl } from "../types";
import {
  browserEnvironment,
  type DeviceEnvironment,
  type DeviceOptions,
  type PointerTarget
} from "./common";
import { attachGamepad } from "./gamepad";
import { attachGestures } from "./gestures";
import { attachKeyboard } from "./keyboard";
import { attachShake, attachTilt } from "./motion";
import { attachMouse } from "./mouse";
import {
  attachTouchControls,
  hitTouchControl,
  type TouchContainer
} from "./touch-controls";

/** The devices to attach; absent entries stay detached. */
export type DeviceSet = {
  keyboard?: boolean;
  gamepad?: boolean;
  mouse?: boolean;
  gestures?: boolean;
  tilt?: boolean;
  shake?: boolean;
  /** On-screen controls laid out in `container`; pointers starting on one belong to it alone. */
  touch?: { container: TouchContainer; controls: readonly TouchControl[] };
};

export type AttachDevicesOptions = DeviceOptions & {
  /** The profile's device settings (thresholds, gesture timing, tilt calibration). */
  settings: Readonly<InputSettings>;
  /** True for bound controls; only those have their browser defaults suppressed. */
  consume: (control: Control) => boolean;
  devices: DeviceSet;
  /** Further pointers the mouse and gestures leave alone, for example on buttons. */
  ignore?: (event: PointerEvent) => boolean;
  environment?: DeviceEnvironment;
};

/**
 * Attaches the selected devices with one `emit` callback. Keyboard, mouse and
 * gestures listen on `target`; touch controls on their container; gamepads,
 * tilt and shake page-wide. The returned disposer detaches everything and
 * releases every held control.
 */
export function attachDevices(
  target: PointerTarget,
  options: AttachDevicesOptions
): () => void {
  const { emit, now, settings, consume, devices } = options;
  const environment = options.environment ?? browserEnvironment();
  const { touch } = devices;
  const ignore = (event: PointerEvent): boolean =>
    (touch !== undefined &&
      hitTouchControl(
        touch.controls,
        touch.container.getBoundingClientRect(),
        event.clientX,
        event.clientY
      ) !== undefined) ||
    (options.ignore?.(event) ?? false);
  const shared = { emit, now, environment };
  const disposers: (() => void)[] = [];
  if (devices.keyboard)
    disposers.push(attachKeyboard(target, { ...shared, consume }));
  if (devices.mouse)
    disposers.push(attachMouse(target, { ...shared, consume, ignore }));
  if (devices.gestures)
    disposers.push(attachGestures(target, { ...shared, settings, ignore }));
  if (touch)
    disposers.push(
      attachTouchControls(touch.container, {
        ...shared,
        controls: touch.controls
      })
    );
  if (devices.gamepad)
    disposers.push(
      attachGamepad({ ...shared, axisThreshold: settings.axisThreshold })
    );
  if (devices.tilt) disposers.push(attachTilt({ ...shared, settings }));
  if (devices.shake) disposers.push(attachShake({ ...shared, settings }));
  return () => {
    for (const dispose of disposers.splice(0)) dispose();
  };
}
