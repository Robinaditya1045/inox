import { useCallback, useMemo } from "react";
import { useAuth } from "./useAuth";
import { useFriends } from "./useFriends";

/**
 * Pictures for the people in a room. Rosters, chat and voice events carry names
 * but no avatar, so the ones shown are yours and your friends', which are
 * already loaded; everyone else keeps their initials.
 */
export const useKnownAvatars = (): ((userId: string) => string | undefined) => {
  const { user } = useAuth();
  const { friends } = useFriends();

  const byId = useMemo(() => {
    const known = new Map<string, string>();
    for (const f of friends) {
      if (f.avatar_url) known.set(f.user_id, f.avatar_url);
    }
    if (user?.avatar_url) known.set(user.id, user.avatar_url);
    return known;
  }, [friends, user]);

  return useCallback((userId: string) => byId.get(userId), [byId]);
};
