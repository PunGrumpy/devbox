import { countWords } from "@/lib/host";
import { APART } from "@/lib/stage";
import type { Look } from "@/lib/topology-links";

const LOOK_WORDS = [
  { look: "known", word: "Known" },
  { look: "may", word: "May be open" },
  { look: "broken", word: "Broken" },
] as const satisfies readonly { look: Look; word: string }[];

interface LegendProps {
  /** How the lines on the map look now. */
  looks: ReadonlySet<Look>;
  /** How many lines between the boxes have no room. */
  unseen?: number;
}

/** What each look of a line means. */
export const Legend = ({ looks, unseen = 0 }: LegendProps) => (
  <ul
    aria-hidden="true"
    className="topology-tool topology-legend text-muted gap-4 text-xs empty:hidden"
    {...{ [APART]: "" }}
  >
    {LOOK_WORDS.map(({ look, word }) =>
      looks.has(look) ? (
        <li className="flex items-center gap-2" data-look={look} key={look}>
          <svg aria-hidden="true" className="h-3 w-6" viewBox="0 0 24 12">
            <path className="topology-line" d="M1 6h20" />
            <path className="topology-head" d="m16 1.5 5 4.5-5 4.5" />
          </svg>
          {word}
        </li>
      ) : null
    )}
    {unseen === 0 ? null : <li>{countWords(unseen, "more line")}</li>}
  </ul>
);
