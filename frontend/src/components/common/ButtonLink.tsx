import React from "react";
import { Link, type LinkProps } from "react-router-dom";
import type { ButtonSize, ButtonVariant } from "./Button";
import styles from "./Button.module.css";

interface ButtonLinkProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** A link that looks like a Button, for actions that go to another page. */
export const ButtonLink: React.FC<ButtonLinkProps> = ({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}) => (
  <Link
    className={`${styles.btn} ${styles[variant]} ${styles[size]} ${className}`}
    {...props}
  />
);
