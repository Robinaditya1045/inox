import React, {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { Pause, Play } from "lucide-react";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { Spinner } from "../common/Spinner";
import { Picture, type PictureSource } from "./Picture";
import {
  SHEET,
  StripEngine,
  describeOffset,
  shiftFor,
  type StripLayout,
} from "./stripEngine";
import stripAvif from "../../assets/landing/strip.avif";
import stripWebp from "../../assets/landing/strip.webp";
import stripPhoneAvif from "../../assets/landing/strip-phone.avif";
import stripPhoneWebp from "../../assets/landing/strip-phone.webp";
import sheetUrl from "../../assets/landing/strip-sheet.webp";
import clipAv1 from "../../assets/landing/strip.av1.mp4";
import clipH264 from "../../assets/landing/strip.h264.mp4";
import osei from "../../assets/landing/face-osei.webp";
import wilhelmina from "../../assets/landing/face-wilhelmina.webp";
import you from "../../assets/landing/face-you.webp";
import tarek from "../../assets/landing/face-tarek.webp";
import bram from "../../assets/landing/face-bram.webp";
import styles from "./FilmStrip.module.css";

// The times are baked into the stills: each part of strip.avif is the film at
// its panel's moment, so the opening picture needs neither the clip nor canvas.
const WIDE: StripLayout = {
  viewers: [
    { id: "osei", name: "Osei", avatar: osei, at: 3.75 },
    { id: "wilhelmina", name: "Wilhelmina", avatar: wilhelmina, at: 10.75 },
    { id: "you", name: "You", avatar: you, at: 6 },
    { id: "tarek", name: "Tarek", avatar: tarek, at: 7.5 },
    { id: "bram", name: "Bram", avatar: bram, at: 3.25 },
  ],
  host: 2,
  left: 0,
  width: 1,
  travel: 8,
};

const PHONE: StripLayout = {
  viewers: [
    { id: "osei", name: "Osei", avatar: osei, at: 4.25 },
    { id: "you", name: "You", avatar: you, at: 6 },
    { id: "tarek", name: "Tarek", avatar: tarek, at: 10.25 },
  ],
  host: 1,
  left: 0.185,
  width: 0.5,
  travel: 5,
};

const WIDE_STILL: PictureSource = {
  avif: stripAvif,
  webp: stripWebp,
  width: 2048,
  height: 858,
};
const PHONE_STILL: PictureSource = {
  avif: stripPhoneAvif,
  webp: stripPhoneWebp,
  width: 1024,
  height: 858,
};

/** Whether to fetch the clip before anyone asks for it. */
const canSpareData = () => {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  return (
    !connection?.saveData && !/[23]g/.test(connection?.effectiveType ?? "")
  );
};

const whenIdle = (run: () => void) => {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 4000 });
  } else {
    window.setTimeout(run, 1200);
  }
};

interface FilmStripProps {
  /** The visitor pressed play */
  onPlay: () => void;
}

/**
 * A film cut into panels, one per friend, each paused at a different moment.
 * Pressing play brings everyone to yours, and moving the timeline takes them
 * all along. See stripEngine.ts for how it is drawn.
 */
export const FilmStrip: React.FC<FilmStripProps> = ({ onPlay }) => {
  const isPhone = useMediaQuery("(max-width: 767px)");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  return (
    <Strip
      // The engine is built for one layout, so a new one starts it afresh
      key={`${isPhone} ${reducedMotion}`}
      layout={isPhone ? PHONE : WIDE}
      still={isPhone ? PHONE_STILL : WIDE_STILL}
      reducedMotion={reducedMotion}
      onPlay={onPlay}
    />
  );
};

interface StripProps extends FilmStripProps {
  layout: StripLayout;
  still: PictureSource;
  reducedMotion: boolean;
}

