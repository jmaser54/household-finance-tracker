import type { ComponentChildren } from 'preact';

/**
 * The app's name and house, full size, on the welcome, unlock and import
 * screens. Once a household has transactions, the app bar (`AppBar`) shows
 * them in one slim row instead.
 */
export function Header({ children }: { children?: ComponentChildren }) {
  return (
    <header class="landing-header">
      <span class="logo" aria-hidden="true">
        🏡
      </span>
      <h1>Our Household Money</h1>
      <p class="tagline">See where your money comes from and where it goes.</p>
      {children}
    </header>
  );
}
