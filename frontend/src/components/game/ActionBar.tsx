import React, { type ReactNode, useId, useState } from "react";
import { useGame } from "../../hooks/useGame";
import { useTableKeys } from "../../hooks/useTableKeys";
import { useTablePref } from "../../hooks/useTablePrefs";
import type { GameAction, GameState } from "../../types/game";
import { ordinal } from "../../utils/gamesLobby";
import { chips, raiseProblem, readAmount } from "../../utils/poker/amounts";
import { list } from "../../utils/poker/cards";
import { sayResult } from "../../utils/poker/describe";
import { checkOrCall, myTurn, type Turn } from "../../utils/poker/moves";
import { Button } from "../common/Button";
import { RaisePanel } from "./RaisePanel";
import { ClockSeconds, Countdown } from "./TurnClock";
import styles from "./ActionBar.module.css";

/** What is going on, and what I can do about it. Always the same height. */
const Bar: React.FC<{
  title: ReactNode;
  note?: ReactNode;
  isMine?: boolean;
  children?: ReactNode;
}> = ({ title, note, isMine, children }) => (
  <div className={`${styles.bar} ${isMine ? styles.mine : ""}`}>
    <div className={styles.words}>
      <p className={styles.title}>{title}</p>
      {note && <p className={styles.note}>{note}</p>}
    </div>
    <div className={styles.buttons}>{children}</div>
  </div>
);

const potOf = (state: GameState) =>
  state.hand?.pots.reduce((sum, pot) => sum + pot.amount, 0) ?? 0;

function sayAction(action: GameAction, { options }: Turn): string {
  switch (action.kind) {
    case "fold":
      return "Fold";
    case "check":
      return "Check";
    case "call":
      return `Call ${chips(options.call)}`;
    case "bet":
      return `Bet ${chips(action.to ?? 0)}`;
    case "raise":
      return `Raise to ${chips(action.to ?? 0)}`;
    case "all-in":
      return "All in";
  }
}

/** It is my turn. */
const MyMove: React.FC<{ state: GameState; turn: Turn }> = ({
  state,
  turn,
}) => {
  const { status, pending, act, confirm, cancel } = useGame();
  const keys = useTablePref("keys");
  const formId = useId();
  // Typed for this decision and no other.
  const [typed, setTyped] = useState<{ turn: number; text: string } | null>(
    null,
  );
  const raise = typed?.turn === turn.turn ? typed.text : null;
  const { options, player } = turn;
  const onTable = state.hand?.bet ?? 0;
  const isOnline = status === "open";
  const isSent = pending?.mode === "sent";
  const canRaise = options.max > 0;
  const onlyAllIn = canRaise && options.min === options.max;

  const openRaise = () =>
    setTyped({ turn: turn.turn, text: String(options.min) });
  const closeRaise = () => setTyped(null);
  const to = raise === null ? null : readAmount(raise);
  const problem = raise === null ? null : raiseProblem(to, options, onTable);
  const sendRaise = () => {
    if (to === null || problem) return;
    closeRaise();
    act(
      to === options.max
        ? { kind: "all-in" }
        : { kind: onTable > 0 ? "raise" : "bet", to },
      "button",
    );
  };

  useTableKeys(keys && isOnline, (key) => {
    if (key === "yes") confirm();
    else if (key === "no") {
      cancel();
      closeRaise();
    } else if (pending) return;
    else if (key === "fold") act({ kind: "fold" }, "key");
    else if (key === "call") act(checkOrCall(options), "key");
    else if (onlyAllIn) act({ kind: "all-in" }, "key");
    else if (canRaise) openRaise();
  });

  if (pending && pending.mode !== "sent") {
    const asks = pending.mode === "ask";
    return (
      <Bar
        isMine
        title={asks ? pending.question : sayAction(pending.action, turn)}
        note={asks ? <ClockSeconds long /> : "Going in a moment"}
      >
        <Button variant="secondary" size="lg" onClick={cancel}>
          {asks ? "No, go back" : "Cancel"}
        </Button>
        <Button size="lg" onClick={confirm} disabled={!isOnline}>
          {asks ? "Yes" : "Now"}
        </Button>
      </Bar>
    );
  }

  const title = !isOnline
    ? "Reconnecting to the game"
    : isSent
      ? sayAction(pending.action, turn)
      : "Your turn";
  const note = (
    <>
      <ClockSeconds long /> left
    </>
  );

  if (raise !== null && canRaise) {
    const label =
      to === options.max
        ? "All in"
        : onTable > 0
          ? `Raise to${to === null ? "…" : ` ${chips(to)}`}`
          : `Bet${to === null ? "…" : ` ${chips(to)}`}`;
    return (
      <>
        <RaisePanel
          formId={formId}
          options={options}
          small={state.settings.small}
          value={raise}
          problem={problem}
          onChange={(text) => setTyped({ turn: turn.turn, text })}
          onSubmit={sendRaise}
          onClose={closeRaise}
        />
        <Bar isMine title={title} note={note}>
          <Button variant="secondary" size="lg" onClick={closeRaise}>
            Back
          </Button>
          <Button
            type="submit"
            form={formId}
            size="lg"
            disabled={!isOnline || problem !== null}
          >
            {label}
          </Button>
        </Bar>
      </>
    );
  }

  const isOff = !isOnline || isSent;
  const call = options.check
    ? "Check"
    : options.call >= player.stack
      ? `Call all in ${chips(options.call)}`
      : `Call ${chips(options.call)}`;
  return (
    <Bar isMine title={title} note={note}>
      <Button
        variant="secondary"
        size="lg"
        disabled={isOff}
        aria-keyshortcuts={keys ? "F" : undefined}
        onClick={() => act({ kind: "fold" }, "button")}
      >
        Fold
      </Button>
      <Button
        size="lg"
        disabled={isOff}
        aria-keyshortcuts={keys ? "C" : undefined}
        onClick={() => act(checkOrCall(options), "button")}
      >
        {call}
      </Button>
      {canRaise && (
        <Button
          variant="secondary"
          size="lg"
          disabled={isOff}
          aria-keyshortcuts={keys ? "R" : undefined}
          aria-expanded={onlyAllIn ? undefined : false}
          onClick={() =>
            onlyAllIn ? act({ kind: "all-in" }, "button") : openRaise()
          }
        >
          {onlyAllIn
            ? `All in ${chips(options.max)}`
            : onTable > 0
              ? "Raise"
              : "Bet"}
        </Button>
      )}
    </Bar>
  );
};

