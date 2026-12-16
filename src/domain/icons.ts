/**
 * The app's own small set of category icons: plain emoji (no images, no
 * downloads), each with a warm colour from the palette (a hue) and a name for
 * screen readers. A category stores only the emoji; anything else is ignored.
 */
export interface CategoryIcon {
  icon: string;
  label: string;
  hue: number;
}

export const CATEGORY_ICONS: readonly CategoryIcon[] = [
  { icon: '🏠', label: 'Home', hue: 28 },
  { icon: '🛠️', label: 'Home repairs', hue: 25 },
  { icon: '💡', label: 'Bills', hue: 48 },
  { icon: '🛒', label: 'Groceries', hue: 110 },
  { icon: '🍔', label: 'Eating out', hue: 12 },
  { icon: '☕', label: 'Coffee', hue: 30 },
  { icon: '🚗', label: 'Car', hue: 205 },
  { icon: '🚌', label: 'Bus and train', hue: 200 },
  { icon: '⛽', label: 'Fuel', hue: 215 },
  { icon: '🛍️', label: 'Shopping', hue: 320 },
  { icon: '👕', label: 'Clothes', hue: 330 },
  { icon: '🧒', label: 'Childcare', hue: 55 },
  { icon: '🎒', label: 'School', hue: 60 },
  { icon: '🍼', label: 'Baby', hue: 50 },
  { icon: '🧸', label: 'Kids', hue: 300 },
  { icon: '🐾', label: 'Pets', hue: 35 },
  { icon: '🩺', label: 'Health', hue: 175 },
  { icon: '💈', label: 'Personal care', hue: 290 },
  { icon: '🏋️', label: 'Fitness', hue: 160 },
  { icon: '🎬', label: 'Entertainment', hue: 270 },
  { icon: '🎨', label: 'Hobbies', hue: 280 },
  { icon: '📚', label: 'Books and learning', hue: 240 },
  { icon: '📱', label: 'Phone and internet', hue: 225 },
  { icon: '✈️', label: 'Travel', hue: 195 },
  { icon: '🎁', label: 'Gifts', hue: 345 },
  { icon: '❤️', label: 'Giving', hue: 350 },
  { icon: '🌱', label: 'Garden', hue: 100 },
  { icon: '☂️', label: 'Insurance', hue: 230 },
  { icon: '🏛️', label: 'Taxes', hue: 215 },
  { icon: '🧾', label: 'Fees', hue: 0 },
  { icon: '💼', label: 'Work', hue: 125 },
  { icon: '💰', label: 'Money', hue: 130 },
  { icon: '🏷️', label: 'Tag', hue: 40 },
  { icon: '📦', label: 'Other', hue: 40 },
];

/** The icon a new category of this kind starts with when none is chosen. */
export const DEFAULT_ICON = { expense: '🏷️', income: '💰' } as const;

export function iconEntry(icon: string | undefined): CategoryIcon | undefined {
  return icon === undefined ? undefined : CATEGORY_ICONS.find((entry) => entry.icon === icon);
}
