import React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Captions, Check, ChevronUp, Gauge } from "lucide-react";
import type { MediaCaption } from "../../types/media";
import menuStyles from "../common/Menu.module.css";
import {
  PLAYBACK_RATES,
  formatRate,
  qualityLabel,
  type QualityLevel,
} from "./playerOptions";
import styles from "./WatchPartyPlayer.module.css";

interface PlayerSettingsMenusProps {
  isLive: boolean;
  canControl: boolean;
  /** The video's caption tracks; the menu only shows when there are some. */
  captionTracks: MediaCaption[];
  /** The track on screen, or null with captions off. */
  captionTrack: MediaCaption | null;
  /** A language turns captions on in it; null turns them off. */
  onSelectCaption: (language: string | null) => void;
  playbackRate: number;
  onRateChange: (rate: number) => void;
  levels: QualityLevel[];
  /** -1 is automatic (ABR). */
  currentLevel: number;
  currentQualityLabel: string;
  onSelectLevel: (level: number) => void;
}

/**
 * The captions, speed and quality menus in the player's action row. None is
 * portalled: in fullscreen only the player's own subtree is visible, so the
 * menus have to live inside it. They always open upwards, scrolling if they must:
 * under a player docked above the chat they would be cut off.
 */
export const PlayerSettingsMenus: React.FC<PlayerSettingsMenusProps> = ({
  isLive,
  canControl,
  captionTracks,
  captionTrack,
  onSelectCaption,
  playbackRate,
  onRateChange,
  levels,
  currentLevel,
  currentQualityLabel,
  onSelectLevel,
}) => (
  <>
    {/* Captions, when the video has any. Per viewer, unlike speed. */}
    {captionTracks.length > 0 && (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={
              captionTrack ? `Captions: ${captionTrack.label}` : "Captions off"
            }
            title="Captions (c)"
            className={`${styles.qualityBtn} ${captionTrack ? styles.captionsBtnOn : ""}`}
          >
            <Captions size={18} aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          className={`${menuStyles.content} ${styles.captionsMenu}`}
          side="top"
          align="end"
          sideOffset={8}
          avoidCollisions={false}
        >
          <DropdownMenu.Label className={menuStyles.label}>
            Captions
          </DropdownMenu.Label>
          <DropdownMenu.Item
            className={menuStyles.item}
            onSelect={() => onSelectCaption(null)}
          >
            <span className={menuStyles.itemLabel}>Off</span>
            {!captionTrack && (
              <span className={menuStyles.itemCheck}>
                <Check size={14} />
              </span>
            )}
          </DropdownMenu.Item>
          {captionTracks.map((track) => (
            <DropdownMenu.Item
              key={track.id}
              className={menuStyles.item}
              onSelect={() => onSelectCaption(track.language)}
            >
              <span className={menuStyles.itemLabel}>{track.label}</span>
              {captionTrack?.id === track.id && (
                <span className={menuStyles.itemCheck}>
                  <Check size={14} />
                </span>
              )}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    )}

    {/* Playback speed (VOD only). Room-wide, so only for those who can control playback. */}
    {!isLive && (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild disabled={!canControl}>
          <button
            type="button"
            aria-label={`Playback speed, ${formatRate(playbackRate)}`}
            title={
              canControl
                ? "Playback speed (Shift + < / >)"
                : "Only people who can control playback can change the speed"
            }
            className={`${styles.qualityBtn} ${playbackRate !== 1 ? styles.speedBtnActive : ""}`}
          >
            <Gauge size={15} className={styles.speedIcon} aria-hidden="true" />
            {formatRate(playbackRate)}
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          className={`${menuStyles.content} ${styles.speedMenu}`}
          side="top"
          align="end"
          sideOffset={8}
          avoidCollisions={false}
        >
          <DropdownMenu.Label className={menuStyles.label}>
            Speed
          </DropdownMenu.Label>
          {PLAYBACK_RATES.map((rate) => (
            <DropdownMenu.Item
              key={rate}
              className={menuStyles.item}
              onSelect={() => onRateChange(rate)}
            >
              <span className={menuStyles.itemLabel}>
                {rate === 1 ? "Normal" : formatRate(rate)}
              </span>
              {playbackRate === rate && (
                <span className={menuStyles.itemCheck}>
                  <Check size={14} />
                </span>
              )}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    )}

    {/* Quality selector */}
    {levels.length > 0 && (
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label="Video Quality Settings"
            className={styles.qualityBtn}
          >
            <ChevronUp
              size={14}
              aria-hidden="true"
              className={styles.qualityChevron}
            />
            {currentQualityLabel}
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          className={`${menuStyles.content} ${styles.qualityMenu}`}
          side="top"
          align="end"
          sideOffset={8}
          avoidCollisions={false}
        >
          <DropdownMenu.Label className={menuStyles.label}>
            Quality
          </DropdownMenu.Label>
          <DropdownMenu.Item
            className={menuStyles.item}
            onSelect={() => onSelectLevel(-1)}
          >
            <span className={menuStyles.itemLabel}>Auto</span>
            {currentLevel === -1 && (
              <span className={menuStyles.itemCheck}>
                <Check size={14} />
              </span>
            )}
          </DropdownMenu.Item>
          {levels.map((l) => (
            <DropdownMenu.Item
              key={l.index}
              className={menuStyles.item}
              onSelect={() => onSelectLevel(l.index)}
            >
              <span className={menuStyles.itemLabel}>
                {qualityLabel(l) ?? `Level ${l.index}`}
                <span className={styles.bitrate}>
                  {Math.round(l.bitrate / 1000)} kbps
                </span>
              </span>
              {currentLevel === l.index && (
                <span className={menuStyles.itemCheck}>
                  <Check size={14} />
                </span>
              )}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    )}
  </>
);
