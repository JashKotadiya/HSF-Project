export type Rect = { top: number; left: number; width: number; height: number };
export type Viewport = { width: number; height: number };

/** Below this width the step card sits at the bottom of the screen instead of next to its target. */
export const SMALL_SCREEN_WIDTH = 640;

/** The step before or after this one, or null at either end of the tour. */
export function neighborIndex(count: number, index: number, direction: 1 | -1): number | null {
  const next = index + direction;
  return next >= 0 && next < count ? next : null;
}

function isVisible(element: Element) {
  // An element with no boxes is hidden (display: none, or not in the page).
  return typeof element.getClientRects !== "function" || element.getClientRects().length > 0;
}

/**
 * The real control a step points at: the first visible match for its selector, or null
 * when there is none. A selector that cannot be parsed counts as "not found", so a
 * mistake in one step can never break the tour.
 */
export function findTarget(root: Pick<Document, "querySelector">, selector?: string): Element | null {
  if (!selector) return null;
  try {
    const element = root.querySelector(selector);
    return element && isVisible(element) ? element : null;
  } catch {
    return null;
  }
}

export type CardPosition =
  | { mode: "center" }
  | { mode: "docked"; edge: "top" | "bottom" }
  | { mode: "anchored"; top: number; left: number; placement: "below" | "above" };

const GAP = 12;
const MARGIN = 8;
// How much of the screen a docked card can cover (it is taller on narrow screens, where its text wraps).
const DOCKED_CARD_HEIGHT = 320;

/**
 * Where to put the step card. Small screens dock it at the bottom, or at the top when the
 * control it points at is down there and would be covered; a step with no target is
 * centered; otherwise it goes below the target (or above it when there is no room below),
 * kept fully inside the window.
 */
export function placeCard(
  target: Rect | null,
  viewport: Viewport,
  card: { width: number; height: number } = { width: 360, height: 240 },
): CardPosition {
  if (viewport.width < SMALL_SCREEN_WIDTH) {
    const coveredAtBottom = !!target && target.top + target.height > viewport.height - DOCKED_CARD_HEIGHT - MARGIN;
    const coveredAtTop = !!target && target.top < DOCKED_CARD_HEIGHT + MARGIN;
    return { mode: "docked", edge: coveredAtBottom && !coveredAtTop ? "top" : "bottom" };
  }
  if (!target) return { mode: "center" };

  const roomBelow = viewport.height - (target.top + target.height) - GAP - MARGIN;
  const roomAbove = target.top - GAP - MARGIN;
  const placement = roomBelow >= card.height || roomBelow >= roomAbove ? "below" : "above";
  const rawTop = placement === "below" ? target.top + target.height + GAP : target.top - GAP - card.height;
  const top = Math.min(Math.max(rawTop, MARGIN), Math.max(viewport.height - card.height - MARGIN, MARGIN));
  const left = Math.min(Math.max(target.left, MARGIN), Math.max(viewport.width - card.width - MARGIN, MARGIN));
  return { mode: "anchored", top, left, placement };
}
