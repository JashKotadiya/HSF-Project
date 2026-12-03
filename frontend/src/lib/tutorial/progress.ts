import { TOUR_VERSION } from "@/lib/tutorial/steps";

/** What the person did with the tour last time: finished it, or skipped it. */
export type TourStatus = "completed" | "dismissed";

/** The small part of the browser storage interface the tour needs. */
export type TourStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Progress belongs to one account and one tour version. */
export const progressKey = (userId: string, version: number = TOUR_VERSION) => `hsf-tour:v${version}:${userId}`;

/**
 * The browser's local storage, or null when it is missing or blocked (private windows,
 * disabled site data). The tour then still works for the current visit; it just cannot
 * remember anything between visits.
 */
export function browserStorage(): TourStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Never throws. Anything that is not a known status counts as "not seen yet". */
export function readStatus(storage: TourStorage | null, userId: string, version: number = TOUR_VERSION): TourStatus | null {
  if (!storage) return null;
  try {
    const value = storage.getItem(progressKey(userId, version));
    return value === "completed" || value === "dismissed" ? value : null;
  } catch {
    return null;
  }
}

/** Returns whether the status was saved. Never throws. */
export function writeStatus(storage: TourStorage | null, userId: string, status: TourStatus, version: number = TOUR_VERSION): boolean {
  if (!storage) return false;
  try {
    storage.setItem(progressKey(userId, version), status);
    return true;
  } catch {
    return false;
  }
}
