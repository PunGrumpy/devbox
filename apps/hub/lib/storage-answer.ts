import { roomText } from "@/lib/disk-size";
import { heroOf } from "@/lib/storage-hero";
import { isLost } from "@/lib/storage-view";
import type { Seen } from "@/lib/storage-view";
import { endedWords } from "@/lib/storage-words";

const ANSWERED: ReadonlySet<Seen["view"]["kind"]> = new Set([
  "cleared",
  "clearing",
  "ended",
]);

/** Why a clear of one machine did not start, or that nobody knows what went with it, or null. */
export const troubleOf = ({ machine: { name }, standing, view }: Seen) => {
  if (standing.clearing?.phase === "refused") {
    return standing.clearing.message;
  }

  return view.kind === "ended" && isLost(view)
    ? endedWords(name, view.ok)
    : null;
};

/** What a press on Clear space asks. */
export const askWords = ({ back, hasUnsized, machine: { name } }: Seen) =>
  `Clear ${back > 0 || !hasUnsized ? roomText(back) : "space"} on ${name}?`;

/** How a clear of one machine goes or went, or null where there is none to speak of. */
export const answerOf = (seen: Seen) => {
  if (!ANSWERED.has(seen.view.kind)) {
    return null;
  }

  const { big, sub } = heroOf([seen]);

  return seen.view.kind === "cleared" ? `${big}. ${sub}` : `${big}.`;
};

/** What a machine's own page says of its storage, and what went wrong with a clear there. */
export const wordsOf = (seen: Seen) => {
  const { big, sub } = heroOf([seen]);

  return { big, sub, trouble: troubleOf(seen) };
};
