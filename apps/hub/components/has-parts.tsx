"use client";

import { useEffect, useId, useRef, useState } from "react";
import type {
  PointerEvent,
  PropsWithChildren,
  ReactNode,
  RefObject,
} from "react";

import { hub } from "@/components/has-hub";
import { countText } from "@/lib/count";
import type { HereThing } from "@/lib/has";
import type { Stop } from "@/lib/one-stop";
import type { Tick } from "@/lib/recipe";

const LOGO = 16;

const FEW = 24;

/** The button a row opens with, where focus goes when what had it is gone. */
export type Head = RefObject<HTMLButtonElement | null>;

/** What a page does to take a thing off, or null where the person or the machine may not. */
export interface TakeOff {
  readonly onTakeOff: (tick: Tick) => void;
  /** What it asks first. */
  readonly wordsFor: (tick: Tick) => string;
}

const REST_MS = 150;

const useRest = (onRest: (() => void) | undefined) => {
  const timer = useRef(0);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    []
  );

  return {
    onPointerLeave: () => {
      window.clearTimeout(timer.current);
    },
    onPointerEnter: ({ pointerType }: PointerEvent) => {
      if (onRest !== undefined && pointerType !== "touch") {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(onRest, REST_MS);
      }
    },
  };
};

interface OpensProps {
  children: (head: Head, isOpen: boolean) => ReactNode;
  /** What tells the row from the others of its list, for a list that comes again. */
  name?: string;
  /** Called once a mouse rests on the row, and when it opens, for one that asks for what it holds. */
  onWant?: () => void;
  title: ReactNode;
  /** The title while it is open, for one that then says less. */
  titleOpen?: ReactNode;
}