/** What everyone is waiting for when no hand is being played, or null. */
function usePauseBar(state: GameState) {
  const { host, status } = useGame();
  const { me, waiting, session, last_session: last } = state;
  if (!waiting) return null;
  const mayStart = me.host || me.stands_in;
  const mine = last?.players.find((p) => p.user === me.id);
  const over =
    last && !session
      ? `The session is over.${mine ? ` You finished with ${chips(mine.chips)} of ${chips(mine.taken)}.` : ""}`
      : sayResult(state);

  if (waiting === "players") {
    return {
      title: "Waiting for another player",
      note: over || "A hand takes two people with chips.",
      start: null,
    };
  }
  const paused = session !== null;
  return {
    title: mayStart
      ? paused
        ? "The game is paused"
        : "Everyone is ready"
      : paused
        ? "Waiting for the host to go on"
        : "Waiting for the host to start",
    note: over,
    start: mayStart ? (
      <Button
        size="lg"
        disabled={status !== "open"}
        onClick={() => host("start")}
      >
        {paused ? "Resume" : "Start"}
      </Button>
    ) : null,
  };
}

const ENDING = "The session ends after this hand.";

/** Whose turn it is, or how the hand went. */
function sayHand(state: GameState): { title: ReactNode; note: ReactNode } {
  const { hand, me, next_ms: next } = state;
  const soon = next !== null && (
    <>
      Next hand in <Countdown ms={next} />
    </>
  );
  if (!hand) {
    const cancelled =
      state.cancelled > 0 &&
      `Hand ${state.cancelled} was called off, and everyone has their chips back.`;
    return { title: soon || "A hand is coming", note: cancelled || null };
  }
  if (hand.stage === "over") {
    return {
      title: sayResult(state),
      note: state.ending ? "The session is over." : soon || null,
    };
  }
  const actor = hand.players.find((p) => p.seat === hand.actor);
  const mine = hand.players.find((p) => p.seat === me.seat && p.id === me.id);
  const later = state.ending
    ? ENDING
    : !state.running
      ? "Pausing after this hand."
      : mine?.folded
        ? "You folded."
        : `Pot ${chips(potOf(state))}`;
  return {
    title: actor ? (
      <>
        {actor.name}’s turn, <ClockSeconds />
      </>
    ) : (
      "Turning the cards"
    ),
    note: later,
  };
}

/** I have no seat. */
const Watching: React.FC<{ state: GameState }> = ({ state }) => {
  const { sit, stand, status } = useGame();
  const pause = usePauseBar(state);
  const { me, seats, queue, settings } = state;
  const isOff = status !== "open";
  const place = queue.findIndex((waiter) => waiter.id === me.id);
  const held = queue[place];

  if (held && held.seat >= 0) {
    return (
      <Bar
        isMine
        title={
          <>
            Seat {held.seat + 1} is yours for <Countdown ms={held.left_ms} />{" "}
            seconds
          </>
        }
      >
        <Button variant="secondary" size="lg" disabled={isOff} onClick={stand}>
          No, thanks
        </Button>
        <Button
          size="lg"
          disabled={isOff}
          onClick={() => sit(held.seat, false)}
        >
          Sit down
        </Button>
      </Bar>
    );
  }

  const game = pause ?? sayHand(state);
  if (me.asking) {
    return (
      <Bar title="Waiting for the host to let you sit" note={game.title}>
        <Button variant="secondary" size="lg" disabled={isOff} onClick={stand}>
          Cancel
        </Button>
      </Bar>
    );
  }
  if (held) {
    return (
      <Bar
        title={`You’re ${ordinal(place + 1)} on the waiting list`}
        note={game.title}
      >
        <Button variant="secondary" size="lg" disabled={isOff} onClick={stand}>
          Leave the list
        </Button>
      </Bar>
    );
  }
  if (me.role === "guest") {
    return (
      <Bar
        title={game.title}
        note="Guests can only watch. A host can make you a member."
      />
    );
  }

  const taken = queue.filter((waiter) => waiter.seat >= 0).length;
  const isFull = seats.filter((seat) => seat === null).length <= taken;
  return (
    <Bar
      title={game.title}
      note={
        isFull
          ? "Every seat is taken."
          : settings.approve
            ? "Pick an empty seat, and the host lets you in."
            : "Pick an empty seat to play."
      }
    >
      {pause?.start}
      <Button
        size="lg"
        variant={pause?.start ? "secondary" : "primary"}
        disabled={isOff}
        onClick={() => sit(-1, false)}
      >
        {isFull ? "Join the waiting list" : "Take any seat"}
      </Button>
    </Bar>
  );
};

