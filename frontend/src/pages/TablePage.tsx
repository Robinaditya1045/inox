import React, { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { RotateCcw, ShieldAlert, X } from "lucide-react";
import { ChatPanel } from "../components/chat/ChatPanel";
import { Badge } from "../components/common/Badge";
import { Button } from "../components/common/Button";
import { EmptyState } from "../components/common/EmptyState";
import { IconButton } from "../components/common/IconButton";
import { Spinner } from "../components/common/Spinner";
import { Tabs } from "../components/common/Tabs";
import { ActionBar } from "../components/game/ActionBar";
import { AskingBar } from "../components/game/AskingBar";
import { ConfirmModal } from "../components/game/ConfirmModal";
import { HandsPanel } from "../components/game/HandsPanel";
import { MyHand } from "../components/game/MyHand";
import { PokerTable } from "../components/game/PokerTable";
import { TableHeader, type TablePanel } from "../components/game/TableHeader";
import { TableSettingsModal } from "../components/game/TableSettingsModal";
import { CameraPanel } from "../components/room/CameraPanel";
import { MemberList } from "../components/room/MemberList";
import { AudioRenderer } from "../components/rtc/AudioRenderer";
import { useAuth } from "../hooks/useAuth";
import { useGame } from "../hooks/useGame";
import { useGamesAccess } from "../hooks/useGamesAccess";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useRoom } from "../hooks/useRoom";
import { useRoomSocket } from "../hooks/useRoomSocket";
import { useRTC } from "../hooks/useRTC";
import { useTableFit } from "../hooks/useTableFit";
import { TablePrefsContext, useTablePrefs } from "../hooks/useTablePrefs";
import { GameProvider } from "../providers/GameProvider";
import { roomService } from "../services/room/room.service";
import type { Room } from "../types";
import { roomPath } from "../utils/gamesLobby";
import { TABLE_SIZE } from "../utils/poker/seats";
import { tabIds } from "../utils/tabs";
import styles from "./TablePage.module.css";

const DESKTOP_QUERY = "(min-width: 1024px)";
const PANEL_TABS_ID = "table-panel";

/** The table at the size the page has for it. */
const Stage: React.FC = () => {
  const { state, sit } = useGame();
  const { peers, speakingIds } = useRTC();
  const { ref, isMeasured, shape, scale } = useTableFit();
  const byId = useMemo(
    () => new Map(peers.map((peer) => [peer.userId, peer])),
    [peers],
  );
  const { w, h } = TABLE_SIZE[shape];
  return (
    <div ref={ref} className={styles.stage}>
      {!state && (
        <div className={styles.opening} role="status">
          <Spinner size={22} label={null} />
          Opening the table…
        </div>
      )}
      {state && isMeasured && (
        <div
          className={styles.frame}
          style={{ width: w * scale, height: h * scale }}
        >
          <div style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}>
            <PokerTable
              shape={shape}
              peers={byId}
              speakingIds={speakingIds}
              onSit={(seat) => sit(seat, false)}
            />
          </div>
        </div>
      )}
    </div>
  );
};

type Question = "leave" | "end" | "delete";

