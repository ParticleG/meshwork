import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type Ref,
  type ShallowRef
} from "vue";
import { useI18n } from "vue-i18n";
import { attachDevices } from "../../input/devices";
import { discoverActions } from "../../input/profile";
import { createResolver, type Resolver } from "../../input/resolver";
import type {
  Control,
  ControlEvent,
  InputProfile,
  ResolvedEvent
} from "../../input/types";
import { readAppSettings, type Scene } from "../../runtime/platform";
import { describeChord } from "../settings/control-labels";
import { useMotionAccess } from "../settings/motion-access";
import { updateAppSettings } from "./app-settings";
import {
  bindingHints,
  boundControls,
  boundDevices,
  createHoldMerge,
  storedProfile,
  touchOverlayVisible,
  type BoundDevices,
  type HoldMerge,
  type LiveSession
} from "./play-input";

/** The play screen elements devices attach to. */
export type SessionElements = {
  /** Keys count while focus is inside the session root. */
  root: Readonly<Ref<HTMLElement | null>>;
  /** Mouse buttons, the wheel and gestures count on the board. */
  board: Readonly<Ref<HTMLElement | null>>;
  /** The on-screen touch controls' container while it is shown. */
  overlay: Readonly<Ref<HTMLElement | null>>;
};

type InputState = { live: LiveSession; resolver: Resolver; holds: HoldMerge };

/** The resolver pairs its own presses and releases, so it is one holder. */
const RESOLVER = "resolver";
/** A keyboard or assistive activation of an on-screen button. */
const ACTIVATION = "activation";
const NO_DEVICES: Readonly<BoundDevices> = Object.freeze({
  gamepad: false,
  mouse: false,
  gestures: false,
  tilt: false,
  shake: false
});

/**
 * Drives a live session from the application's input profile: device adapters
 * feed the resolver, on-screen action buttons join it through a shared hold
 * count, and the resulting presses and releases reach the session through its
 * dispatcher, stamped by its active clock.
 */