/** I have a seat, and it isn't my turn. */
const Seated: React.FC<{ state: GameState }> = ({ state }) => {
  const { sit, stand, sitOut, topUp, show, status } = useGame();
  const pause = usePauseBar(state);
  const [asksUp, setAsksUp] = useState(false);
  const { me, hand, settings } = state;
  const seat = state.seats[me.seat];
  if (!seat) return null;

  const isOff = status !== "open";
  const player = hand?.players.find(
    (p) => p.seat === me.seat && p.id === me.id,
  );
  const isOver = hand?.stage === "over";
  const isIn = !!player && !player.folded && !isOver;
  const quiet = (label: string, onClick: () => void, isMain = false) => (
    <Button
      variant={isMain ? "primary" : "secondary"}
      size="lg"
      disabled={isOff}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  const getUp = quiet("Get up", () => (isIn ? setAsksUp(true) : stand()));
  // Before that it is in the menu, where it is nobody's mistake.
  const topUpNow =
    me.can_top_up &&
    !seat.top_up &&
    seat.chips * 2 <= settings.start &&
    quiet("Top up", topUp);

  if (seat.leaving) {
    return (
      <Bar
        title="Your seat is free after this hand"
        note="Your chips are kept until the session ends."
      >
        {quiet("Stay", () => sit(me.seat, false))}
      </Bar>
    );
  }
  if (asksUp && isIn) {
    return (
      <Bar title="Get up and fold this hand?" note="What you bet stays in.">
        {quiet("No, stay", () => setAsksUp(false))}
        {quiet(
          "Get up",
          () => {
            setAsksUp(false);
            stand();
          },
          true,
        )}
      </Bar>
    );
  }
  if (seat.chips === 0 && !isIn) {
    return (
      <Bar
        title="You’re out of chips"
        note={
          seat.top_up
            ? "You get new ones for the next hand."
            : me.can_top_up || state.ending
              ? sayResult(state) || (state.ending && ENDING)
              : settings.rebuys
                ? "You can take more after this hand."
                : "There are no rebuys here, but you can stay and watch."
        }
      >
        {me.can_top_up &&
          !seat.top_up &&
          quiet(`Take ${chips(settings.start)} more`, topUp, true)}
        {getUp}
      </Bar>
    );
  }
  if (seat.out) {
    return (
      <Bar title="You’re sitting out" note="Your seat is kept for 10 minutes.">
        {quiet("I’m back", () => sitOut(false, false), true)}
        {getUp}
      </Bar>
    );
  }
  if (pause) {
    return (
      <Bar title={pause.title} note={pause.note}>
        {me.can_show && quiet("Show my cards", show)}
        {topUpNow}
        {pause.start ?? getUp}
      </Bar>
    );
  }
  if (seat.owes && !player) {
    return (
      <Bar
        title="You’re dealt in when the big blind reaches you"
        note={`Or pay ${chips(2 * settings.small)} now and play the next hand.`}
      >
        {quiet(
          `Post ${chips(2 * settings.small)} and play`,
          () => sitOut(false, true),
          true,
        )}
        {getUp}
      </Bar>
    );
  }

  return (
    <Bar {...sayHand(state)}>
      {me.can_show && quiet("Show my cards", show)}
      {topUpNow}
      {quiet("Sit out", () => sitOut(true, false))}
      {!me.can_show && !topUpNow && getUp}
    </Bar>
  );
};

export const ActionBar: React.FC = () => {
  const { state, status } = useGame();
  const turn = myTurn(state);
  if (!state) {
    return (
      <Bar
        title={
          status === "lost" ? "Reconnecting to the game" : "Opening the table"
        }
      />
    );
  }
  if (state.frozen) {
    return (
      <Bar
        title={`Waiting for ${list(state.frozen.missing)} to come back`}
        note={
          <>
            The game restarted. It goes on in{" "}
            <Countdown ms={state.frozen.left_ms} /> seconds at the latest.
          </>
        }
      />
    );
  }
  if (turn) return <MyMove state={state} turn={turn} />;
  return state.me.seat < 0 ? (
    <Watching state={state} />
  ) : (
    <Seated state={state} />
  );
};
