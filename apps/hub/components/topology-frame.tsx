import type { PropsWithChildren } from "react";

import { APART } from "@/lib/stage";
import type { Look } from "@/lib/topology-links";

/** What the map's search field finds, which is also its placeholder. */
export const FIND_LABEL = "Find on the map";

/** The line over the map: what is on it at the left, and the field that finds a thing at the right. */
export const MapBar = ({ children }: PropsWithChildren) => (
  <div className="border-line flex h-12 items-center justify-between gap-3 border-b px-4">
    {children}
  </div>
);

/** What lies on the stage at its foot, 32 px tall, and does not move with the map. */
export const TOOL =
  "topology-tool bg-surface border-line rounded-row absolute bottom-3 h-8 items-center border text-xs";

const LOOK_WORDS = [
  { look: "known", word: "Known" },
  { look: "may", word: "May be open" },
  { look: "broken", word: "Broken" },
] as const satisfies readonly { look: Look; word: string }[];

/** What each look of a line means. */
export const Legend = ({ hasBroken }: { hasBroken: boolean }) => (
  <ul
    aria-hidden="true"
    className={`${TOOL} text-muted left-3 gap-4 px-3`}
    {...{ [APART]: "" }}
  >
    {LOOK_WORDS.map(({ look, word }) =>
      look === "broken" && !hasBroken ? null : (
        <li
          className={`flex items-center gap-2 ${look === "broken" ? "text-destructive" : ""}`}
          key={look}
        >
          <svg
            aria-hidden="true"
            className="h-2 w-5"
            data-look={look}
            viewBox="0 0 20 8"
          >
            <path d="M0 4h20" />
          </svg>
          {word}
        </li>
      )
    )}
  </ul>
);