export function useSessionInput(options: {
  live: Readonly<ShallowRef<LiveSession | null>>;
  paused: Readonly<Ref<boolean>>;
  scene: Readonly<ShallowRef<Scene | null>>;
  elements: SessionElements;
  onError: (message: string) => void;
}) {
  const { live, paused, scene, elements, onError } = options;
  // Detach every device on pause without discarding the profile or toggled layers.
  const active = computed(() => (paused.value ? null : live.value));
  const { t } = useI18n();
  const profile = shallowRef<InputProfile | null>(null);
  /** On-screen touch controls currently held, for their pressed look. */
  const touchPressed = shallowRef<ReadonlySet<string>>(new Set());
  const rootFocused = ref(false);
  const windowActive = ref(false);
  const coarsePointer = ref(false);
  const page = new AbortController();
  // Requested inside the click that asks for it; the answer is shared with the settings page.
  const { permission: motion, request: enableMotion } = useMotionAccess();
  let state: InputState | undefined;

  const bound = computed<(control: Control) => boolean>(() =>
    profile.value ? boundControls(profile.value) : () => false
  );
  const devices = computed(() =>
    profile.value ? boundDevices(profile.value) : NO_DEVICES
  );
  const hints = computed(() => {
    const labels = new Map<string, string>();
    const current = profile.value;
    if (current)
      for (const [action, chord] of bindingHints(current))
        labels.set(action, describeChord(chord, current.touch));
    return labels;
  });
  const touchVisible = computed(
    () =>
      profile.value !== null &&
      touchOverlayVisible(profile.value, coarsePointer.value)
  );
  const touchSurface = computed(() => devices.value.gestures);
  const motionNeeded = computed(
    () => live.value !== null && (devices.value.tilt || devices.value.shake)
  );

  /** Bound controls lose their browser defaults; the arrow keys stop moving between cells. */
  function consume(control: Control): boolean {
    return bound.value(control);
  }

  async function loadProfile(application: string): Promise<void> {
    const stored = await readAppSettings(application);
    profile.value = storedProfile(stored?.input, application);
  }

  /** Delivers a press or release when it changes whether the action is held at all. */
  function send(
    kind: "press" | "release",
    action: string,
    holder: string,
    at: number
  ): void {
    if (!state) return;
    const changed =
      kind === "press"
        ? state.holds.press(action, holder)
        : state.holds.release(action, holder);
    if (changed) state.live.dispatcher.push({ type: kind, id: action, at });
  }

  function forward(events: readonly ResolvedEvent[]): void {
    for (const { kind, action, at } of events) send(kind, action, RESOLVER, at);
  }

  function emit(event: ControlEvent): void {
    const { control } = event;
    if (control.device === "touch" && event.kind !== "impulse") {
      const pressed = new Set(touchPressed.value);
      if (event.kind === "down") pressed.add(control.control);
      else pressed.delete(control.control);
      touchPressed.value = pressed;
    }
    if (state) forward(state.resolver.handle(event));
  }

  /** Nothing physically held is observed while the page is away, so every held action is released. */
  function leave(): void {
    if (!state) return;
    const at = state.live.clock.now();
    state.resolver.releaseAll(at);
    for (const action of state.holds.releaseAll())
      state.live.dispatcher.push({ type: "release", id: action, at });
  }

  watch(paused, stopped => {
    if (stopped) leave();
  });

  function pressAction(action: string, holder: string): void {
    if (state) send("press", action, holder, state.live.clock.now());
  }

  function releaseAction(action: string, holder: string): void {
    if (state) send("release", action, holder, state.live.clock.now());
  }

  /** A keyboard or assistive activation of an action button: a press and its release at one time. */
  function activateAction(action: string): void {
    if (!state) return;
    const at = state.live.clock.now();
    send("press", action, ACTIVATION, at);
    send("release", action, ACTIVATION, at);
  }

  /** A keyboard or assistive activation of an on-screen touch control, resolved like a tap. */
  function activateTouch(id: string): void {
    if (!state) return;
    const at = state.live.clock.now();
    const control: Control = { device: "touch", control: id };
    emit({ kind: "down", control, at });
    emit({ kind: "up", control, at });
  }

  // Every scene may show actions the profile has never seen: remember them, with their defaults.
  watch(
    [live, scene],
    ([session, current]) => {
      const known = profile.value;
      if (!session || !known) {
        state = undefined;
        return;
      }
      const next = current ? discoverActions(known, current.actions) : known;
      if (state?.live !== session)
        state = {
          live: session,
          resolver: createResolver(next),
          holds: createHoldMerge()
        };
      else if (next !== known)
        forward(state.resolver.setProfile(next, session.clock.now()));
      if (next === known) return;
      profile.value = next;
      updateAppSettings(next.application, stored => ({
        ...stored,
        input: next
      })).catch(() => onError(t("game.profileSaveError")));
    },
    { immediate: true }
  );

  watch(
    elements.root,
    (root, _, onCleanup) => {
      rootFocused.value = root?.contains(document.activeElement) ?? false;
      if (!root) return;
      const controller = new AbortController();
      const { signal } = controller;
      root.addEventListener(
        "focusin",
        () => {
          rootFocused.value = true;
        },
        { signal }
      );
      root.addEventListener(
        "focusout",
        event => {
          const next = event.relatedTarget;
          rootFocused.value = next instanceof Node && root.contains(next);
        },
        { signal }
      );
      onCleanup(() => controller.abort());
    },
    { immediate: true }
  );

  // Keys, while focus is inside the session root.
  watch([elements.root, active], ([root, session], _, onCleanup) => {
    const settings = profile.value?.settings;
    if (!root || !session || !settings) return;
    onCleanup(
      attachDevices(root, {
        emit,
        now: () => session.clock.now(),
        settings,
        consume,
        devices: { keyboard: true }
      })
    );
  });

  // Mouse buttons, the wheel and gestures on the board, when the profile binds them.
  watch(
    [
      elements.board,
      active,
      () => profile.value?.settings,
      () => devices.value.mouse,
      () => devices.value.gestures
    ],
    ([board, session, settings, mouse, gestures], _, onCleanup) => {
      if (!board || !session || !settings || !(mouse || gestures)) return;
      onCleanup(
        attachDevices(board, {
          emit,
          now: () => session.clock.now(),
          settings,
          consume,
          devices: { mouse, gestures },
          // Unbound mouse buttons are left alone, so they keep selecting cells.
          ignore: event =>
            event.pointerType === "mouse" &&
            !consume({ device: "mouse", button: event.button })
        })
      );
    }
  );

  // On-screen controls, any number of fingers at once.
  watch(
    [
      elements.overlay,
      active,
      () => profile.value?.touch,
      () => profile.value?.settings
    ],
    ([container, session, controls, settings], _, onCleanup) => {
      if (!container || !session || !controls || !settings) return;
      onCleanup(
        attachDevices(container, {
          emit,
          now: () => session.clock.now(),
          settings,
          consume,
          devices: { touch: { container, controls } }
        })
      );
    }
  );

  // Gamepads, only while the board has focus in a focused, visible window.
  watch(
    [
      active,
      () => rootFocused.value && windowActive.value && devices.value.gamepad,
      () => profile.value?.settings
    ],
    ([session, polling, settings], _, onCleanup) => {
      if (!session || !polling || !settings) return;
      onCleanup(
        attachDevices(window, {
          emit,
          now: () => session.clock.now(),
          settings,
          consume,
          devices: { gamepad: true }
        })
      );
    }
  );

  // Tilt and shake, only once the user granted motion access.
  watch(
    [
      active,
      () => motion.value === "granted" && devices.value.tilt,
      () => motion.value === "granted" && devices.value.shake,
      () => profile.value?.settings
    ],
    ([session, tilt, shake, settings], _, onCleanup) => {
      if (!session || !settings || !(tilt || shake)) return;
      onCleanup(
        attachDevices(window, {
          emit,
          now: () => session.clock.now(),
          settings,
          consume,
          devices: { tilt, shake }
        })
      );
    }
  );

  function updateWindow(): void {
    windowActive.value =
      document.hasFocus() && document.visibilityState === "visible";
  }

  onMounted(() => {
    const { signal } = page;
    window.addEventListener("focus", updateWindow, { signal });
    window.addEventListener(
      "blur",
      () => {
        updateWindow();
        leave();
      },
      { signal }
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        updateWindow();
        if (document.visibilityState !== "visible") leave();
      },
      { signal }
    );
    const coarse = window.matchMedia("(pointer: coarse)");
    coarsePointer.value = coarse.matches;
    coarse.addEventListener(
      "change",
      () => {
        coarsePointer.value = coarse.matches;
      },
      { signal }
    );
    updateWindow();
  });
  onBeforeUnmount(() => page.abort());

  return {
    profile,
    hints,
    touchPressed,
    coarsePointer,
    touchVisible,
    touchSurface,
    motion,
    motionNeeded,
    loadProfile,
    consume,
    enableMotion,
    pressAction,
    releaseAction,
    activateAction,
    activateTouch
  };
}
