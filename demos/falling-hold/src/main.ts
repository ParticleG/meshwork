export function canHold(used: boolean): boolean {
  return !used;
}

/** A null incoming piece asks the caller to draw from its preview queue. */
export function exchangeHold<T>(
  active: T,
  held: T | null
): { held: T; incoming: T | null } {
  return { held: active, incoming: held };
}
