import React, {
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useGame } from "../../hooks/useGame";
import { type PressRule, usePressGuard } from "../../hooks/usePressGuard";
import { useTableKeys } from "../../hooks/useTableKeys";
import { useTablePref } from "../../hooks/useTablePrefs";
import { useVoice } from "../../hooks/useVoice";
import type { GameState } from "../../types/game";
import { ordinal } from "../../utils/gamesLobby";
import { chips, raiseProblem, readAmount } from "../../utils/poker/amounts";
import { list } from "../../utils/poker/cards";
import { isBust } from "../../utils/poker/commands";
import { lowerFirst, sayAction, sayResult } from "../../utils/poker/describe";
import { checkOrCall, myTurn, type Turn } from "../../utils/poker/moves";
import { Button } from "../common/Button";
import { RaisePanel } from "./RaisePanel";
import { ClockSeconds, Countdown } from "./TurnClock";
import styles from "./ActionBar.module.css";

interface BarProps {
  title: ReactNode;
  note?: ReactNode;
  isMine?: boolean;
  /**
   * I brought this bar up myself, so the focus goes to its words: a screen reader reads
   * them, the buttons are next, and Space presses nothing. Needs a `key` of its own.
   */
  takesFocus?: boolean;
  /** Which turn the buttons are for, and what makes them new ones */
  turn?: string;
  newBy?: PressRule;
  /** The voice keeps missing me, so the buttons stand out */
  isWeak?: boolean;
  children?: ReactNode;
}

/** What is going on, and what I can do about it. Always the same height. */
const Bar: React.FC<BarProps> = ({
  title,
  note,
  isMine,
  takesFocus = false,
  turn,
  newBy,
  isWeak,
  children,
}) => {
  const titleId = useId();
  const wordsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (takesFocus) wordsRef.current?.focus({ preventScroll: true });
  }, [takesFocus]);
  const guard = usePressGuard(turn, newBy);
  return (
    <div
      className={[styles.bar, isMine && styles.mine, isWeak && styles.weak]
        .filter(Boolean)
        .join(" ")}
    >
      <div
        ref={wordsRef}
        className={styles.words}
        role="group"
        aria-labelledby={titleId}
        aria-describedby={note ? `${titleId}-note` : undefined}
        tabIndex={-1}
      >
        <p id={titleId} className={styles.title}>
          {title}
        </p>
        {note && (
          <p id={`${titleId}-note`} className={styles.note}>
            {note}
          </p>
        )}
      </div>
      <div className={styles.buttons} {...guard}>
        {children}
      </div>
    </div>
  );
};

const potOf = (state: GameState) =>
  state.hand?.pots.reduce((sum, pot) => sum + pot.amount, 0) ?? 0;

/** It is my turn. */
const MyMove: React.FC<{ state: GameState; turn: Turn }> = ({
  state,
  turn,
}) => {
  const { status, pending, act, confirm, cancel } = useGame();
  const { view, status: voiceStatus, askAmount, closeAmount } = useVoice();
  const { asksAmount, situation, isWeak } = view.voice;
  const keys = useTablePref("keys");
  const formId = useId();
  // Typed for this decision and no other.
  const [typed, setTyped] = useState<{ turn: number; text: string } | null>(
    null,
  );
  const isByHand = typed?.turn === turn.turn;
  const raise = isByHand
    ? typed.text
    : asksAmount
      ? String(turn.options.min)
      : null;
  // I said "no" to the question, so what I typed is gone as well.
  const [asked, setAsked] = useState(asksAmount);
  if (asked !== asksAmount) {
    setAsked(asksAmount);
    if (!asksAmount && voiceStatus === "on") setTyped(null);
  }
  // The turn in which I went back from a question or an amount. Only then does the bar take
  // the focus: after a spoken move I may be typing in the chat.
  const [backIn, setBackIn] = useState<number | null>(null);
  const isElsewhere = raise !== null || (!!pending && pending.mode !== "sent");
  if (backIn !== null && isElsewhere) setBackIn(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const turnId = `${turn.hand}.${turn.turn}`;
  const { options, player } = turn;
  const onTable = state.hand?.bet ?? 0;
  const isOnline = status === "open";
  const isSent = pending?.mode === "sent";
  const canRaise = options.max > 0;
  const onlyAllIn = canRaise && options.min === options.max;

  const openRaise = () => {
    setTyped({ turn: turn.turn, text: String(options.min) });
    askAmount();
  };
  const closeRaise = () => {
    setTyped(null);
    closeAmount();
  };
  const goBack = () => {
    cancel();
    closeRaise();
    setBackIn(turn.turn);
  };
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
    // By its button, which knows a second press from an answer.
    if (key === "yes") yesRef.current?.click();
    else if (key === "no") goBack();
    else if (pending) return;
    else if (key === "fold") act({ kind: "fold" }, "key");
    else if (key === "call") act(checkOrCall(options), "key");
    else if (onlyAllIn) act({ kind: "all-in" }, "key");
    else if (canRaise) openRaise();
  });

  if (pending && pending.mode !== "sent") {
    const asks = pending.mode === "ask";
    const isSpoken = pending.source === "voice";
    const move = sayAction(pending.action, options);
    return (
      <Bar
        // Not the same bar: one takes the focus, and the other leaves it where it is.
        key={isSpoken ? "heard" : "pending"}
        isMine
        takesFocus={!isSpoken}
        turn={turnId}
        newBy={asks || isSpoken ? "words" : "never"}
        title={
          asks
            ? pending.question
            : isSpoken
              ? `Heard: ${lowerFirst(move)}`
              : move
        }
        note={
          asks ? (
            <>
              {situation === "question" &&
                (pending.isCheck
                  ? "Say “yes” or “no”, "
                  : "Say “confirm” or “cancel”, ")}
              <ClockSeconds long />
            </>
          ) : isSpoken && situation !== "talk" ? (
            "Say “cancel” to stop it"
          ) : (
            "Going in a moment"
          )
        }
      >
        <Button
          variant="secondary"
          size="lg"
          // There isn't long to cancel.
          data-at-once={asks ? undefined : ""}
          onClick={goBack}
        >
          {asks ? "No, go back" : "Cancel"}
        </Button>
        <Button ref={yesRef} size="lg" onClick={confirm} disabled={!isOnline}>
          {asks ? "Yes" : "Now"}
        </Button>
      </Bar>
    );
  }

  const title = !isOnline
    ? "Reconnecting to the game"
    : isSent
      ? sayAction(pending.action, options)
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
          takesFocus={isByHand}
          value={raise}
          problem={problem}
          onChange={(text) => setTyped({ turn: turn.turn, text })}
          onSubmit={sendRaise}
          onClose={goBack}
        />
        <Bar
          key="raise"
          isMine
          turn={turnId}
          newBy="what"
          title={
            asksAmount && isOnline
              ? onTable > 0
                ? "Raise to how much?"
                : "Bet how much?"
              : title
          }
          note={note}
        >
          <Button variant="secondary" size="lg" onClick={goBack}>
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
    <Bar
      key="turn"
      isMine
      takesFocus={backIn === turn.turn}
      isWeak={isWeak}
      turn={turnId}
      title={title}
      note={note}
    >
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