/** A row that opens in place to what it holds. What it held once stays, shut away. */
export const Opens = ({
  children,
  name,
  onWant,
  title,
  titleOpen = title,
}: OpensProps) => {
  const { ChevronIcon, isByKey } = hub();
  const head = useRef<HTMLButtonElement>(null);
  const id = useId();
  const rest = useRest(onWant);
  const [hasOpened, setHasOpened] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isStill, setIsStill] = useState(false);

  return (
    <li className="min-w-0">
      <div
        className="hover:bg-fg/4 relative flex min-h-11 min-w-0 items-center gap-3 px-3 py-2 text-sm transition-[background-color] duration-(--speed-quick)"
        data-row={name}
        {...rest}
      >
        <button
          aria-controls={hasOpened ? id : undefined}
          aria-expanded={isOpen}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-(--focus)"
          onClick={() => {
            onWant?.();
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
          {isOpen ? titleOpen : title}
        </button>
      </div>
      {hasOpened ? (
        <div
          className={`grid grid-cols-[minmax(0,1fr)] ${isStill ? "" : "transition-[grid-template-rows] duration-(--speed-enter) ease-(--ease-out) motion-reduce:transition-none starting:grid-rows-[0fr]"} ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
          id={id}
          inert={!isOpen}
        >
          <div className="min-h-0 overflow-hidden">
            {children(head, isOpen)}
          </div>
        </div>
      ) : null}
    </li>
  );
};

interface FoldProps extends Pick<OpensProps, "children" | "onWant"> {
  /** Null where nobody knows how many. */
  count: number | null;
  label: string;
  words: string;
  /** The line while it is open, where what it holds says the rest. */
  wordsOpen?: string;
}

type FoldTitleProps = Pick<FoldProps, "count" | "label" | "words">;

const FoldTitle = ({ count, label, words }: FoldTitleProps) => (
  <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 py-1 leading-normal">
    <span className="font-heading min-w-20 shrink-0">
      {label}{" "}
      <span className="text-muted ml-1 font-normal tabular-nums">
        {count === null ? null : countText(count)}
      </span>
    </span>{" "}
    <span className="text-muted min-w-0 flex-[1_1_16rem] wrap-anywhere">
      {words}
    </span>
  </span>
);

/** A row of the panel: what it holds, how many and a line about them. It opens in place. */
export const Fold = ({
  children,
  onWant,
  words,
  wordsOpen = words,
  ...rest
}: FoldProps) => (
  <Opens
    onWant={onWant}
    title={<FoldTitle words={words} {...rest} />}
    titleOpen={<FoldTitle words={wordsOpen} {...rest} />}
  >
    {children}
  </Opens>
);

/** A repo's first letters, or an empty ring for what has none. */
export const Face = ({ repo }: { repo: string | null }) => {
  const { monogramOf } = hub();

  return repo === null ? (
    <span
      aria-hidden="true"
      className="border-muted/50 size-5 shrink-0 rounded-full border border-dashed"
    />
  ) : (
    <span
      aria-hidden="true"
      className="bg-fg/8 text-fg grid size-5 shrink-0 place-items-center rounded-full text-xs leading-none before:content-[attr(data-monogram)]"
      data-monogram={monogramOf(repo)}
    />
  );
};

/** How far the question before a thing comes off is. */
export type OffPhase = "asking" | "sent" | null;

interface OffAskProps {
  anchor: HTMLButtonElement | null;
  head: Head;
  phase: OffPhase;
  setPhase: (phase: OffPhase) => void;
  takeOff: TakeOff;
  tick: Tick;
}

/** The question before a thing comes off, on the button that asked for it. */
export const OffAsk = ({
  anchor,
  head,
  phase,
  setPhase,
  takeOff,
  tick,
}: OffAskProps) => {
  const { Ask } = hub();

  return (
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
  );
};

interface OffMenuProps {
  head: Head;
  /** What the menu calls the act, where it takes off more than what it is about. */
  label?: string;
  name: string;
  stop?: Stop;
  takeOff: TakeOff | null;
  tick: Tick | null;
}

/** The menu of a thing that devbox put there, which takes it off once a person agreed. */
export const OffMenu = ({
  head,
  label = "Take it off…",
  name,
  stop,
  takeOff,
  tick,
}: OffMenuProps) => {
  const { MoreMenu } = hub();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [phase, setPhase] = useState<OffPhase>(null);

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
            label,
            key: "off",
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
        stop={stop}
      />
      <OffAsk
        anchor={anchor}
        head={head}
        phase={phase}
        setPhase={setPhase}
        takeOff={takeOff}
        tick={tick}
      />
    </>
  );
};

/** The cells of a list in one frame, two in a row where there is room. */
export const GRID =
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

/** A line of what stands out about a list, with its buttons at the end. */
export const LINE_OF_FACT =
  "flex min-h-11 flex-wrap items-center justify-end gap-x-4 px-4 py-2 text-sm";

/** The button at the end of such a line that shows what it is about. */
export const SHOW_THEM =
  "text-muted hover:text-fg relative h-7 shrink-0 cursor-pointer rounded-full px-2 text-sm transition-[color] duration-(--speed-quick) last:-mr-2 pointer-coarse:after:absolute pointer-coarse:after:-inset-2";

/** One thing of a list in a `GRID`. */
export const Cell = ({
  children,
  name,
}: PropsWithChildren<{ name?: string }>) => (
  <li
    className="dense bg-surface relative flex min-h-11 min-w-0 items-center gap-2 py-1 pr-2 pl-3 text-sm @2xl:last:odd:col-span-2"
    data-row={name}
  >
    {children}
  </li>
);

interface NoteProps {
  shares?: boolean;
  words: readonly (string | null)[];
}

/** What stands out about a row, at its right end. It holds to half of the row, or shares it with what comes before it. */
export const Note = ({ shares = false, words }: NoteProps) => {
  const { Clipped } = hub();
  const said = words.filter((word) => word !== null).join(", ");

  return said === "" ? null : (
    <span
      className={`text-muted text-xs tabular-nums last:pr-1 ${shares ? "ml-auto min-w-0" : "max-w-1/2 shrink-0"}`}
    >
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
    <div className="flex flex-col gap-2 px-3 pt-1 pb-3">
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
    </div>
  );
};
