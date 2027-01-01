import React, { useLayoutEffect } from "react";
import { Link } from "react-router-dom";
import { Lightbulb, LightbulbOff } from "lucide-react";
import { ButtonLink } from "../components/common/ButtonLink";
import { IconButton } from "../components/common/IconButton";
import { Logo } from "../components/common/Logo";
import { Details } from "../components/landing/Details";
import { FilmStrip } from "../components/landing/FilmStrip";
import { FullScreen } from "../components/landing/FullScreen";
import { RoomTour } from "../components/landing/RoomTour";
import { useHouseLights } from "../hooks/useHouseLights";
import cityStill from "../assets/landing/still-city.webp";
import burrowStill from "../assets/landing/still-burrow.webp";
import skylineStill from "../assets/landing/still-skyline.webp";
import styles from "./LandingPage.module.css";

const FILMS = {
  "CC BY 4.0": {
    licence: "https://creativecommons.org/licenses/by/4.0/",
    titles: [
      ["Spring", "https://studio.blender.org/films/spring/"],
      ["Charge", "https://studio.blender.org/films/charge/"],
      ["Hero", "https://studio.blender.org/films/hero/"],
    ],
  },
  "CC BY 3.0": {
    licence: "https://creativecommons.org/licenses/by/3.0/",
    titles: [
      ["Sintel", "https://studio.blender.org/films/sintel/"],
      ["Tears of Steel", "https://studio.blender.org/films/tears-of-steel/"],
      ["Big Buck Bunny", "https://studio.blender.org/films/big-buck-bunny/"],
    ],
  },
} as const;

/** A word with a film still set beside it, as tall as the line. */
const Pictured: React.FC<{ word: string; src: string }> = ({ word, src }) => (
  <span className={styles.pair}>
    {word}
    <img src={src} alt="" width={440} height={232} className={styles.inline} />
  </span>
);

/** What signed-out visitors see at the root address. */
export const LandingPage: React.FC = () => {
  const { lights, dim, toggle } = useHouseLights();

  // The app is a fixed frame; this is a page, and scrolls like one.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.scroll = "document";
    return () => {
      delete root.dataset.scroll;
      window.scrollTo(0, 0);
    };
  }, []);

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <div className={styles.navInner}>
          <Logo size={30} withWordmark />
          <div className={styles.navEnd}>
            <IconButton
              label={lights === "up" ? "Dim the lights" : "Turn the lights up"}
              onClick={toggle}
              tooltipSide="bottom"
            >
              {lights === "up" ? (
                <Lightbulb size={19} />
              ) : (
                <LightbulbOff size={19} />
              )}
            </IconButton>
            <nav className={styles.navLinks} aria-label="Account">
              <ButtonLink to="/login" variant="ghost">
                Sign in
              </ButtonLink>
              <ButtonLink
                to="/signup"
                variant="secondary"
                className={styles.navCreate}
              >
                Create account
              </ButtonLink>
            </nav>
          </div>
        </div>
      </header>

      <main>
        <section className={styles.hero} aria-labelledby="landing-title">
          <h1 id="landing-title" className={styles.headline}>
            Press play for everyone.
          </h1>
          <div className={styles.pitch}>
            <p className={styles.lede}>
              Watch films in sync with your friends, wherever they are. Voice,
              cameras and chat are in the same room.
            </p>
            <ButtonLink to="/signup" size="lg">
              Create account
            </ButtonLink>
          </div>
          <div className={styles.strip}>
            <FilmStrip onPlay={dim} />
          </div>
        </section>

        {/* What there is to watch, said in one breath */}
        <section className={styles.sources}>
          <h2 className={styles.statement}>
            <span>
              Watch <Pictured word="a film" src={cityStill} /> from the
              library,{" "}
            </span>
            <span>
              <Pictured word="a playlist" src={burrowStill} /> that runs
              itself,{" "}
            </span>
            <span>a&nbsp;live&nbsp;channel, </span>
            <span>
              a&nbsp;direct{" "}
              <Pictured word="video link" src={skylineStill} />{" "}
            </span>
            <span>or&nbsp;your own screen.</span>
          </h2>
        </section>

        <RoomTour />
        <FullScreen />
        <Details />

        <section className={styles.closing} aria-labelledby="closing-title">
          <h2 id="closing-title" className={styles.countdown}>
            No more &ldquo;three, two, one, play.&rdquo;
          </h2>
          <ButtonLink to="/signup" size="lg">
            Create account
          </ButtonLink>
          <span className={styles.line} aria-hidden="true" />
        </section>
      </main>

      <footer className={styles.footer}>
        <Logo size={24} withWordmark />
        <p className={styles.credits}>
          The stills and the clip on this page are cropped from open films by
          the Blender Foundation and Blender Studio.{" "}
          {Object.entries(FILMS).map(([name, { licence, titles }]) => (
            <span key={name}>
              {titles.map(([title, href], i) => (
                <React.Fragment key={title}>
                  {i > 0 && (i === titles.length - 1 ? " and " : ", ")}
                  <a href={href} target="_blank" rel="noreferrer">
                    {title}
                  </a>
                </React.Fragment>
              ))}{" "}
              are shared under{" "}
              <a href={licence} target="_blank" rel="noreferrer">
                {name}
              </a>
              .{" "}
            </span>
          ))}
        </p>
        <nav className={styles.footerLinks} aria-label="Account">
          <Link to="/login">Sign in</Link>
          <Link to="/signup">Create account</Link>
        </nav>
      </footer>
    </div>
  );
};
