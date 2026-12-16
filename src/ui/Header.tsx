import type { ComponentChildren } from 'preact';

/**
 * The app's name and house. Full size on the welcome and unlock screens; on
 * the dashboard a single slim row (`compact`), so the month's numbers come
 * first, with `actions` (the Lock button) at its right.
 */
export function Header({
  children,
  compact = false,
  actions,
}: {
  children?: ComponentChildren;
  compact?: boolean;
  actions?: ComponentChildren;
}) {
  if (compact) {
    return (
      <header class="landing-header header-compact">
        <div class="header-row">
          <span class="logo" aria-hidden="true">
            🏡
          </span>
          <h1>Our Household Money</h1>
          <span class="header-actions">{actions}</span>
        </div>
        {children}
      </header>
    );
  }
  return (
    <header class="landing-header">
      <span class="logo" aria-hidden="true">
        🏡
      </span>
      <h1>Our Household Money</h1>
      <p class="tagline">See where your money comes from and where it goes.</p>
      {children}
      {actions}
    </header>
  );
}
