import React, { type CSSProperties } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Armchair, MicOff, Plus, WifiOff } from "lucide-react";
import { useGame } from "../../hooks/useGame";
import type { GameState, SeatState } from "../../types/game";
import type { VoicePeer } from "../../types/rtc";
import { chips } from "../../utils/poker/amounts";
import { isBust } from "../../utils/poker/commands";
import { lastMoves } from "../../utils/poker/describe";
import { Avatar } from "../common/Avatar";
import menuStyles from "../common/Menu.module.css";
import { CameraVideo } from "../rtc/CameraVideo";
import { PlayingCard } from "./PlayingCard";
import { ClockBar, ClockSeconds } from "./TurnClock";
import styles from "./Seat.module.css";

interface SeatProps {
  /** Counted from 0 */
  seat: number;
  style: CSSProperties;
  /** Them in the call, if they are in it */
  peer?: VoicePeer;
  isSpeaking: boolean;
  onSit: (seat: number) => void;
}

/** What a player did last, or how the hand went for them once it is over. */
function tagOf(state: GameState, seat: number, sitter: SeatState) {
  const { hand } = state;
  const player = hand?.players.find((p) => p.seat === seat);
  if (hand && player?.id === sitter.id) {
    if (hand.stage === "over") {
      const won = hand.pots
        .flatMap((pot) => pot.wins)
        .filter((win) => win.seat === seat)
        .reduce((sum, win) => sum + win.amount, 0);
      if (won > 0) return { text: `Wins ${chips(won)}`, isWin: true };
      if (hand.shown.includes(seat)) return { text: hand.names[seat] };
    }
    const move = lastMoves(hand)[seat];
    if (move) return { text: move };
  }
  if (sitter.leaving) return { text: "Leaving" };
  if (sitter.out) return { text: "Sitting out" };
  if (sitter.owes && state.session) return { text: "Waiting" };
  return null;
}

const EmptySeat: React.FC<Omit<SeatProps, "isSpeaking" | "peer">> = ({
  seat,
  style,
  onSit,
}) => {
  const { state, status } = useGame();
  if (!state) return null;
  const { me, queue } = state;
  const holder = queue.find((waiter) => waiter.seat === seat);
  const isHeld = !!holder && holder.id !== me.id;
  const maySit =
    me.seat < 0 &&
    me.role !== "guest" &&
    !me.asking &&
    !isHeld &&
    !isBust(state);

  return (
    <li className={`${styles.seat} ${styles.empty}`} style={style}>
      {maySit ? (
        <button
          type="button"
          className={styles.sit}
          aria-label={`Sit in seat ${seat + 1}`}
          disabled={status !== "open"}
          onClick={() => onSit(seat)}
        >
          <Plus size={18} aria-hidden="true" />
          Sit
        </button>
      ) : (
        <span className={styles.free}>
          <Armchair size={18} aria-hidden="true" />
          {isHeld ? (
            <span className={styles.holder}>Held for {holder.name}</span>
          ) : (
            <span className="sr-only">Empty</span>
          )}
        </span>
      )}
    </li>
  );
};

/** One chair, and whoever is in it. */
export const Seat: React.FC<SeatProps> = (props) => {
  const { seat, style, peer, isSpeaking } = props;
  const { state, host } = useGame();
  const sitter = state?.seats[seat];
  if (!state || !sitter) return <EmptySeat {...props} />;

  const { hand, me } = state;
  const isMe = seat === me.seat;
  // Somebody new may sit in the chair of a player whose hand is still on show.
  const player = hand?.players.find(
    (p) => p.seat === seat && p.id === sitter.id,
  );
  const isTurn = hand?.stage === "betting" && hand.actor === seat;
  const known = player && hand?.cards[seat];
  const hasHiddenCards =
    player && !player.folded && !known && hand?.stage !== "over";
  const tag = tagOf(state, seat, sitter);
  const name = isMe ? "You" : sitter.name;

  const plate = (
    <>
      <span className={styles.name}>
        {!sitter.here && <WifiOff size={12} aria-hidden="true" />}
        <span className={styles.nameText}>{name}</span>
        {!sitter.here && <span className="sr-only">Away</span>}
      </span>
      <span className={styles.chips}>
        {chips(sitter.chips)}
        <span className="sr-only"> chips</span>
      </span>
      {isTurn && (
        <span className={styles.clock}>
          <ClockBar />
        </span>
      )}
    </>
  );

  return (
    <li
      className={[
        styles.seat,
        isTurn ? styles.turn : "",
        isSpeaking ? styles.speaking : "",
        player?.folded || (!player && hand && hand.stage !== "over")
          ? styles.notPlaying
          : "",
        sitter.here ? "" : styles.away,
      ]
        .filter(Boolean)
        .join(" ")}
      style={style}
    >
      <span className={styles.crown}>
        <span className={styles.person}>
          {peer?.isCameraOn && peer.cameraStream ? (
            <CameraVideo stream={peer.cameraStream} isLocal={peer.isLocal} />
          ) : (
            <Avatar src={sitter.avatar} username={sitter.name} />
          )}
        </span>
        {peer?.isMuted && (
          <span className={styles.muted}>
            <MicOff size={11} aria-hidden="true" />
            <span className="sr-only">Muted</span>
          </span>
        )}
        {/* Mine are in front of me, large. */}
        {!isMe && (known || hasHiddenCards) && (
          <span
            key={hand?.number}
            className={`${styles.cards} ${known ? styles.known : ""}`}
          >
            <PlayingCard card={known ? known[0] : undefined} />
            <PlayingCard card={known ? known[1] : undefined} />
          </span>
        )}
      </span>

      {me.host && !isMe ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className={`${styles.plate} ${styles.plateButton}`}
            >
              {plate}
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className={menuStyles.content} sideOffset={6}>
              <DropdownMenu.Label className={menuStyles.label}>
                {sitter.name}
              </DropdownMenu.Label>
              <DropdownMenu.Item
                className={`${menuStyles.item} ${menuStyles.danger}`}
                onSelect={() => host("stand", sitter.id)}
              >
                <span className={menuStyles.itemIcon}>
                  <Armchair size={15} aria-hidden="true" />
                </span>
                {player && !player.folded && hand?.stage !== "over"
                  ? "Fold their hand and free the seat"
                  : "Free their seat"}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : (
        <span className={styles.plate}>{plate}</span>
      )}

      {isTurn ? (
        <span className={`${styles.tag} ${styles.time}`}>
          <ClockSeconds />
        </span>
      ) : (
        tag && (
          <span
            key={tag.text}
            className={`${styles.tag} ${tag.isWin ? styles.win : ""}`}
          >
            {tag.text}
          </span>
        )
      )}
      {hand && hand.button === seat && (
        <span className={styles.button} title="Dealer">
          <span aria-hidden="true">D</span>
          <span className="sr-only">Dealer</span>
        </span>
      )}
    </li>
  );
};
