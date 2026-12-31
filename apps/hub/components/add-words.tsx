"use client";

import type { PropsWithChildren } from "react";

import { hub } from "@/components/has-hub";
import { ThingChips } from "@/components/thing-chips";
import type { useAddLists, SearchPhase } from "@/components/use-add-lists";
import type { useMise } from "@/components/use-mise";
import type { offersOf, Place } from "@/lib/add-offers";
import { fromWords, fullNameOf, miseWords } from "@/lib/add-picks";
import { countText, listed } from "@/lib/count";
import type { OthersPlace, WhyNotOther } from "@/lib/other-tools";

import type { Thing } from "../../../packages/machine/src/setup";

const NAMED = 6;

const LINE = "text-muted px-3 py-2 leading-normal wrap-anywhere";

const LINK =
  "text-fg decoration-line hover:decoration-muted cursor-pointer underline underline-offset-2";

const SEARCH_WORDS = {
  answered: null,
  down: "skills.sh is not answering. A skill can still be named as owner/repo or owner/repo@skill.",
  idle: null,
  searching: "Searching skills.sh…",
  "signed-out": "You are signed out of this hub, so it did not ask skills.sh.",
  slow: "skills.sh is slow to answer. Still waiting for it.",
} satisfies Record<SearchPhase, string | null>;

const someNames = (things: readonly Thing[]) => {
  const names = things.map(fullNameOf);

  return names.length > NAMED + 1
    ? listed([
        ...names.slice(0, NAMED),
        `${countText(names.length - NAMED)} more`,
      ])
    : listed(names);
};

const hasWords = (name: string, things: readonly Thing[]) =>
  things.length === 0 ? null : `${name} has ${someNames(things)} already.`;

type Shown = ReturnType<typeof offersOf>;

interface AlreadyProps {
  name: string;
  things: readonly Thing[];
}

/** What of the words typed the place has. */
export const Already = ({ name, things }: AlreadyProps) =>
  things.length === 0 ? null : (
    <p className={`${LINE} border-line border-b`}>{hasWords(name, things)}</p>
  );

interface NoneProps {
  isOwn: boolean;
  isTyped: boolean;
  shown: Shown;
}

/** Says at the top of the list that your machines have nothing the place lacks. */
export const NoneElsewhere = ({ isOwn, isTyped, shown }: NoneProps) =>
  isTyped || shown.groups[0]?.key === "fleet" ? null : (
    <p className={`${LINE} border-line border-b`}>
      {`Your ${isOwn ? "other " : ""}machines have nothing more.`}
    </p>
  );

interface TroubleProps extends Omit<ReturnType<typeof useMise>, "mise"> {
  isTyped: boolean;
}

/** Says that the tools mise knows are on their way, or did not come. */
export const MiseTrouble = ({
  again,
  isComing,
  isFailed,
  isTyped,
}: TroubleProps) => {
  if (isFailed) {
    return (
      <p className={LINE}>
        The list of the tools mise knows did not load, so only devbox&apos;s own
        tools show here.{" "}
        <button
          className={LINK}
          onClick={() => {
            void again();
          }}
          type="button"
        >
          Load it again
        </button>
      </p>
    );
  }

  return isComing && isTyped ? (
    <p className={LINE}>Loading the tools mise knows…</p>
  ) : null;
};

interface OffProps {
  id: string;
  name: string;
  off: WhyNotOther;
  others: OthersPlace;
}

/** Why the greyed rows of the list take no tick, and what a person can do about it. */
export const OffWords = ({ id, name, off, others: { behind } }: OffProps) => {
  const { RunOn } = hub();

  if (off === null) {
    return null;
  }

  return (
    <p id={id}>
      {off === "behind" && behind !== null ? (
        <>
          {behind === name ? behind : `${behind} installs it, and`} runs an
          older devbox, which takes only the tools on devbox&apos;s own list.{" "}
          <RunOn command="devbox update" name={behind} /> first.
        </>
      ) : (
        `${name} has as many tools from mise as one machine takes. Take one out to add another.`
      )}
    </p>
  );
};