const NO_REBUYS = "There are no rebuys here, but you can stay and watch.";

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
        key="held"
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
      <Bar
        key="asking"
        title="Waiting for the host to let you sit"
        note={game.title}
      >
        <Button variant="secondary" size="lg" disabled={isOff} onClick={stand}>
          Cancel
        </Button>
      </Bar>
    );
  }
  if (held) {
    return (
      <Bar
        key="listed"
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
  if (isBust(state)) {
    return (
      <Bar title={game.title} note={NO_REBUYS}>
        {pause?.start}
      </Bar>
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
  const { mucked, isShowing } = useVoice().view.voice;
  const pause = usePauseBar(state);
  // The hands I was asked about getting up in, and said no in.
  const [asksUp, setAsksUp] = useState<number | null>(null);
  const [stayed, setStayed] = useState<number | null>(null);
  const { me, hand, settings } = state;
  const seat = state.seats[me.seat];
  if (!seat) return null;

  const isOff = status !== "open";
  const player = hand?.players.find(
    (p) => p.seat === me.seat && p.id === me.id,
  );
  const isOver = hand?.stage === "over";
  const isIn = !!hand && !!player && !player.folded && !isOver;
  // I may have said already what becomes of my cards.
  const mayShow = me.can_show && !isShowing && mucked !== hand?.number;
  const quiet = (label: string, onClick: () => void, isMain = false) => (
    <Button
      key={label}
      variant={isMain ? "primary" : "secondary"}
      size="lg"
      disabled={isOff}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  const getUp = quiet("Get up", () =>
    isIn ? setAsksUp(hand.number) : stand(),
  );
  // Before that it is in the menu, where it is nobody's mistake.
  const topUpNow =
    me.can_top_up &&
    !seat.top_up &&
    seat.chips * 2 <= settings.start &&
    quiet("Top up", topUp);

  if (seat.leaving && !isIn && isBust(state)) {
    return <Bar title="You’re out of chips" note={NO_REBUYS} />;
  }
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
  if (isIn && asksUp === hand.number) {
    return (
      <Bar
        key="up"
        takesFocus
        title="Get up and fold this hand?"
        note="What you bet stays in."
      >
        {quiet("No, stay", () => {
          setAsksUp(null);
          setStayed(hand.number);
        })}
        {quiet(
          "Get up",
          () => {
            setAsksUp(null);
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
          seat.top_up && !state.ending
            ? "You get new ones for the next hand."
            : me.can_top_up || state.ending
              ? sayResult(state) || (state.ending && ENDING)
              : settings.rebuys
                ? "You can take more after this hand."
                : NO_REBUYS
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
        {mayShow && quiet("Show my cards", show)}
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
    <Bar
      {...sayHand(state)}
      takesFocus={stayed !== null && stayed === hand?.number}
    >
      {mayShow && quiet("Show my cards", show)}
      {topUpNow}
      {quiet("Sit out", () => sitOut(true, false))}
      {!mayShow && !topUpNow && getUp}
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
