import React, { useState } from "react";
import { Picture } from "./Picture";
import captionAvif from "../../assets/landing/caption.avif";
import captionPhoneAvif from "../../assets/landing/caption-phone.avif";
import captionPhoneWebp from "../../assets/landing/caption-phone.webp";
import captionWebp from "../../assets/landing/caption.webp";
import continueAvif from "../../assets/landing/continue.avif";
import continueWebp from "../../assets/landing/continue.webp";
import privateAvif from "../../assets/landing/private-room.avif";
import privateWebp from "../../assets/landing/private-room.webp";
import styles from "./Details.module.css";

/** One line from Sintel, from the film's own subtitles. The still behind it is
    from the moment it is spoken. */
const LANGUAGES = [
  {
    code: "en",
    name: "English",
    lines: ["Someone very dear?", "A kindred spirit?"],
  },
  {
    code: "es",
    name: "Español",
    lines: ["¿Alguien muy querido?", "¿Un alma gemela?"],
  },
  {
    code: "fr",
    name: "Français",
    lines: ["Quelqu’un de très cher\u202f?", "Une âme sœur\u202f?"],
  },
  {
    code: "de",
    name: "Deutsch",
    lines: ["Ein teurer Freund?", "Eine verwandte Seele?"],
  },
];

const Captions: React.FC = () => {
  const [code, setCode] = useState("en");
  const language = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];

  return (
    <article className={`${styles.cell} ${styles.captions}`}>
      <div className={styles.frame}>
        <Picture
          source={{
            avif: captionAvif,
            webp: captionWebp,
            width: 2640,
            height: 1124,
          }}
          phone={{
            avif: captionPhoneAvif,
            webp: captionPhoneWebp,
            width: 1080,
            height: 720,
          }}
          alt="An old man speaking by firelight, from the film Sintel."
        />
        <div aria-live="polite">
          <p key={code} className={styles.line} lang={code} translate="no">
            {language.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </p>
        </div>
      </div>
      <div className={styles.words}>
        <h3 className={styles.name}>Captions in your own language</h3>
        <p className={styles.body}>
          Everyone picks for themselves. Your choice only changes your screen.
        </p>
        <div
          className={styles.languages}
          role="radiogroup"
          aria-label="Caption language"
        >
          {LANGUAGES.map((l) => (
            <label key={l.code} className={styles.language}>
              <input
                type="radio"
                name="caption-language"
                className="sr-only"
                value={l.code}
                checked={l.code === code}
                onChange={() => setCode(l.code)}
              />
              <span lang={l.code} translate="no">
                {l.name}
              </span>
            </label>
          ))}
        </div>
      </div>
    </article>
  );
};

/** Three smaller things a room does, each shown with the real thing. */
export const Details: React.FC = () => (
  <section className={styles.section} aria-labelledby="details-title">
    <h2 id="details-title" className={styles.title}>
      Made for watching apart.
    </h2>
    <div className={styles.grid}>
      <Captions />

      <article className={`${styles.cell} ${styles.resume}`}>
        <div className={styles.words}>
          <h3 className={styles.name}>Stop halfway, finish tomorrow</h3>
          <p className={styles.body}>
            The room keeps your place for a day after everyone leaves.
          </p>
        </div>
        <div className={styles.card}>
          <Picture
            source={{
              avif: continueAvif,
              webp: continueWebp,
              width: 1200,
              height: 387,
            }}
            alt="Continue watching Tears of Steel, left at 7:13 of 12:14, with a button to resume from there."
          />
        </div>
      </article>

      <article className={`${styles.cell} ${styles.private}`}>
        <div className={styles.words}>
          <h3 className={styles.name}>Keep it between you</h3>
          <p className={styles.body}>
            A private room never shows up in the lobby.
          </p>
        </div>
        <div className={styles.card}>
          <Picture
            source={{
              avif: privateAvif,
              webp: privateWebp,
              width: 1200,
              height: 899,
            }}
            alt="Creating a room called Flat 4B with the private room switch turned on."
          />
        </div>
      </article>
    </div>
  </section>
);