interface BeforeProps {
  hasSkills: boolean;
  isAll: boolean;
  /** Whether the place did not say which skills are on it. */
  isUnsaid: boolean;
  onAll: () => void;
  place: Pick<Place, "name">;
  told: ReturnType<typeof useAddLists>;
}

/** What there is to know while nothing is typed. */
export const BeforeWords = ({
  hasSkills,
  isAll,
  isUnsaid,
  onAll,
  place: { name },
  told: { again, isComing, isFailed },
}: BeforeProps) => (
  <>
    {isComing ? (
      <p className={LINE}>Reading which skills your machines have…</p>
    ) : null}
    {isFailed ? (
      <p className={LINE}>
        The hub did not say which skills your machines have, so only the ones
        chosen for them can show here.{" "}
        <button
          className={LINK}
          onClick={() => {
            void again();
          }}
          type="button"
        >
          Try again
        </button>
      </p>
    ) : null}
    {isUnsaid ? (
      <p className={LINE}>
        {`${name} did not say which skills are on it, so it may have one of these already.`}
      </p>
    ) : null}
    <p className={LINE}>
      {hasSkills ? (
        <>
          Type to find more, also on skills.sh and among the tools mise knows,
          or name a skill as{" "}
          <span className="text-fg font-mono text-xs">owner/repo@skill</span>.
        </>
      ) : (
        "Type to find more, also among the tools mise knows."
      )}{" "}
      {isAll ? null : (
        <button className={LINK} onClick={onAll} type="button">
          Show everything on devbox&apos;s own list
        </button>
      )}
    </p>
  </>
);

interface AfterProps {
  name: string;
  phase: SearchPhase;
  query: string;
  shown: Shown;
}

const answerWords = ({ name, phase, query, shown }: AfterProps) => {
  const { already, alreadyFound, groups } = shown;
  const has = hasWords(name, alreadyFound);
  const typed = query.trim();

  if (groups.length + already.length + alreadyFound.length === 0) {
    return phase === "answered"
      ? `Nothing matches “${typed}”. Name a skill as owner/repo or owner/repo@skill.`
      : `Nothing here holds “${typed}”.`;
  }

  return phase === "answered" && groups.at(-1)?.key !== "skill"
    ? (has ?? `skills.sh has nothing more for “${typed}”.`)
    : has;
};

/** What came of the words typed, where the rows do not say it. */
export const AfterWords = (props: AfterProps) => (
  <p className={`${LINE} empty:hidden`}>
    {SEARCH_WORDS[props.phase] ?? answerWords(props)}
  </p>
);

interface PickedProps extends PropsWithChildren {
  hasSkills: boolean;
  onEmpty: () => void;
  onTakeOut: (thing: Thing) => void;
  things: readonly Thing[];
}

/** All that is picked, and what a person should know of it. */
export const Picked = ({
  children,
  hasSkills,
  onEmpty,
  onTakeOut,
  things,
}: PickedProps) => {
  const from = fromWords(things);
  const mise = miseWords(things);
  const isEmpty = things.length === 0;

  return (
    <>
      <output className="sr-only">
        {isEmpty
          ? null
          : `${countText(things.length)} picked: ${someNames(things)}.`}
      </output>
      {isEmpty ? null : (
        <ThingChips
          label="Picked"
          onEmpty={onEmpty}
          onTakeOut={onTakeOut}
          things={things}
        />
      )}
      {mise === null ? null : <p className="text-muted">{mise}</p>}
      {from === null ? null : <p className="text-muted">{from}</p>}
      {children}
      {isEmpty && hasSkills ? (
        <p className="text-muted">
          Only the words you type here leave the hub.
        </p>
      ) : null}
    </>
  );
};
