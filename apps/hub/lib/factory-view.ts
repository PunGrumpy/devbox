import { createPreference } from "@/lib/view";

/** Whether the floor is drawn on the Factory page. */
export const floorPreference = createPreference(
  () => localStorage,
  "devbox.floor",
  [{ key: "shown" }, { key: "hidden" }]
);

/** The keys of the Factory page: the next of what needs a person, the one before it, and the floor. */
export const FACTORY_KEYS = { floor: "f", next: "j", previous: "k" } as const;
