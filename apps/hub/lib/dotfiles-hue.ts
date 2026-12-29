import { DEVBOX_ID } from "@/lib/dotfiles";

const HUES = [
  "#4f9d74",
  "#c9973a",
  "#d6743b",
  "#8a6fd0",
  "#5b7fd6",
  "#3c9ba6",
  "#c65f7f",
] as const;

const DEVBOX_HUE = "#8a8378";
const NEW_HUE = "#5b7fd6";

const HEX = 16;
const DIGITS = 6;

/** The color a set's picture stands on, which its id decides, so it is the same for everybody. */
export const hueOf = (id: string) => {
  if (id === DEVBOX_ID) {
    return DEVBOX_HUE;
  }

  const number = Number.parseInt(id.slice(0, DIGITS), HEX);

  return Number.isNaN(number)
    ? NEW_HUE
    : (HUES[number % HUES.length] ?? NEW_HUE);
};
