import React from "react";
import { Picture } from "./Picture";
import wideAvif from "../../assets/landing/fullscreen.avif";
import wideWebp from "../../assets/landing/fullscreen.webp";
import phoneAvif from "../../assets/landing/fullscreen-phone.avif";
import phoneWebp from "../../assets/landing/fullscreen-phone.webp";
import styles from "./FullScreen.module.css";

/** The film full screen, growing into the page the way it does in the app. */
export const FullScreen: React.FC = () => (
  <section className={styles.section} aria-labelledby="full-screen-title">
    <div className={styles.screen}>
      <Picture
        source={{ avif: wideAvif, webp: wideWebp, width: 2560, height: 1072 }}
        phone={{ avif: phoneAvif, webp: phoneWebp, width: 1280, height: 591 }}
        alt="A film playing full screen, with a friend's camera in the bottom left corner and yours in the bottom right."
      />
    </div>
    <div className={styles.words}>
      <h2 id="full-screen-title" className={styles.title}>
        Full screen, friends included.
      </h2>
      <p className={styles.body}>
        Two round cameras stay in the corners: you on the right, a friend on the
        left. Pin anyone to keep them there.
      </p>
    </div>
  </section>
);