const Strip: React.FC<StripProps> = ({
  layout,
  still,
  reducedMotion,
  onPlay,
}) => {
  const { viewers, host, travel } = layout;
  const rootRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<StripEngine | null>(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [inStep, setInStep] = useState(false);

  useEffect(() => {
    if (!rootRef.current) return;
    const engine = new StripEngine({
      root: rootRef.current,
      layout,
      sheetUrl,
      reducedMotion,
      onPlayingChange: setPlaying,
      onWaitingChange: setWaiting,
      onInStepChange: setInStep,
    });
    engineRef.current = engine;
    // Once the opening picture is up, so the clip never competes with it. On a
    // slow connection it waits for the press instead.
    if (canSpareData()) {
      const ready = () =>
        whenIdle(() => {
          if (engineRef.current === engine) engine.load();
        });
      rootRef.current.querySelector("img")?.decode().then(ready, ready);
    }
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [layout, reducedMotion]);

  const toggle = () => {
    if (!playing) onPlay();
    engineRef.current?.toggle();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const back = e.key === "ArrowLeft" || e.key === "ArrowDown";
    const forward = e.key === "ArrowRight" || e.key === "ArrowUp";
    if (!back && !forward) return;
    e.preventDefault();
    engineRef.current?.nudge(forward ? 1 : -1);
  };

  return (
    <div
      ref={rootRef}
      className={styles.strip}
      style={{ "--n": viewers.length } as CSSProperties}
      data-playing={playing || undefined}
      data-waiting={waiting || undefined}
    >
      {/* The whole picture answers to a click, like any player. The button in
          the middle is what the keyboard and screen readers use. */}
      <div className={styles.panels} onClick={toggle}>
        {viewers.map((viewer, i) => {
          const offset = viewer.at - viewers[host].at;
          const shift = shiftFor(offset, travel);
          return (
            <figure
              key={viewer.id}
              className={styles.viewer}
              style={
                {
                  "--i": i,
                  "--shift": `${shift}px`,
                  transform: `translate3d(0, ${shift}px, 0)`,
                } as CSSProperties
              }
            >
              <div className={styles.panel}>
                <Picture source={still} alt="" className={styles.still} eager />
                <canvas className={styles.canvas} aria-hidden="true" />
                {i === host && (
                  <button
                    type="button"
                    className={styles.play}
                    aria-label={
                      playing ? "Pause for everyone" : "Play for everyone"
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle();
                    }}
                  >
                    {waiting ? (
                      <Spinner size={28} label={null} color="currentColor" />
                    ) : playing ? (
                      <Pause size={30} fill="currentColor" strokeWidth={0} />
                    ) : (
                      <Play
                        size={32}
                        fill="currentColor"
                        strokeWidth={0}
                        className={styles.playGlyph}
                      />
                    )}
                  </button>
                )}
              </div>
              <figcaption className={styles.caption}>
                <img src={viewer.avatar} alt="" width={26} height={26} />
                <span className={styles.name}>{viewer.name}</span>
                {i !== host && (
                  <span className={styles.note} data-part="note">
                    {describeOffset(offset)}
                  </span>
                )}
              </figcaption>
            </figure>
          );
        })}
      </div>

      <div className={styles.timeline}>
        <input
          type="range"
          data-part="range"
          className={styles.range}
          aria-label="Position in the film, for everyone"
          min={0}
          max={SHEET.seconds}
          step={0.05}
          defaultValue={viewers[host].at}
          onInput={(e) =>
            engineRef.current?.seek(Number(e.currentTarget.value))
          }
          onKeyDown={onKeyDown}
        />
        <span className={styles.track} aria-hidden="true">
          <span data-part="cover" className={styles.cover} />
        </span>
        <span className={styles.markers} aria-hidden="true">
          {viewers.map(
            (viewer, i) =>
              i !== host && (
                <span
                  key={viewer.id}
                  data-marker={viewer.id}
                  className={styles.marker}
                >
                  <img src={viewer.avatar} alt="" width={20} height={20} />
                </span>
              ),
          )}
        </span>
        <span data-part="knob" className={styles.knob} aria-hidden="true" />
      </div>

      <video
        data-part="video"
        className={styles.source}
        muted
        playsInline
        loop
        preload="none"
        tabIndex={-1}
        aria-hidden="true"
      >
        <source src={clipAv1} type='video/mp4; codecs="av01.0.05M.08"' />
        <source src={clipH264} type="video/mp4" />
      </video>
      <span className="sr-only" role="status">
        {playing && inStep ? "Everyone is watching the same moment." : ""}
      </span>
    </div>
  );
};
