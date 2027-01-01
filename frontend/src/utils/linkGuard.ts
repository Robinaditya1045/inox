export interface LinkClick {
  href: string;
  target: string;
  /** With the main button, and no key held that opens a new tab */
  isPlain: boolean;
}

/** Where in Inox a followed link leads, or null when it doesn't leave this page. */
export function leadsAway(
  { href, target, isPlain }: LinkClick,
  here: string,
): string | null {
  if (!isPlain || !href || (target && target !== "_self")) return null;
  const at = new URL(here);
  const to = new URL(href, at);
  if (to.origin !== at.origin || to.pathname === at.pathname) return null;
  return to.pathname + to.search + to.hash;
}
