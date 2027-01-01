/** "down" is only ever said to somebody who could see Games before. */
export type GamesAccess = "unknown" | "yes" | "no" | "down";

const STORAGE_KEY = "inox_games_access";

type Memory = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// Storage can be blocked. Then nothing is remembered.
function quietly<T>(attempt: () => T): T | null {
  try {
    return attempt();
  } catch {
    return null;
  }
}

/**
 * Asks whether somebody can see Games, and remembers a yes, so that they can be told when
 * the games program is down. Nobody else is, since to them Games doesn't exist.
 */
export async function settleAccess(
  userId: string,
  ask: () => Promise<{ allowed: boolean }>,
  memory: Memory,
): Promise<GamesAccess> {
  try {
    const { allowed } = await ask();
    quietly(() =>
      allowed
        ? memory.setItem(STORAGE_KEY, userId)
        : memory.removeItem(STORAGE_KEY),
    );
    return allowed ? "yes" : "no";
  } catch (err) {
    const status = (err as { status?: number }).status ?? 0;
    // An answer, and one that means there are no games here for them.
    if (status === 401 || status === 403 || status === 404) return "no";
    return quietly(() => memory.getItem(STORAGE_KEY)) === userId
      ? "down"
      : "no";
  }
}
