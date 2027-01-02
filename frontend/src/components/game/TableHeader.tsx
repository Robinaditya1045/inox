import React, { type ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Armchair,
  Check,
  CirclePause,
  CirclePlay,
  Coins,
  Flag,
  Link2,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  SlidersHorizontal,
  Spade,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useGame } from "../../hooks/useGame";
import { useInviteLink } from "../../hooks/useInviteLink";
import type { SetTablePref, TablePrefs } from "../../hooks/useTablePrefs";
import { chips } from "../../utils/poker/amounts";
import { hostCommands } from "../../utils/poker/commands";
import { Button } from "../common/Button";
import { IconButton } from "../common/IconButton";
import menuStyles from "../common/Menu.module.css";
import { CallControls } from "./CallControls";
import styles from "./TableHeader.module.css";

export type TablePanel = "chat" | "people" | "hands";

interface TableHeaderProps {
  tableId: string;
  name: string;
  isOwner: boolean;
  /** Which tab of the side panel is on screen, or null when it is closed */
  openPanel: TablePanel | null;
  onTogglePanel: (panel: TablePanel) => void;
  chatUnread: number;
  prefs: TablePrefs;
  onPref: SetTablePref;
  onSettings: () => void;
  onEnd: () => void;
  onStand: () => void;
  onLeave: () => void;
  onDelete: () => void;
}

const COMMAND_ICONS = { start: CirclePlay, pause: CirclePause, end: Flag };
const PREFS: ["fourColours" | "keys" | "sound", string][] = [
  ["fourColours", "Four-colour deck"],
  ["keys", "Keys: F, C, R, Enter, Esc, T to talk"],
  ["sound", "Sound when it’s my turn"],
];

const Item: React.FC<{
  icon: ReactNode;
  label: string;
  isDanger?: boolean;
  onSelect: () => void;
}> = ({ icon, label, isDanger, onSelect }) => (
  <DropdownMenu.Item
    className={`${menuStyles.item} ${isDanger ? menuStyles.danger : ""}`}
    onSelect={onSelect}
  >
    <span className={menuStyles.itemIcon} aria-hidden="true">
      {icon}
    </span>
    <span className={menuStyles.itemLabel}>{label}</span>
  </DropdownMenu.Item>
);

export const TableHeader: React.FC<TableHeaderProps> = ({
  tableId,
  name,
  isOwner,
  openPanel,
  onTogglePanel,
  chatUnread,
  prefs,
  onPref,
  onSettings,
  onEnd,
  onStand,
  onLeave,
  onDelete,
}) => {
  const { state, host, topUp } = useGame();
  const { copied, copy } = useInviteLink(tableId, "game");
  const small = state?.settings.small;
  const topic = [
    small && `Blinds ${chips(small)} / ${chips(2 * small)}`,
    state?.hand && `hand ${state.hand.number}`,
    state?.watching && `${state.watching} watching`,
  ].filter(Boolean);
  const commands = state ? hostCommands(state) : [];
  const isSeated = !!state && state.me.seat >= 0;

  return (
    <header className={styles.header}>
      <div className={styles.context}>
        <Spade size={18} className={styles.icon} aria-hidden="true" />
        <div className={styles.names}>
          <h1 className={styles.name}>{name}</h1>
          <p className={styles.topic}>{topic.join(", ")}</p>
        </div>
      </div>

      <div className={styles.actions}>
        <CallControls />
        <span className={styles.divider} aria-hidden="true" />
        <IconButton
          label={
            openPanel === "chat"
              ? "Hide chat"
              : chatUnread > 0
                ? `Show chat, ${chatUnread} unread`
                : "Show chat"
          }
          tooltip="Chat"
          tooltipSide="bottom"
          isActive={openPanel === "chat"}
          aria-pressed={openPanel === "chat"}
          className={styles.badgeHost}
          onClick={() => onTogglePanel("chat")}
        >
          <MessageSquare size={18} />
          {chatUnread > 0 && openPanel !== "chat" && (
            <span key={chatUnread} className={styles.unread} aria-hidden="true">
              {chatUnread > 99 ? "99+" : chatUnread}
            </span>
          )}
        </IconButton>
        <IconButton
          label={openPanel === "people" ? "Hide people" : "Show people"}
          tooltip="People"
          tooltipSide="bottom"
          isActive={openPanel === "people"}
          aria-pressed={openPanel === "people"}
          className={styles.roomy}
          onClick={() => onTogglePanel("people")}
        >
          <Users size={18} />
        </IconButton>
        <Button
          size="sm"
          variant="secondary"
          className={styles.roomy}
          icon={copied ? <Check size={15} /> : <UserPlus size={15} />}
          aria-label="Copy the link to this table"
          onClick={copy}
        >
          <span className={styles.label}>{copied ? "Copied" : "Invite"}</span>
        </Button>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton label="Table menu" tooltip={false}>
              <MoreHorizontal size={20} />
            </IconButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className={menuStyles.content}
              sideOffset={6}
              align="end"
            >
              {commands.map(({ command, label }) => {
                const Icon = COMMAND_ICONS[command];
                return (
                  <Item
                    key={command}
                    icon={<Icon size={15} />}
                    label={label}
                    onSelect={() =>
                      command === "end" ? onEnd() : host(command)
                    }
                  />
                );
              })}
              {state?.me.host && (
                <Item
                  icon={<SlidersHorizontal size={15} />}
                  label="Table settings"
                  onSelect={onSettings}
                />
              )}
              <Item
                icon={<Link2 size={15} />}
                label="Copy invite link"
                onSelect={copy}
              />
              <DropdownMenu.Separator className={menuStyles.separator} />
              {PREFS.map(([pref, label]) => (
                <DropdownMenu.CheckboxItem
                  key={pref}
                  className={menuStyles.item}
                  checked={prefs[pref]}
                  onCheckedChange={(on) => onPref(pref, on)}
                >
                  <span className={menuStyles.itemLabel}>{label}</span>
                  <DropdownMenu.ItemIndicator className={menuStyles.itemCheck}>
                    <Check size={15} aria-hidden="true" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.CheckboxItem>
              ))}
              <DropdownMenu.Separator className={menuStyles.separator} />
              {state?.me.can_top_up && (
                <Item
                  icon={<Coins size={15} />}
                  label={`Top up to ${chips(state.settings.start)}`}
                  onSelect={topUp}
                />
              )}
              {isSeated && (
                <Item
                  icon={<Armchair size={15} />}
                  label="Get up, and stay to watch"
                  onSelect={onStand}
                />
              )}
              <Item
                icon={<LogOut size={15} />}
                label="Leave table"
                isDanger
                onSelect={onLeave}
              />
              {isOwner && (
                <Item
                  icon={<Trash2 size={15} />}
                  label="Delete table"
                  isDanger
                  onSelect={onDelete}
                />
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </header>
  );
};
