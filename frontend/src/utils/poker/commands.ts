import type { GameState, HostCommand } from "../../types/game";

export interface TableCommand {
  command: Extract<HostCommand, "start" | "pause" | "end">;
  label: string;
}

/** What this person can have the whole table do right now. */
export function hostCommands(state: GameState): TableCommand[] {
  const { me, hand, session, running, ending, waiting } = state;
  if (!me.host && !me.stands_in) return [];
  const isPlaying = hand !== null && hand.stage !== "over";
  const later = isPlaying ? " after this hand" : "";

  const commands: TableCommand[] = [];
  if (running && !ending) {
    commands.push({
      command: "pause",
      label: isPlaying ? "Pause after this hand" : "Pause the game",
    });
  } else if (isPlaying) {
    commands.push({ command: "start", label: "Play on after this hand" });
  } else if (waiting === "host") {
    commands.push({
      command: "start",
      label: session ? "Resume the game" : "Start the game",
    });
  }
  // Whoever stands in keeps the table going, but the evening is the host's to end.
  if (session && me.host && !ending) {
    commands.push({ command: "end", label: `End the session${later}` });
  }
  return commands;
}

/** My chips are gone for good: there are no rebuys here, until the next session. */
export const isBust = ({ me, settings, session }: GameState): boolean =>
  !settings.rebuys &&
  !!session?.players.some(({ user, chips }) => user === me.id && chips === 0);

/** I am in the hand being played, so getting up would fold my cards. */
export const holdsCards = ({ me, hand }: GameState): boolean =>
  !!hand &&
  hand.stage !== "over" &&
  hand.players.some(
    (player) =>
      player.seat === me.seat && player.id === me.id && !player.folded,
  );
