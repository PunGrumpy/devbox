/**
 * Where a piece of work stands on the Factory page: on a machine's Board, with its agent, in a pull
 * request, or merged. An address can name one of them.
 */
export const STATIONS = ["board", "agent", "pull-request", "merged"] as const;

export type Station = (typeof STATIONS)[number];

/** What each station is called. */
export const STATION_LABEL = {
  agent: "With an agent",
  board: "Board",
  merged: "Merged",
  "pull-request": "Pull request",
} satisfies Record<Station, string>;
