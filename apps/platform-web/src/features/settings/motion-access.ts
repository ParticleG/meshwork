import { computed, shallowRef } from "vue";
import {
  requestMotionPermission,
  type MotionPermission
} from "../../input/devices/motion";

/** `prompt` until the user asks for motion sensors; `pending` while the browser asks. */
export type MotionAccess = MotionPermission | "prompt" | "pending";

/** Browsers keep the answer for the page load, so the play screen and the settings share it. */
const access = shallowRef<MotionAccess>("prompt");
let inflight: Promise<MotionPermission> | undefined;

/** Motion sensor access; tilt and shake stay off until it is `granted`. */
export function useMotionAccess() {
  /** Call it from a user gesture: iOS starts its prompt synchronously, inside the gesture. */
  function request(): Promise<MotionPermission> {
    if (inflight) return inflight;
    const asked = requestMotionPermission();
    access.value = "pending";
    inflight = asked.then(result => {
      access.value = result;
      inflight = undefined;
      return result;
    });
    return inflight;
  }
  return { permission: computed(() => access.value), request };
}
