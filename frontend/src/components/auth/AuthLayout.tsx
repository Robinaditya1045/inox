import React, { type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../common/Logo";
import lookoutAvif from "../../assets/film/spring-lookout.avif";
import lookoutWebp from "../../assets/film/spring-lookout.webp";
import styles from "./AuthLayout.module.css";

interface AuthLayoutProps {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * Shared frame for sign in, sign up and password recovery: the form beside a
 * film still, which gives way on screens too narrow to hold both.
 */
export const AuthLayout: React.FC<AuthLayoutProps> = ({
  title,
  subtitle,
  children,
  footer,
}) => (
  <main className={styles.page}>
    <div className={styles.column}>
      <Link to="/" className={styles.brand}>
        <Logo size={32} withWordmark />
      </Link>
      <div className={styles.panel}>
        <header className={styles.header}>
          <h1 className={styles.title}>{title}</h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        </header>
        {children}
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
      <p className={styles.credit}>
        Still from{" "}
        <a
          href="https://studio.blender.org/films/spring/"
          target="_blank"
          rel="noreferrer"
        >
          Spring
        </a>{" "}
        by Blender Studio,{" "}
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY 4.0
        </a>
      </p>
    </div>
    <picture className={styles.still}>
      <source srcSet={lookoutAvif} type="image/avif" />
      <img src={lookoutWebp} alt="" width={2048} height={858} />
    </picture>
  </main>
);
