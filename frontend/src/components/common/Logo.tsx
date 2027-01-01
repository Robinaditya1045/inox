import React, { useId } from "react";
import styles from "./Logo.module.css";

interface LogoProps {
  size?: number;
  withWordmark?: boolean;
  /** Just the glyph in currentColor, for placing where a tile would be too much */
  glyphOnly?: boolean;
  className?: string;
}

const PLAY =
  "M12.4 10.3c0-1.02 1.1-1.66 1.99-1.15l8.46 4.89a1.33 1.33 0 0 1 0 2.3l-8.46 4.89c-.89.51-1.99-.13-1.99-1.15V10.3Z";

/**
 * The Inox mark: a play button over a shared timeline, stamped into a steel
 * tile. The timeline carries the heat tint. The tile is the same metal on every
 * surface, so its colours are fixed here and in public/favicon.svg.
 */
export const Logo: React.FC<LogoProps> = ({
  size = 32,
  withWordmark = false,
  glyphOnly = false,
  className = "",
}) => {
  const id = useId();
  const steel = `${id}-steel`;
  const heat = `${id}-heat`;

  return (
    <span className={`${styles.logo} ${className}`}>
      <svg
        className={styles.mark}
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-hidden="true"
        focusable="false"
      >
        {!glyphOnly && (
          <>
            <defs>
              <linearGradient id={steel} x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#f7f8f9" />
                <stop offset=".52" stopColor="#dfe2e4" />
                <stop offset="1" stopColor="#c6cacd" />
              </linearGradient>
              {/* userSpaceOnUse: a flat stroke has no box height to map onto */}
              <linearGradient
                id={heat}
                gradientUnits="userSpaceOnUse"
                x1="8.5"
                y1="0"
                x2="23.5"
                y2="0"
              >
                <stop stopColor="#d08c2c" />
                <stop offset=".32" stopColor="#c05f35" />
                <stop offset=".58" stopColor="#8d426c" />
                <stop offset=".8" stopColor="#3f60af" />
                <stop offset="1" stopColor="#3b86bb" />
              </linearGradient>
            </defs>
            <rect width="32" height="32" rx="9" fill={`url(#${steel})`} />
          </>
        )}
        <path d={PLAY} fill={glyphOnly ? "currentColor" : "#111315"} />
        <path
          d="M8.5 23.5h15"
          stroke={glyphOnly ? "currentColor" : `url(#${heat})`}
          strokeOpacity={glyphOnly ? 0.55 : 1}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      {withWordmark ? (
        <span className={styles.wordmark} translate="no">
          Inox
        </span>
      ) : (
        <span className="sr-only">Inox</span>
      )}
    </span>
  );
};
