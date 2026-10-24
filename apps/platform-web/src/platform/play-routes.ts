export const FIRST_PARTY_PLAY_ROUTES: Readonly<Record<string, string>> =
  Object.freeze({
    "disk-flipping": "/play/disk-flipping",
    "falling-blocks": "/play/falling-blocks",
    "micro-tactics": "/play/micro-tactics",
    "match-three": "/play/match-three",
    "capsule-virus": "/play/capsule-virus"
  });

export function findFirstPartyPlayRoute(gameId: string): string | undefined {
  return Object.hasOwn(FIRST_PARTY_PLAY_ROUTES, gameId)
    ? FIRST_PARTY_PLAY_ROUTES[gameId]
    : undefined;
}
