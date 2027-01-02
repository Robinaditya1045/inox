import React, {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { GameContext, type GameContextValue } from "../contexts/game.context";
import { useToast } from "../hooks/useToast";
import { gameService } from "../services/game/game.service";
import {
  type GameOver,
  GameSocket,
  type GameSocketStatus,
} from "../services/game/gameSocket";
import type { GameState } from "../types/game";
import { news } from "../utils/poker/describe";
import { Outbox, type PendingMove } from "../utils/poker/outbox";

const LOG_LINES = 40;

/**
 * One game table: its newest state, and everything that can be asked of it. Mount it with
 * the table's ID as its key, so that a new table starts from nothing.
 */
export const GameProvider: React.FC<{
  tableId: string;
  children: ReactNode;
}> = ({ tableId, children }) => {
  const { toast } = useToast();
  const [shown, setShown] = useState<{ state: GameState | null; at: number }>({
    state: null,
    at: 0,
  });
  const [status, setStatus] = useState<GameSocketStatus>("connecting");
  const [closed, setClosed] = useState<GameOver | null>(null);
  const [pending, setPending] = useState<PendingMove | null>(null);
  const [log, setLog] = useState<GameContextValue["log"]>([]);

  const socketRef = useRef<GameSocket | null>(null);
  const outboxRef = useRef<Outbox | null>(null);
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  });

  useEffect(() => {
    let last: GameState | null = null;
    let lines = 0;

    const outbox = new Outbox({
      send: (payload) => socket.send("GAME_ACTION", payload),
      onChange: setPending,
    });
    const socket = new GameSocket({
      url: (seen) => gameService.socketUrl(tableId, seen),
      onState: (state) => {
        const said = news(last, state).map((text) => ({ id: ++lines, text }));
        last = state;
        outbox.shown(state);
        setShown({ state, at: performance.now() });
        if (said.length > 0) {
          setLog((log) => [...log, ...said].slice(-LOG_LINES));
        }
      },
      onRejected: (rejected) => {
        const late =
          rejected.for === "GAME_ACTION" && !outbox.refused(rejected);
        if (!late) toastRef.current({ title: rejected.message });
      },
      onStatus: (now) => {
        if (now === "open") outbox.reconnected();
        setStatus(now);
      },
      onClosed: setClosed,
    });
    socketRef.current = socket;
    outboxRef.current = outbox;
    socket.start();

    const wake = () => {
      if (document.visibilityState === "visible") socket.nudge();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      outbox.stop();
      socket.stop();
      socketRef.current = null;
      outboxRef.current = null;
    };
  }, [tableId]);

  const say = useCallback((type: string, payload?: unknown) => {
    if (!socketRef.current?.send(type, payload)) {
      toastRef.current({
        title: "You’re not connected to the game",
        description: "Try again in a moment.",
      });
    }
  }, []);

  const hand = shown.state?.hand?.number;
  const turn = shown.state?.hand?.turn;
  const value = useMemo<GameContextValue>(
    () => ({
      ...shown,
      status,
      closed,
      pending,
      log,
      act: (...move) => outboxRef.current?.act(...move),
      confirm: () => outboxRef.current?.confirm(),
      cancel: () => outboxRef.current?.cancel(),
      hold: () => outboxRef.current?.hold(),
      release: () => outboxRef.current?.release(),
      sit: (seat, post) => say("GAME_SIT", { seat, post }),
      stand: () => say("GAME_STAND"),
      sitOut: (out, post) => say("GAME_SIT_OUT", { out, post }),
      topUp: () => say("GAME_TOP_UP"),
      show: () => say("GAME_SHOW", { hand }),
      // Nobody asked for these, so nobody is told if they don't get through.
      speaking: () =>
        void socketRef.current?.send("GAME_SPEAKING", { hand, turn }),
      countVoice: (what) =>
        void socketRef.current?.send("GAME_VOICE_COUNT", { what }),
      host: (command, user) => say("GAME_HOST", { do: command, user }),
    }),
    [shown, status, closed, pending, log, hand, turn, say],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
};
