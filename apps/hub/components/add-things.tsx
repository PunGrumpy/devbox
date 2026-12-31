"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";

import { AddGroup } from "@/components/add-rows";
import {
  AfterWords,
  Already,
  BeforeWords,
  MiseTrouble,
  NoneElsewhere,
  OffWords,
  Picked,
} from "@/components/add-words";
import { DotDialog } from "@/components/dotfiles-dialog";
import { hub } from "@/components/has-hub";
import { useAddLists, useSkillSearch } from "@/components/use-add-lists";
import { useKeptPlace } from "@/components/use-kept-place";
import { useMise } from "@/components/use-mise";
import { useOneStop } from "@/components/use-one-stop";
import { fleetOf, holdsIt, holdsOf } from "@/lib/add-fleet";
import type { Fleet, Holds } from "@/lib/add-fleet";
import { offersOf, offIn } from "@/lib/add-offers";
import type { More, OfferGroup, Opens } from "@/lib/add-offers";
import { pickedWith, stillPicked } from "@/lib/add-picks";
import { either } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { isRefused } from "@/lib/other-tools";
import type { OthersPlace } from "@/lib/other-tools";

import type { Thing, ThingKind } from "../../../packages/machine/src/setup";

const GROUP = {
  agent: "Agents",
  app: "Apps",
  mise: "Tools from mise",
  skill: "Skills on skills.sh",
  tool: "Tools",
} satisfies Record<Exclude<OfferGroup["key"], "fleet">, string>;

const FIND = {
  account: "an account",
  agent: "an agent",
  app: "an app",
  skill: "a skill",
  tool: "a tool",
} satisfies Record<ThingKind, string>;

const stopOf = ({ target }: KeyboardEvent<HTMLElement>) =>
  target instanceof HTMLElement
    ? target.closest<HTMLElement>("[data-stop]")?.dataset.stop
    : undefined;

interface FieldProps {
  input: RefObject<HTMLInputElement | null>;
  label: string;
  onChange: (query: string) => void;
  onDown: () => void;
  query: string;
}

const Field = ({ input, label, onChange, onDown, query }: FieldProps) => {
  const { SearchIcon } = hub();
  const id = useId();

  useEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) {
      input.current?.focus({ preventScroll: true });
    }
  }, [input]);

  return (
    <div className="relative shrink-0">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <input
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className="edge rounded-panel placeholder:text-muted relative h-11 w-full min-w-0 truncate pr-3 pl-8 text-sm outline-offset-0"
        enterKeyHint="search"
        id={id}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            onDown();
          }
        }}
        placeholder={label}
        ref={input}
        spellCheck={false}
        type="text"
        value={query}
      />
      <SearchIcon className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
    </div>
  );
};

const NO_KINDS: ReadonlySet<Opens> = new Set();

const isSkill = ({ kind }: Thing) => kind === "skill";

const withoutSkills = ({ things }: Fleet) =>
  ({
    loose: [],
    things: things.filter(({ thing }) => !isSkill(thing)),
  }) satisfies Fleet;

const useOpened = (box: RefObject<HTMLElement | null>) => {
  const [opened, setOpened] = useState(NO_KINDS);
  const from = useRef<string | null>(null);

  const stopsHere = () => [
    ...(box.current?.querySelectorAll<HTMLElement>("[data-stop]") ?? []),
  ];

  useEffect(() => {
    if (from.current === null) {
      return;
    }

    const stops = stopsHere();
    const at = stops.findIndex(({ dataset }) => dataset.stop === from.current);

    from.current = null;
    stops[at + 1]?.focus();
  });

  return {
    opened,
    onMore: ({ key, of }: More) => {
      const stops = stopsHere();
      const at = stops.findIndex(({ dataset }) => dataset.stop === key);

      from.current = stops[at - 1]?.dataset.stop ?? null;
      setOpened(new Set([...opened, of]));
    },
    shut: () => {
      setOpened(NO_KINDS);
    },
  };
};

