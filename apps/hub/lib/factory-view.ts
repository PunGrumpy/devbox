import { createPreference } from "@/lib/view";

/** Whether the floor is drawn on the Factory page. */
export const floorPreference = createPreference(
  () => localStorage,
  "devbox.floor",
  [{ key: "shown" }, { key: "hidden" }]
);

/** Whether the places on that floor have their names over them. */
export const labelsPreference = createPreference(
  () => localStorage,
  "devbox.floor-labels",
  [{ key: "shown" }, { key: "hidden" }]
);

/** Whether what moves by itself on that floor does. */
export const motionPreference = createPreference(
  () => localStorage,
  "devbox.floor-motion",
  [{ key: "moving" }, { key: "paused" }]
);

/** The keys of the Factory page: the next of what needs a person, the one before it, and the floor's. */
export const FACTORY_KEYS = {
  floor: "f",
  labels: "l",
  next: "j",
  pause: "p",
  previous: "k",
  screen: "w",
  tour: "t",
} as const;
