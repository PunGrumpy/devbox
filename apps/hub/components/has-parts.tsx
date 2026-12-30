"use client";

import { useId, useRef, useState } from "react";
import type { PropsWithChildren, ReactNode, RefObject } from "react";

import { hub } from "@/components/has-hub";
import { countText } from "@/lib/count";
import type { HereSkill, HereThing } from "@/lib/has";
import type { Tick } from "@/lib/recipe";
import { ownerOf, repoOf, skillOf } from "@/lib/skills";

const LOGO = 16;

const FEW = 24;

type Head = RefObject<HTMLButtonElement | null>;

/** What a page does to take a thing off, or null where the person or the machine may not. */
export interface TakeOff {
  readonly onTakeOff: (tick: Tick) => void;
  /** What it asks first. */
  readonly wordsFor: (tick: Tick) => string;
}

interface FoldProps {
  children: (head: Head) => ReactNode;
  count: number;
  label: string;
  words: string;
}

/** A row of the panel: what it holds, how many and a line about them. It opens in place. */
export const Fold = ({ children, count, label, words }: FoldProps) => {
  const { ChevronIcon, isByKey } = hub();
  const head = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [hasOpened, setHasOpened] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isStill, setIsStill] = useState(false);

  return (
    <li className="min-w-0">
      <div className="hover:bg-fg/4 relative flex min-h-11 min-w-0 items-center gap-3 px-3 py-2 text-sm transition-[background-color] duration-(--speed-quick)">
        <button
          aria-controls={hasOpened ? id : undefined}
          aria-expanded={isOpen}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
          onClick={() => {
            setIsStill(isByKey());
            setHasOpened(true);
            setIsOpen(!isOpen);
          }}
          ref={head}
          type="button"
        >
          <ChevronIcon
            className={`text-muted size-3 shrink-0 ${isStill ? "" : "transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none"} ${isOpen ? "rotate-180" : "rotate-90"}`}
          />
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 py-1 leading-normal">
            <span className="font-heading min-w-20 shrink-0">
              {label}{" "}
              <span className="text-muted ml-1 font-normal tabular-nums">
                {countText(count)}
              </span>
            </span>{" "}
            <span className="text-muted min-w-0 flex-[1_1_16rem] wrap-anywhere">
              {words}
            </span>
          </span>
        </button>
      </div>
      {hasOpened ? (
        <div
          className={`grid grid-cols-[minmax(0,1fr)] ${isStill ? "" : "transition-[grid-template-rows] duration-(--speed-enter) ease-(--ease-out) motion-reduce:transition-none starting:grid-rows-[0fr]"} ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
          id={id}
          inert={!isOpen}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="flex flex-col gap-2 px-3 pt-1 pb-3">
              {children(head)}
            </div>
          </div>
        </div>
      ) : null}
    </li>
  );
};

interface OffMenuProps {
  head: Head;
  name: string;
  takeOff: TakeOff | null;
  tick: Tick | null;
}

const OffMenu = ({ head, name, takeOff, tick }: OffMenuProps) => {
  const { Ask, MoreMenu } = hub();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [phase, setPhase] = useState<"asking" | "sent" | null>(null);

  if (takeOff === null || tick === null) {
    return null;
  }

  return (
    <>
      <MoreMenu
        asking={phase === "asking"}
        busy={false}
        choices={[
          {
            key: "off",
            label: "Take it off…",
            onSelect: () => {
              setPhase("asking");
            },
          },
        ]}
        name={name}
        onTakeBack={() => {
          setPhase(null);
        }}
        ref={setAnchor}
      />
      <Ask
        anchor={anchor}
        confirmLabel="Take it off"
        message={takeOff.wordsFor(tick)}
        onCancel={() => {
          setPhase(null);
        }}
        onConfirm={() => {
          setPhase("sent");
          takeOff.onTakeOff(tick);
          head.current?.focus({ preventScroll: true });
        }}
        open={phase === "asking"}
        sending={phase === "sent"}
      />
    </>
  );
};

const GRID =
  "grid grid-cols-[minmax(0,1fr)] gap-px overflow-hidden [--fill:var(--line)] @2xl:grid-cols-2";

interface ListProps<Row> {
  children: (row: Row) => ReactNode;
  label: string;
  rows: readonly Row[];
}

const List = <Row,>({ children, label, rows }: ListProps<Row>) => {
  const { PANEL, ShowAll, SMALL_ACTION } = hub();
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const first = rows.slice(0, FEW);

  return (
    <>
      <ul aria-label={label} className={`${PANEL} ${GRID}`} id={id}>
        {(isOpen ? rows : first).map(children)}
      </ul>
      <ShowAll
        className={`${SMALL_ACTION} self-start`}
        list={id}
        toggle={{
          isOpen,
          all: rows.length,
          first: first.length,
          onOpen: setIsOpen,
        }}
        what={label.toLowerCase()}
      />
    </>
  );
};

const Cell = ({ children }: PropsWithChildren) => (
  <li className="bg-surface flex min-h-11 min-w-0 items-center gap-2 py-1 pr-2 pl-3 text-sm @2xl:last:odd:col-span-2">
    {children}
  </li>
);

const Note = ({ words }: { words: readonly (string | null)[] }) => {
  const { Clipped } = hub();
  const said = words.filter((word) => word !== null).join(", ");

  return said === "" ? null : (
    <span className="text-muted max-w-1/2 shrink-0 text-xs tabular-nums last:pr-1">
      <Clipped>{said}</Clipped>
    </span>
  );
};

interface ThingsProps {
  head: Head;
  label: string;
  takeOff: TakeOff | null;
  things: readonly HereThing[];
}

/** What a machine has of one kind. */
export const Things = ({ head, label, takeOff, things }: ThingsProps) => {
  const { Clipped, Logo } = hub();

  return (
    <List label={label} rows={things}>
      {({ id, name, note, tick, version }) => (
        <Cell key={id}>
          <Logo id={id} name={name} size={LOGO} slot />
          <span className="min-w-0 flex-1">
            <Clipped>{name}</Clipped>
          </span>
          <Note words={[version, note]} />
          <OffMenu head={head} name={name} takeOff={takeOff} tick={tick} />
        </Cell>
      )}
    </List>
  );
};

interface SkillsHereProps {
  /** How many skills the machine says it has, or null where it does not say. */
  count: number | null;
  head: Head;
  machine: string;
  skills: readonly HereSkill[];
  takeOff: TakeOff | null;
}

const aboutSkills = (machine: string, count: number | null, named: number) => {
  if (named === 0) {
    return `None of them was chosen here, so the hub cannot name them.`;
  }

  return count !== null && count > named
    ? `Chosen for ${machine}. The hub cannot name the others.`
    : null;
};

/** The skills of a machine that the hub can name, which are the chosen ones. */
export const SkillsHere = ({
  count,
  head,
  machine,
  skills,
  takeOff,
}: SkillsHereProps) => {
  const { Clipped, OwnerPicture } = hub();
  const about = aboutSkills(machine, count, skills.length);

  return (
    <>
      {about === null ? null : (
        <p className="text-muted text-sm wrap-anywhere">{about}</p>
      )}
      {skills.length === 0 ? null : (
        <List label="Skills" rows={skills}>
          {({ note, ref, tick }) => (
            <Cell key={ref}>
              <span className="flex w-6 shrink-0 justify-center">
                <OwnerPicture lit owner={ownerOf(ref)} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <Clipped>{skillOf(ref) ?? "Every skill"}</Clipped>
                <Clipped className="text-muted text-xs">{repoOf(ref)}</Clipped>
              </span>
              <Note words={[note]} />
              <OffMenu
                head={head}
                name={skillOf(ref) ?? repoOf(ref)}
                takeOff={takeOff}
                tick={tick}
              />
            </Cell>
          )}
        </List>
      )}
    </>
  );
};