const Table: React.FC<{ room: Room }> = ({ room }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { state, log, stand, host } = useGame();
  const { leaveRoom, disconnectFromRoom, refreshRooms } = useRoom();
  const { subscribe } = useRoomSocket(room.id);
  const rtc = useRTC();
  const { prefs, setPref } = useTablePrefs();

  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  // Kept apart, so that narrowing the window doesn't open a drawer over the table.
  const [isColumnOpen, setIsColumnOpen] = useState(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const isPanelOpen = isDesktop ? isColumnOpen : isDrawerOpen;
  const setIsPanelOpen = isDesktop ? setIsColumnOpen : setIsDrawerOpen;
  const [tab, setTab] = useState<TablePanel>("chat");
  const openPanel = isPanelOpen ? tab : null;
  const isDrawerUp = !isDesktop && isDrawerOpen;
  const [question, setQuestion] = useState<Question | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Messages from others while the chat is out of sight.
  const [unread, setUnread] = useState(0);
  const isChatVisible = openPanel === "chat";
  useEffect(() => {
    if (isChatVisible) return () => setUnread(0);
    return subscribe("CHAT_MESSAGE", (msg) => {
      if (msg.sender_id && msg.sender_id !== user?.id) setUnread((n) => n + 1);
    });
  }, [isChatVisible, subscribe, user?.id]);

  useEffect(() => {
    if (!isDrawerUp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDrawerUp]);

  const togglePanel = (panel: TablePanel) => {
    if (openPanel === panel) {
      setIsPanelOpen(false);
      return;
    }
    setTab(panel);
    setIsPanelOpen(true);
  };

  const isSeated = !!state && state.me.seat >= 0;
  const leave = async () => {
    // An owner stays a member, so only this frees their seat.
    if (isSeated) stand();
    await leaveRoom();
    navigate("/games");
  };
  const remove = async () => {
    await roomService.deleteRoom(room.id);
    disconnectFromRoom();
    void refreshRooms();
    navigate("/games");
  };

  const seatedIds = useMemo(
    () => new Set(state?.seats.map((seat) => seat?.id ?? "")),
    [state?.seats],
  );

  return (
    <TablePrefsContext.Provider value={prefs}>
      <div
        className={`${styles.shell} ${isPanelOpen ? styles.panelOpen : ""}`}
        data-deck={prefs.fourColours ? "four" : "two"}
      >
        <section className={styles.workspace} aria-label="Poker table">
          <TableHeader
            tableId={room.id}
            name={state?.name ?? room.name}
            isOwner={room.owner_id === user?.id}
            openPanel={openPanel}
            onTogglePanel={togglePanel}
            chatUnread={isChatVisible ? 0 : unread}
            prefs={prefs}
            onPref={setPref}
            onSettings={() => setIsSettingsOpen(true)}
            onEnd={() => setQuestion("end")}
            onLeave={() => (isSeated ? setQuestion("leave") : void leave())}
            onDelete={() => setQuestion("delete")}
          />
          <div className={styles.play}>
            <Stage />
            <div className={styles.dock}>
              <AskingBar />
              <div className={styles.controls}>
                <MyHand />
                <ActionBar />
              </div>
            </div>
          </div>
        </section>

        <aside
          className={styles.panel}
          aria-label="Side panel"
          aria-hidden={!isPanelOpen || undefined}
        >
          <div className={styles.panelBar}>
            <Tabs<TablePanel>
              variant="pill"
              ariaLabel="Side panel"
              idPrefix={PANEL_TABS_ID}
              value={tab}
              onChange={setTab}
              className={styles.panelTabs}
              items={[
                {
                  id: "chat",
                  label: "Chat",
                  badge:
                    !isChatVisible && unread > 0 ? (
                      <Badge variant="attention" pop>
                        {unread > 99 ? "99+" : unread}
                      </Badge>
                    ) : null,
                },
                { id: "people", label: "People" },
                { id: "hands", label: "Hands" },
              ]}
            />
            <IconButton
              label="Close side panel"
              tooltip={false}
              className={styles.panelClose}
              onClick={() => setIsPanelOpen(false)}
            >
              <X size={18} />
            </IconButton>
          </div>
          <CameraPanel exceptIds={seatedIds} />
          <div
            key={tab}
            className={styles.panelBody}
            role="tabpanel"
            id={tabIds(PANEL_TABS_ID, tab).panel}
            aria-labelledby={tabIds(PANEL_TABS_ID, tab).tab}
          >
            {tab === "chat" && (
              <ChatPanel roomId={room.id} name="the table" compact />
            )}
            {tab === "people" && <MemberList />}
            {tab === "hands" && <HandsPanel />}
          </div>
        </aside>

        <div
          className={`${styles.backdrop} ${isDrawerUp ? styles.backdropUp : ""}`}
          onClick={() => setIsDrawerOpen(false)}
          aria-hidden="true"
        />
      </div>

      <ol role="log" aria-label="What happens at the table" className="sr-only">
        {log.map(({ id, text }) => (
          <li key={id}>{text}</li>
        ))}
      </ol>
      {/* Voice events are announced here */}
      <div id="room-announcer" aria-live="polite" className="sr-only" />
      <AudioRenderer peers={rtc.peers} isDeafened={rtc.isDeafened} />

      {state && (
        <TableSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          state={state}
          isPrivate={room.is_private}
        />
      )}
      <ConfirmModal
        isOpen={question === "leave"}
        onClose={() => setQuestion(null)}
        title="Leave this table?"
        text="Your seat is free for somebody else, and a hand you are in is folded. Your chips are kept until the session ends."
        action="Leave table"
        onConfirm={leave}
      />
      <ConfirmModal
        isOpen={question === "end"}
        onClose={() => setQuestion(null)}
        title="End the session?"
        text="A hand being played is finished first. Then everyone’s result goes into their record, and the next session starts with new chips."
        action="End session"
        onConfirm={() => host("end")}
      />
      <ConfirmModal
        isOpen={question === "delete"}
        onClose={() => setQuestion(null)}
        title="Delete this table?"
        text="Everyone is sent away, and a hand being played is called off. Finished sessions stay in everyone’s record."
        action="Delete table"
        onConfirm={remove}
      />
    </TablePrefsContext.Provider>
  );
};

/** One poker table: joins its room, and then opens the game. */
export const TablePage: React.FC = () => {
  const { tableId } = useParams<{ tableId: string }>();
  const navigate = useNavigate();
  const access = useGamesAccess();
  const { activeRoom, joinRoom, roomError, clearRoomError } = useRoom();

  const mayEnter = access === "yes" || access === "down";
  useEffect(() => {
    if (!tableId || !mayEnter) return;
    clearRoomError();
    joinRoom(tableId).catch(() => {});
  }, [tableId, mayEnter, joinRoom, clearRoomError]);

  if (access === "no" || !tableId) return <Navigate to="/" replace />;
  // While another table is being joined, this is still the one from before.
  const room = activeRoom?.id === tableId ? activeRoom : null;
  if (room && room.kind !== "game") {
    return <Navigate to={roomPath(room.id, room.kind)} replace />;
  }
  if (room) {
    return (
      <GameProvider key={room.id} tableId={room.id}>
        <Table room={room} />
      </GameProvider>
    );
  }
  if (roomError) {
    return (
      <div className={styles.outside}>
        <EmptyState
          as="h1"
          tone="danger"
          icon={<ShieldAlert size={24} />}
          title="You can’t get to this table"
          description={roomError}
          action={
            <>
              <Button variant="secondary" onClick={() => navigate("/games")}>
                Back to Games
              </Button>
              <Button
                icon={<RotateCcw size={14} />}
                onClick={() => {
                  clearRoomError();
                  joinRoom(tableId).catch(() => {});
                }}
              >
                Try again
              </Button>
            </>
          }
        />
      </div>
    );
  }
  return (
    <div className={styles.outside} role="status" aria-busy="true">
      <Spinner size={22} label={null} />
      Joining the table…
    </div>
  );
};
