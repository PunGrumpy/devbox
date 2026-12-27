/**
 * The hero plays one story on a loop: someone opens New machine, runs its one command on their
 * server, pastes a repo, and the project goes live there. The page's HTML shows the end of it, so
 * nothing changes when script arrives, and the loop starts by resting on that.
 */
export const BEATS = [
  { cursor: null, ms: 2400, name: "live" },
  { cursor: "new", ms: 900, name: "reach" },
  { cursor: "new-machine", ms: 900, name: "menu" },
  { cursor: "make", ms: 1250, name: "naming" },
  { cursor: "make", ms: 1050, name: "minted" },
  { cursor: null, ms: 900, name: "pasted" },
  { cursor: null, ms: 900, name: "running" },
  { cursor: "new-project", ms: 1300, name: "joined" },
  { cursor: null, ms: 700, name: "repo" },
  { cursor: "deploy", ms: 1500, name: "read" },
  { cursor: null, ms: 900, name: "build" },
  { cursor: null, ms: 500, name: "start" },
  { cursor: null, ms: 900, name: "check" },
  { cursor: null, ms: 600, name: "switch" },
  { cursor: null, ms: 700, name: "settle" },
] as const;

export type Beat = (typeof BEATS)[number]["name"];

/** Where the page's HTML stands, and where it stays for a person who asks for less motion. */
export const RESTING = 0;

const indexOf = (beat: Beat) => BEATS.findIndex(({ name }) => name === beat);

/** Whether the beat at `now` is one of those from `from` to `to`, which may run over the loop's end. */
export const covers = (from: number, to: number, now: number) =>
  from <= to ? from <= now && now <= to : now >= from || now <= to;

/** The attributes of something the picture shows from one beat to another, and hides outside them. */
export const during = (from: Beat, to: Beat = from) => {
  const beats = [indexOf(from), indexOf(to)] as const;

  return {
    "data-beats": beats.join(" "),
    "data-on": covers(...beats, RESTING) ? "" : undefined,
  };
};
