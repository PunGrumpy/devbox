"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Ask, useAnchor, useFocusNext } from "@/components/actions";
import {
  ACTION,
  QUIET_LINK,
  Section,
  UNDERLINED_LINK,
} from "@/components/frame";
import { Refusal } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { DiskBar } from "@/components/storage-parts";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { groupBack, groupsOf, roomText } from "@/lib/storage";
import { heroOf } from "@/lib/storage-hero";
import { getServerStandings, storageStore, wholeOf } from "@/lib/storage-store";
import { hasGoes, seenOf } from "@/lib/storage-view";
import type { Seen } from "@/lib/storage-view";
import {
  endedWords,
  keptWords,
  rowWords,
  tickedWords,
} from "@/lib/storage-words";

const STORAGE = hrefOf({ kind: "storage" });

const useSeen = (machine: Machine, now: number) => {
  const standings = useSyncExternalStore(
    storageStore.subscribe,
    storageStore.getStandings,
    getServerStandings
  );

  useEffect(() => {
    storageStore.join(machine);
    storageStore.settle(machine);
  }, [machine]);

  return useMemo(
    () => seenOf(machine, standings, now),
    [machine, now, standings]
  );
};

const Goes = ({ seen: { machine, standing } }: { seen: Seen }) => {
  const { storage } = machine;
  const { book, choices } = standing;
  const whole = wholeOf(book);

  return storage === undefined ? null : (
    <>
      <ul className="divide-line mt-2 divide-y text-sm">
        {groupsOf(storage.goes).map((group) => {
          const words = tickedWords(group, choices, whole);
          const back = groupBack(storage, group, choices, whole);

          return words === null ? null : (
            <li
              className="flex items-baseline justify-between gap-4 py-2"
              key={group.id}
            >
              <span className="min-w-0 wrap-anywhere">{words}</span>
              <span className="shrink-0 tabular-nums">
                {back === null ? "No size" : roomText(back)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-muted mt-2 text-xs leading-normal">
        {keptWords(storage.stays)}{" "}
        <PageLink className={UNDERLINED_LINK} href={STORAGE}>
          See each one
        </PageLink>
      </p>
    </>
  );
};

interface ClearButtonProps {
  className: string;
  seen: Seen;
}

const ClearButton = ({ className, seen }: ClearButtonProps) => {
  const { attach, element } = useAnchor();
  const [isAsking, setIsAsking] = useState(false);
  const { back, canClear, hasUnsized, machine } = seen;

  const size = back > 0 || !hasUnsized ? roomText(back) : "space";

  return (
    <>
      <button
        aria-disabled={!canClear}
        className={className}
        onClick={() => {
          setIsAsking(canClear && !isAsking);
        }}
        ref={attach}
        type="button"
      >
        Clear space
      </button>
      <Ask
        anchor={element}
        confirmLabel="Clear space"
        message={`Clear ${size} on ${machine.name}?`}
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={() => {
          setIsAsking(false);
          storageStore.clear([machine]);
        }}
        open={isAsking && canClear}
      >
        <Goes seen={seen} />
      </Ask>
    </>
  );
};

const ANSWERED: ReadonlySet<Seen["view"]["kind"]> = new Set([
  "cleared",
  "clearing",
  "ended",
]);

const troubleOf = ({ machine: { name }, standing, view }: Seen) => {
  if (standing.clearing?.phase === "refused") {
    return standing.clearing.message;
  }

  return view.kind === "ended" && (view.isLate || !view.ok)
    ? endedWords(name, view.ok)
    : null;
};

const answerOf = (seen: Seen) => {
  if (!ANSWERED.has(seen.view.kind)) {
    return null;
  }

  const { big, sub } = heroOf([seen]);

  return seen.view.kind === "cleared" ? `${big}. ${sub}` : `${big}.`;
};

const ViewStorage = () => (
  <PageLink className={UNDERLINED_LINK} href={STORAGE}>
    View storage
  </PageLink>
);

const Answer = ({ seen }: { seen: Seen }) => {
  const trouble = troubleOf(seen);
  const answer = answerOf(seen);

  if (trouble !== null) {
    return (
      <p className="text-sm">
        <Refusal>
          {trouble} <ViewStorage />
        </Refusal>
      </p>
    );
  }

  return (
    <p aria-live="polite" className="text-muted text-sm empty:hidden">
      {answer === null ? null : (
        <>
          {answer} <ViewStorage />
        </>
      )}
    </p>
  );
};

interface ClearSpaceProps {
  /** Where the row sets the button, how it draws it, and where it sets how that went. */
  cells: {
    readonly act: string;
    readonly button: string;
    readonly note: string;
  };
  machine: Machine;
  now: number;
}

/**
 * Clear space in a row about a full disk: the button, which asks first and says what goes, and how it
 * goes under the row. When the button goes, focus goes from it to the row's link, or to the answer in
 * a row that has none. A person who may not clear has the row alone.
 */
export const ClearSpace = ({ cells, machine, now }: ClearSpaceProps) => {
  const canClear = useMay()("clean");
  const seen = useSeen(machine, now);
  const isOffered = canClear && seen.view.kind === "ready";
  const next = useRef<HTMLElement>(null);

  useFocusNext(next, isOffered);

  return (
    <>
      <span className={cells.act}>
        {isOffered ? (
          <ClearButton className={cells.button} seen={seen} />
        ) : null}
      </span>
      <div
        className={`${cells.note} outline-none`}
        ref={(node) => {
          next.current = node?.closest("li")?.querySelector("a") ?? node;
        }}
        tabIndex={-1}
      >
        <Answer seen={seen} />
      </div>
    </>
  );
};

const aboutOf = (seen: Seen, sub: string, now: number) => {
  const { machine, view } = seen;
  const { at = null, goes = [] } = machine.storage ?? {};

  if (view.kind !== "ready" || !seen.canClear || at === null) {
    return sub;
  }

  return `${rowWords(groupsOf(goes))}. Looked ${ago(at, now)}.`;
};

interface MachineStorageProps {
  /** Whether something above already offers to clear its space. */
  isOffered: boolean;
  machine: Machine;
  now: number;
}

/** What can come back on one machine, on its own page, and the way to all of it. */
export const MachineStorage = ({
  isOffered,
  machine,
  now,
}: MachineStorageProps) => {
  const canClear = useMay()("clean");
  const seen = useSeen(machine, now);
  const { filled, view } = seen;
  const next = useRef<HTMLDivElement>(null);

  const hasButton =
    canClear && !isOffered && view.kind === "ready" && hasGoes(seen);

  useFocusNext(next, hasButton);

  if (view.kind === "without") {
    return null;
  }

  const { big, sub } = heroOf([seen]);
  const trouble = troubleOf(seen);

  return (
    <Section
      action={
        <PageLink className={QUIET_LINK} href={STORAGE}>
          View storage
        </PageLink>
      }
      title="Storage"
    >
      <div className="flex flex-col gap-4">
        {filled === null ? null : <DiskBar filled={filled} />}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            aria-live={isOffered ? "off" : "polite"}
            className="min-w-0 outline-none"
            ref={next}
            tabIndex={-1}
          >
            <p className="text-sm tabular-nums">{big}</p>
            <p className="text-muted text-xs wrap-anywhere">
              {aboutOf(seen, sub, now)}
            </p>
          </div>
          {hasButton ? <ClearButton className={ACTION} seen={seen} /> : null}
        </div>
        {trouble === null ? null : (
          <p className="text-sm">
            <Refusal>{trouble}</Refusal>
          </p>
        )}
      </div>
    </Section>
  );
};