const usePlaceForKeys = (
  dialog: RefObject<HTMLElement | null>,
  input: RefObject<HTMLInputElement | null>
) => {
  const had = useRef(false);

  useEffect(() => {
    const isLost =
      document.activeElement === null ||
      document.activeElement === document.body;

    if (had.current && isLost) {
      const stop = dialog.current?.querySelector<HTMLElement>(
        '[data-stop][tabindex="0"]'
      );

      (stop ?? input.current)?.focus({ preventScroll: true });
    }
  });

  return (isIn: boolean) => {
    had.current = isIn;
  };
};

/** What a machine or a setup has that no list of skills says. */
export interface AddPlace {
  readonly kinds: readonly ThingKind[];
  /** The machine whose own list of skills counts as what is there, or null for none. */
  readonly machine: string | null;
  /** What a sentence calls it. */
  readonly name: string;
  readonly others: OthersPlace;
  readonly things: readonly Thing[];
}

export interface AddThingsProps {
  /** What stands under the picked, such as what comes of them. */
  children?: ReactNode;
  /** The buttons, for what is picked. */
  foot: (picked: readonly Thing[]) => ReactNode;
  isHeld?: boolean;
  /** Whether everything devbox installs shows from the start, as it does where no machine has more. */
  isWhole?: boolean;
  /** What the group of what your machines have is called. */
  label: string;
  /** The machines that offer what they have. */
  machines: readonly Machine[];
  /** Something to make, under the list. */
  make?: ReactNode;
  /** What else is known of what those machines have. */
  more?: readonly { readonly machine: string; readonly thing: Thing }[];
  onClose: () => void;
  onPick: (picked: readonly Thing[]) => void;
  picked: readonly Thing[];
  place: AddPlace;
  title: string;
}

const NO_MORE: NonNullable<AddThingsProps["more"]> = [];

const hasMore = (
  { things }: Fleet,
  { keys }: Holds,
  kinds: readonly ThingKind[]
) => {
  const taken = new Set(kinds);

  return things.some(
    ({ thing }) => taken.has(thing.kind) && !holdsIt(keys, thing)
  );
};

const useFirst = (name: string | null) => {
  const [first, setFirst] = useState(name);

  if (first === null && name !== null) {
    setFirst(name);
  }

  return first ?? name;
};

const useOffers = ({
  isWhole = false,
  machines,
  more = NO_MORE,
  picked,
  place,
}: Pick<
  AddThingsProps,
  "isWhole" | "machines" | "more" | "picked" | "place"
>) => {
  const { kinds, machine, name, others, things } = place;
  const [query, setQuery] = useState("");
  const [isAsked, setIsAsked] = useState(isWhole);
  const hasSkills = kinds.includes("skill");
  const [first] = machines;

  const told = useAddLists(
    useFirst(hasSkills && first !== undefined ? (machine ?? first.name) : null)
  );

  const { ask, found, phase } = useSkillSearch(hasSkills ? query : "");
  const { isComing, lists } = told;
  const known = useMise();
  const { mise } = known;
  const own = machine === null ? null : (lists.get(machine) ?? null);
  const holds = useMemo(() => holdsOf(things, own, mise), [mise, own, things]);

  const fleet = useMemo(() => {
    const all = fleetOf(machines, lists, more, mise);

    return isComing ? withoutSkills(all) : all;
  }, [isComing, lists, machines, mise, more]);

  const isReading = isComing || known.isComing;
  const isBare = !isReading && !hasMore(fleet, holds, kinds);

  if (isBare && !isAsked) {
    setIsAsked(true);
  }

  const isAll = isAsked || isBare;
  const isUnsaid = machine !== null && !isComing && own === null;

  const kept = stillPicked(picked, holds).filter(
    (thing) => !isRefused(others, thing)
  );

  return {
    hasSkills,
    isAll,
    isReading,
    kept,
    known,
    phase,
    query,
    told,
    isUnsaid: isUnsaid && fleet.things.some(({ thing }) => isSkill(thing)),
    offers: (opened: ReadonlySet<Opens>) =>
      offersOf({
        fleet,
        found,
        isAll,
        mise,
        opened,
        query,
        picked: kept,
        place: { holds, kinds, name, others },
      }),
    onAll: () => {
      setIsAsked(true);
    },
    setQuery: (next: string) => {
      setQuery(next);
      ask(hasSkills ? next : "");
    },
  };
};

