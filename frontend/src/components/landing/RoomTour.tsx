import React, { useState } from "react";
import { Film, Hash, Volume2 } from "lucide-react";
import { Tabs, type TabItem } from "../common/Tabs";
import { tabIds } from "../../utils/tabs";
import { Picture, type PictureSource } from "./Picture";
import watchAvif from "../../assets/landing/room-watch.avif";
import watchWebp from "../../assets/landing/room-watch.webp";
import voiceAvif from "../../assets/landing/room-voice.avif";
import voiceWebp from "../../assets/landing/room-voice.webp";
import generalAvif from "../../assets/landing/room-general.avif";
import generalWebp from "../../assets/landing/room-general.webp";
import watchPhoneAvif from "../../assets/landing/room-watch-phone.avif";
import watchPhoneWebp from "../../assets/landing/room-watch-phone.webp";
import voicePhoneAvif from "../../assets/landing/room-voice-phone.avif";
import voicePhoneWebp from "../../assets/landing/room-voice-phone.webp";
import generalPhoneAvif from "../../assets/landing/room-general-phone.avif";
import generalPhoneWebp from "../../assets/landing/room-general-phone.webp";
import styles from "./RoomTour.module.css";

type Channel = "watch" | "voice" | "general";

const TAB_PREFIX = "room-tour";
const WIDE = { width: 2400, height: 1200 };
const PHONE = { width: 900, height: 1948 };

// The same names and icons as the channel list inside a room
const TABS: TabItem<Channel>[] = [
  { id: "watch", label: "Watch party", icon: <Film size={16} /> },
  { id: "voice", label: "Voice", icon: <Volume2 size={16} /> },
  { id: "general", label: "General", icon: <Hash size={16} /> },
];

const SHOTS: {
  id: Channel;
  wide: PictureSource;
  phone: PictureSource;
  alt: string;
}[] = [
  {
    id: "watch",
    wide: { avif: watchAvif, webp: watchWebp, ...WIDE },
    phone: { avif: watchPhoneAvif, webp: watchPhoneWebp, ...PHONE },
    alt: "A room watching the animated film Spring, with two friends on camera and the chat beside the picture.",
  },
  {
    id: "voice",
    wide: { avif: voiceAvif, webp: voiceWebp, ...WIDE },
    phone: { avif: voicePhoneAvif, webp: voicePhoneWebp, ...PHONE },
    alt: "The voice channel of the same room, with a tile for each of the four people in the call.",
  },
  {
    id: "general",
    wide: { avif: generalAvif, webp: generalWebp, ...WIDE },
    phone: { avif: generalPhoneAvif, webp: generalPhoneWebp, ...PHONE },
    alt: "The room's chat, where four friends are talking about the film.",
  },
];

/** The real room, one channel at a time. */
export const RoomTour: React.FC = () => {
  const [channel, setChannel] = useState<Channel>("watch");

  return (
    <section className={styles.tour} aria-labelledby="tour-title">
      <div className={styles.header}>
        <div className={styles.words}>
          <h2 id="tour-title" className={styles.title}>
            The film is only part of the room.
          </h2>
          <p className={styles.body}>
            Faces and chat sit beside the picture. Step into voice or chat and
            the film keeps playing behind them.
          </p>
        </div>
        <Tabs
          variant="pill"
          items={TABS}
          value={channel}
          onChange={setChannel}
          ariaLabel="Parts of a room"
          idPrefix={TAB_PREFIX}
          className={styles.tabs}
        />
      </div>

      <div className={styles.stage}>
        {SHOTS.map((shot) => {
          const ids = tabIds(TAB_PREFIX, shot.id);
          const selected = shot.id === channel;
          return (
            <div
              key={shot.id}
              role="tabpanel"
              id={ids.panel}
              aria-labelledby={ids.tab}
              aria-hidden={!selected}
              className={styles.shot}
              data-on={selected || undefined}
            >
              <Picture source={shot.wide} phone={shot.phone} alt={shot.alt} />
            </div>
          );
        })}
      </div>
    </section>
  );
};
