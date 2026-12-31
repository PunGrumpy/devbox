import { skillRefOf } from "@/lib/skills";

const COMPACT = new Intl.NumberFormat("en", { notation: "compact" });

/** How many times a skill was installed, in a few characters: `96k installs`, `1 install`. */
export const installsWords = (installs: number) =>
  `${COMPACT.format(installs).toLowerCase()} ${installs === 1 ? "install" : "installs"}`;

/** The ref typed text names, so it can be added without a search, or null. */
export const typedRef = (text: string) => skillRefOf(text.trim());
