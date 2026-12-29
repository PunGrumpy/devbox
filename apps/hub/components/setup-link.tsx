"use client";

import { useId, useMemo, useState, useSyncExternalStore } from "react";

import { Input } from "@/components/form";
import { BusyLabel, PANEL, PRIMARY, Section } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { Refusal, SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { ThingMark, ThingName, useOneStop } from "@/components/setup-things";
import { Ticked, TickThing } from "@/components/setup-tick";
import {
  CHIPS,
  SETUP_GRID,
  SETUP_MAIN,
  SETUP_SIDE,
} from "@/components/setups-frame";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { router } from "@/lib/route";
import {
  chipWords,
  fillingOf,
  getsWords,
  linkedOf,
  linkWords,
  makingOf,
  proposedOf,
  shareWords,
} from "@/lib/setups-form";
import type { Linked, LinkGroup } from "@/lib/setups-form";
import { restartWords } from "@/lib/setups-lines";
import type { Answers, Linking } from "@/lib/setups-link";
import { freeName, nameToAsk, nameWhyNot } from "@/lib/setups-name";
import { setupsStore } from "@/lib/setups-store";
import { handOut, takersOf } from "@/lib/setups-takers";
import { setupOf } from "@/lib/setups-view";
import { getNow, getServerNow, subscribe } from "@/lib/store";

import type { Setup } from "../../../packages/machine/src/setup";

const LIST = `${PANEL} grid gap-px [--fill:var(--line)] overflow-hidden @2xl:grid-cols-2`;

interface ChipsProps {
  machines: readonly Machine[];
  now: number;
  onToggle: (name: string) => void;
  picked: ReadonlySet<string>;
  setups: readonly Setup[];
}

const Chips = ({ machines, now, onToggle, picked, setups }: ChipsProps) => {
  const { onKeyDownCapture, stopAt } = useOneStop(
    machines.map(({ name }) => name)
  );

  return (
    <Section title="Which machines share it">
      <ul className={CHIPS} onKeyDownCapture={onKeyDownCapture}>
        {machines.map((machine) => {
          const { name } = machine;
          const isOn = picked.has(name);
          const isTaken = setupOf(setups, name) !== null;

          return (
            <li className="flex min-w-0" key={name}>
              <Ticked
                className={`edge rounded-panel min-h-14.5 flex-1 gap-3 px-3 py-2 ${isOn ? "[--edge-line:var(--fg)]" : "text-muted"}`}
                isOff={isTaken}
                isOn={isOn}
                onToggle={() => {
                  onToggle(name);
                }}
                stop={stopAt(name)}
              >
                <span className="flex min-w-0 flex-col">
                  <Clipped className="font-heading text-sm">{name}</Clipped>
                  <Clipped className="text-muted text-xs">
                    {chipWords(machine, setups, now)}
                  </Clipped>
                </span>
              </Ticked>
            </li>
          );
        })}
      </ul>
    </Section>
  );
};

interface RowsProps {
  linked: Linked;
  onAnswer: (rows: readonly Linking[], to: Linking["to"]) => void;
}

const GroupList = ({
  group: { rows, title },
  linked,
  onAnswer,
}: RowsProps & { group: LinkGroup }) => {
  const { onKeyDownCapture, stopAt } = useOneStop(rows.map(({ key }) => key));
  const free = rows.filter(({ isFixed, why }) => !isFixed && why === null);
  const isAnyOn = free.some(({ to }) => to === "all");

  return (
    <Section
      action={
        free.length < 2 ? null : (
          <button
            aria-label={`${isAnyOn ? "Untick" : "Tick"} all: ${title}`}
            className={`${TEXT_LINK} text-sm`}
            onClick={() => {
              onAnswer(free, isAnyOn ? "there" : "all");
            }}
            type="button"
          >
            {isAnyOn ? "Untick all" : "Tick all"}
          </button>
        )
      }
      count={rows.length}
      title={title}
    >
      <ul className={LIST} onKeyDownCapture={onKeyDownCapture}>
        {rows.map((row) => (
          <li className="bg-page flex min-w-0" key={row.key}>
            {row.isFixed ? (
              <span className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 py-1">
                <ThingMark thing={row.thing} />
                <span className="min-w-0 flex-1">
                  <ThingName thing={row.thing} />
                </span>
                <span className="text-muted max-w-1/2 shrink-0 text-right text-xs leading-tight text-balance wrap-anywhere">
                  {linkWords(row, linked)}
                </span>
              </span>
            ) : (
              <TickThing
                isOn={row.to === "all"}
                note={linkWords(row, linked)}
                onToggle={() => {
                  onAnswer([row], row.to === "all" ? "there" : "all");
                }}
                stop={stopAt(row.key)}
                thing={row.thing}
              />
            )}
          </li>
        ))}
        {rows.length % 2 === 0 ? null : (
          <li aria-hidden="true" className="bg-page @max-2xl:hidden" />
        )}
      </ul>
    </Section>
  );
};

const Alike = ({
  rows,
  title,
}: {
  rows: readonly Linking[];
  title: string;
}) => {
  const [isOpen, setIsOpen] = useState(false);

  return rows.length === 0 ? null : (
    <section className="flex flex-col gap-3">
      <button
        aria-expanded={isOpen}
        className="group font-heading flex min-h-8 w-fit cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11"
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        type="button"
      >
        <ChevronIcon className="text-muted group-hover:text-fg size-3 shrink-0 rotate-90 transition-[color] duration-(--speed-quick) group-aria-expanded:rotate-180" />
        {title}
        <span className="text-muted font-normal tabular-nums">
          {rows.length}
        </span>
      </button>
      {isOpen ? (
        <ul className={LIST}>
          {rows.map(({ key, thing }) => (
            <li
              className="bg-page flex min-h-11 min-w-0 items-center gap-2 px-3 py-1"
              key={key}
            >
              <ThingMark thing={thing} />
              <ThingName thing={thing} />
            </li>
          ))}
          {rows.length % 2 === 0 ? null : (
            <li aria-hidden="true" className="bg-page @max-2xl:hidden" />
          )}
        </ul>
      ) : null}
    </section>
  );
};

interface SideProps {
  into: Setup | null;
  linked: Linked;
  machines: readonly Machine[];
  picked: readonly Machine[];
  setups: readonly Setup[];
}

type Sharing =
  | { readonly kind: "idle" | "sending" }
  | { readonly kind: "refused"; readonly why: string };

const useShare = ({ into, linked, machines }: SideProps) => {
  const [sharing, setSharing] = useState<Sharing>({ kind: "idle" });

  const keep = async (name: string) => {
    if (into === null) {
      return await setupsStore.share(makingOf(linked, name));
    }

    return await setupsStore.edit(into.id, fillingOf(linked));
  };

  return {
    share: async (name: string) => {
      setSharing({ kind: "sending" });

      const isHere = router.stay();
      const takers = takersOf(linked.draft, machines, linked.draft.things);
      const outcome = await keep(name);

      if (!outcome.ok) {
        setSharing({ kind: "refused", why: outcome.message });

        return;
      }

      setSharing({ kind: "idle" });
      handOut(takers);

      if (isHere()) {
        router.navigate(
          { id: outcome.value.id, kind: "setup" },
          { replace: true }
        );
      }
    },
    sharing,
  };
};

const Side = (props: SideProps) => {
  const { into, linked, picked, setups } = props;
  const id = useId();
  const may = useMay();
  const [typed, setTyped] = useState(() => freeName(setups));
  const [isTried, setIsTried] = useState(false);
  const { share, sharing } = useShare(props);
  const isSending = sharing.kind === "sending";
  const problem = into === null ? nameWhyNot(typed, null, setups) : undefined;
  const isReady = picked.length > 0 && problem === undefined;

  const ends = restartWords(
    linked.takers.filter(({ isReady: takes }) => takes)
  );

  return (
    <form
      className={`${PANEL} flex flex-col gap-4 p-4 @3xl:sticky @3xl:top-4`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setIsTried(true);

        if (isReady && !isSending) {
          void share(nameToAsk(typed));
        }
      }}
    >
      {into === null ? (
        <Input
          id={id}
          label="Name"
          onChange={setTyped}
          placeholder="Everyday"
          problem={problem}
          readOnly={isSending}
          shown={isTried || typed !== ""}
          value={typed}
        />
      ) : null}
      {picked.length === 0 ? null : (
        <ul className="divide-line -my-2 divide-y">
          {picked.map((machine) => (
            <li className="flex min-w-0 flex-col py-2" key={machine.name}>
              <Clipped className="font-heading text-sm">{machine.name}</Clipped>
              <span className="text-muted text-xs wrap-anywhere">
                {getsWords(machine, linked)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted text-sm">Nothing comes off any machine.</p>
      {ends === null ? null : (
        <p className="flex items-start gap-2 text-sm">
          <SeverityMark severity="warning" />
          <span className="min-w-0 wrap-anywhere">{ends}</span>
        </p>
      )}
      {sharing.kind === "refused" ? (
        <p className="text-sm">
          <Refusal>{sharing.why}</Refusal>
        </p>
      ) : null}
      <button
        aria-busy={isSending}
        aria-disabled={isSending || !isReady || !may("add-setup")}
        className={PRIMARY}
        type="submit"
      >
        <BusyLabel
          busy={isSending}
          idle={shareWords(picked)}
          working="Saving…"
        />
      </button>
    </form>
  );
};

interface SetupLinkProps {
  /** The setup that only keeps files until now and takes the machines, or null for a new one. */
  into: Setup | null;
  machines: readonly Machine[];
  /** The machines it opens with, where an address names them. */
  named?: readonly string[];
  setups: readonly Setup[];
}

const NOBODY: readonly string[] = [];

/**
 * Links machines: which ones share a setup, and of what each has, what all of them get and what stays
 * where it is. It takes nothing off, and changes no machine before the press.
 */
export const SetupLink = ({
  into,
  machines,
  named = NOBODY,
  setups,
}: SetupLinkProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);
  const [answers, setAnswers] = useState<Answers>(new Map());

  const [names, setNames] = useState<ReadonlySet<string>>(
    () => new Set(proposedOf(machines, setups, named))
  );

  const picked = useMemo(
    () =>
      machines.filter(
        ({ name }) => names.has(name) && setupOf(setups, name) === null
      ),
    [machines, names, setups]
  );

  const linked = useMemo(
    () => linkedOf(picked, answers, into),
    [answers, into, picked]
  );

  const onAnswer = (rows: readonly Linking[], to: Linking["to"]) => {
    setAnswers(
      new Map([...answers, ...rows.map(({ key }) => [key, to] as const)])
    );
  };

  const [first] = picked;

  return (
    <>
      {into === null ? (
        <h1 className="font-heading text-lg">New setup</h1>
      ) : null}
      <div className={SETUP_GRID}>
        <div className={`${SETUP_MAIN} flex flex-col gap-6`}>
          <Chips
            machines={machines}
            now={now}
            onToggle={(name) => {
              const next = new Set(names);

              if (!next.delete(name)) {
                next.add(name);
              }

              setNames(next);
            }}
            picked={new Set(picked.map(({ name }) => name))}
            setups={setups}
          />
          {linked.groups.map((group) => (
            <GroupList
              group={group}
              key={group.key}
              linked={linked}
              onAnswer={onAnswer}
            />
          ))}
          <Alike
            rows={linked.alike}
            title={
              picked.length === 1 && first !== undefined
                ? `What ${first.name} has`
                : "The same already"
            }
          />
        </div>
        <div className={`${SETUP_SIDE} self-stretch`}>
          <Side
            into={into}
            linked={linked}
            machines={machines}
            picked={picked}
            setups={setups}
          />
        </div>
      </div>
    </>
  );
};
