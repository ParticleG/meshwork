export function canHold() {
  return true;
}

export function exchangeHold(active, held) {
  return { held: active, incoming: held };
}