/**
 * Finds what a place lacks: first what your other machines have, then what devbox installs and what
 * skills.sh has. What is picked shows under the list until it is added or taken out again, whatever is
 * typed. Nothing is picked at the start, and a press sends exactly what shows as picked.
 */
export const AddThings = ({
  children,
  foot,
  isHeld,
  isWhole,
  label,
  machines,
  make,
  more,
  onClose,
  onPick,
  picked,
  place,
  title,
}: AddThingsProps) => {
  const { PANEL } = hub();
  const { name, others } = place;
  const why = useId();
  const list = useId();
  const body = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const { hasSkills, kept, offers, query, setQuery, ...state } = useOffers({
    isWhole,
    machines,
    more,
    picked,
    place,
  });

  const { box, ...still } = useKeptPlace(query);
  const { onMore, opened, shut } = useOpened(box);
  const shown = offers(opened);
  const { already, groups } = shown;
  const off = offIn(groups);
  const isTyped = query.trim() !== "";
  const noteKeys = usePlaceForKeys(body, input);

  const stops = groups.flatMap(({ rows }) =>
    rows.flatMap((row) => (row.kind === "stays" ? [] : [row.key]))
  );

  const { onKeyDownCapture, stopAt } = useOneStop(stops);

  const onKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowUp" && stopOf(event) === stops[0]) {
      event.preventDefault();
      event.stopPropagation();
      input.current?.focus();
    } else {
      onKeyDownCapture(event);
    }
  };

  return (
    <DotDialog
      foot={foot(kept)}
      isHeld={isHeld}
      onClose={onClose}
      staysBeside={kept.length > 0}
      title={title}
    >
      <div
        className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-4 pt-1 text-sm"
        onBlurCapture={({ relatedTarget }) => {
          if (relatedTarget !== null) {
            noteKeys(false);
          }
        }}
        onFocusCapture={() => {
          noteKeys(true);
        }}
        ref={body}
      >
        <Field
          input={input}
          label={`Find ${either(place.kinds.map((kind) => FIND[kind]))}`}
          onChange={(next) => {
            setQuery(next);
            shut();
          }}
          onDown={() => {
            document
              .querySelector<HTMLElement>(
                `#${CSS.escape(list)} [data-stop="${CSS.escape(stops[0] ?? "")}"]`
              )
              ?.focus();
          }}
          query={query}
        />
        <div
          className={`${PANEL} h-[min(28rem,50dvh)] min-h-32 scroll-pt-12 overflow-y-auto overscroll-contain [overflow-anchor:none]`}
          id={list}
          onKeyDownCapture={onKeys}
          ref={box}
          {...still}
        >
          <Already name={name} things={already} />
          {machines.length === 0 || state.isReading ? null : (
            <NoneElsewhere
              isOwn={place.machine !== null}
              isTyped={isTyped}
              shown={shown}
            />
          )}
          {groups.map((group) => (
            <AddGroup
              group={group}
              key={group.key}
              label={group.key === "fleet" ? label : GROUP[group.key]}
              onFlip={(thing) => {
                onPick(pickedWith(kept, thing));
              }}
              onMore={onMore}
              picked={kept}
              stopAt={stopAt}
              why={why}
            />
          ))}
          <output className="block">
            <MiseTrouble isTyped={isTyped} {...state.known} />
            {isTyped ? (
              <AfterWords
                name={name}
                phase={state.phase}
                query={query}
                shown={shown}
              />
            ) : (
              <BeforeWords hasSkills={hasSkills} place={place} {...state} />
            )}
          </output>
        </div>
        {make}
        <div className="flex h-26 shrink-0 flex-col gap-2 overflow-y-auto overscroll-contain text-xs leading-normal wrap-anywhere">
          <OffWords id={why} name={name} off={off} others={others} />
          <Picked
            hasSkills={hasSkills}
            onEmpty={() => {
              input.current?.focus();
            }}
            onTakeOut={(thing) => {
              onPick(pickedWith(kept, thing));
            }}
            things={kept}
          >
            {children}
          </Picked>
        </div>
      </div>
    </DotDialog>
  );
};
