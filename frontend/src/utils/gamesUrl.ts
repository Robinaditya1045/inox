// The games program (backend/cmd/games) is a second server. In production a reverse
// proxy puts it behind the API's own address; in development it has its own port.

interface GamesEnv {
  PROD: boolean;
  VITE_API_BASE_URL?: string;
  VITE_GAMES_API_URL?: string;
}

const DEV_URL = "http://localhost:8090/api/v1";

export function gamesBaseUrl(env: GamesEnv, hostname: string): string {
  const api =
    env.VITE_GAMES_API_URL || (env.PROD && env.VITE_API_BASE_URL) || DEV_URL;
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const reachable =
    env.PROD || isLocal
      ? api
      : api.replace(/\/\/(localhost|127\.0\.0\.1)/, `//${hostname}`);
  return `${reachable.replace(/\/$/, "")}/games`;
}

/** Sockets can't carry headers, so the login goes in the address. */
export function gamesSocketUrl(
  base: string,
  roomId: string,
  session: string,
  seen: string,
): string {
  const query = new URLSearchParams();
  if (session) query.set("session_id", session);
  if (seen) query.set("seen", seen);
  const address = `${base.replace(/^http/, "ws")}/tables/${roomId}/ws`;
  return query.size > 0 ? `${address}?${query}` : address;
}
