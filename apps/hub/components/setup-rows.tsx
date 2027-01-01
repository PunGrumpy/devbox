"use client";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { useState } from "react";
import type { ReactNode } from "react";

import { Ask, useAnchor } from "@/components/actions";
import { PANEL, POPUP, POPUP_ITEM, Section } from "@/components/frame";
import { MoreIcon, TickMark } from "@/components/icons";
import { Refusal } from "@/components/mark";
import { useEdit } from "@/components/setup-acts";
import { ThingMark, ThingName } from "@/components/setup-things";
import { useOneStop } from "@/components/use-one-stop";
import type { StopAt } from "@/components/use-one-stop";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import type { Stop } from "@/lib/one-stop";
import { router } from "@/lib/route";
import { handOut } from "@/lib/setups-giving";
import { manyNamed } from "@/lib/setups-lines";
import { tell, withBack } from "@/lib/setups-takers";
import { calledOf, isThere, oddWords, placeWord } from "@/lib/setups-view";
import type { Place, ThingRow } from "@/lib/setups-view";
import { useMenuOpen } from "@/lib/use-menu-open";

import type { Setup, Stand } from "../../../packages/machine/src/setup";

const GRID = `${PANEL} grid gap-px [--fill:var(--line)] overflow-hidden @2xl:grid-cols-2`;

const CELL = "bg-page flex min-w-0 items-center gap-2 py-1 pr-2 pl-3";

interface AboutProps {
  machines: readonly Machine[];
  setup: Setup;
}

const answered = (places: readonly Place[], answer: string) =>
  places.flatMap(({ machine, stand }) =>
    stand?.answer === answer ? [machine] : []
  );

const toNames = (names: readonly string[]) =>
  names.length > 3 ? `${names.length} machines` : manyNamed(names);

interface RowAct {
  readonly confirm: string;
  readonly ends: string | null;
  readonly key: string;
  readonly label: string;
  readonly run: (setup: Setup) => void;
}

interface RowActsProps extends AboutProps {
  edit: ReturnType<typeof useEdit>;
  row: ThingRow;
}

const IN_THE_WAY: ReadonlySet<string> = new Set([
  "another-account",
  "another-skill",
]);

const canLeaveOut = (stand: Stand | null) =>
  stand?.answer === "missing" ||
  stand?.answer === "waits" ||
  (stand?.answer === "cannot" && IN_THE_WAY.has(stand.why));

const useRowActs = ({
  edit,
  machines,
  row: { places, thing },
  setup,
}: RowActsProps) => {
  const may = useMay();
  const { id, kind } = thing;
  const called = calledOf(thing);

  const missing = places.flatMap(({ machine, stand }) =>
    canLeaveOut(stand) ? [machine] : []
  );

  const left = answered(places, "not-here");
  const waiting = answered(places, "sign-in");

  const all = tell(setup, machines, { things: [thing] });
  const now = all.now.map(({ machine }) => machine);
  const off = all.waits.map(({ machine }) => machine);
  const given = tell(setup, machines, { on: now, things: [thing] });
  const late = tell(setup, machines, { on: off, things: [thing] });

  const back = tell(withBack(setup, thing, left), machines, {
    on: left,
    things: [thing],
  });

  const keep = (names: readonly string[], want: "not" | null) => ({
    keep: names.map((machine) => ({ id, kind, machine, want })),
  });

  const putBack = async () => {
    const next = await edit.send(
      keep(left, null),
      `${called} is for ${toNames(left)} too`
    );

    if (next !== null) {
      void handOut(back, next);
    }
  };

  return [
    may("give") && now.length > 0
      ? {
          confirm: "Give it",
          ends: given.ends === null ? null : given.words,
          key: "give",
          label: `Give it to ${toNames(now)} now`,
          run: (live: Setup) => {
            void handOut(given, live);
          },
        }
      : null,
    may("give") && off.length > 0
      ? {
          confirm: "Give it then",
          ends: late.words,
          key: "give-later",
          label: `Give it to ${toNames(off)} later`,
          run: (live: Setup) => {
            void handOut(late, live);
          },
        }
      : null,
    may("sign-in") && waiting.length > 0
      ? {
          confirm: "",
          ends: null,
          key: "sign-in",
          label: `Sign in on ${toNames(waiting)}`,
          run: () => {
            router.navigate({
              id: setup.id,
              kind: "setup",
              machine: waiting[0],
              part: "sign-in",
            });
          },
        }
      : null,
    may("change-setup") && missing.length > 0
      ? {
          confirm: "",
          ends: null,
          key: "leave-out",
          label: `Leave it out on ${toNames(missing)}`,
          run: () => {
            void edit.send(
              keep(missing, "not"),
              `Left ${called} out on ${toNames(missing)}`
            );
          },
        }
      : null,
    may("change-setup") && left.length > 0
      ? {
          confirm: "Put it there",
          ends:
            back.ends === null && back.waits.length === 0 ? null : back.words,
          key: "put-back",
          label: `Put it on ${toNames(left)} too`,
          run: () => {
            void putBack();
          },
        }
      : null,
  ].flatMap((act) => act ?? []) satisfies readonly RowAct[];
};

const RowActs = ({
  onAsk,
  ...about
}: RowActsProps & { onAsk: (act: RowAct) => void }) => {
  const acts = useRowActs(about);

  return acts.length === 0 ? null : (
    <>
      <MenuSeparator className="bg-line mx-1 my-1 h-px" />
      {acts.map((act) => (
        <MenuItem
          className={`${POPUP_ITEM} h-auto min-h-8 py-1 pointer-coarse:min-h-11`}
          key={act.key}
          onSelect={() => {
            if (act.ends === null) {
              act.run(about.setup);
            } else {
              onAsk(act);
            }
          }}
          value={act.key}
        >
          {act.label}
        </MenuItem>
      ))}
    </>
  );
};

const Places = ({ places }: { places: readonly Place[] }) => (
  <MenuGroup>
    <MenuGroupLabel className="text-muted px-3 pt-2 pb-1 text-xs">
      On these machines
    </MenuGroupLabel>
    {places.map((place) => {
      const word = placeWord(place);

      return (
        <MenuItem
          aria-disabled="true"
          className={`${POPUP_ITEM} h-auto min-h-8 cursor-default grid-cols-[0.75rem_minmax(0,1fr)_auto]`}
          closeOnSelect={false}
          key={place.machine}
          label={place.machine}
          value={`on ${place.machine}`}
        >
          {isThere(place) ? <TickMark className="size-3" /> : <span />}
          <span className="py-1 leading-tight wrap-anywhere">
            {place.machine}
          </span>
          <span className="text-muted pl-4 text-xs">
            {word}
            {isThere(place) ? <span className="sr-only">has it</span> : null}
          </span>
        </MenuItem>
      );
    })}
  </MenuGroup>
);

interface RowMenuProps extends AboutProps {
  row: ThingRow;
  stop: Stop;
}

/** Where one thing of a setup is, and what may be done with it. */
export const RowMenu = ({ machines, row, setup, stop }: RowMenuProps) => {
  const edit = useEdit(setup.id);
  const { isSending, why } = edit;
  const { attach, element } = useAnchor();
  const [asking, setAsking] = useState<RowAct | null>(null);

  const menu = useMenuOpen(() => {
    if (asking !== null) {
      setAsking(null);
    }

    return asking !== null;
  });

  return (
    <>
      <Menu {...menu}>
        <MenuTrigger
          {...stop}
          aria-busy={isSending}
          aria-label={`Where ${calledOf(row.thing)} is`}
          className="text-muted hover:text-fg hover:bg-fg/8 data-open:text-fg data-open:bg-fg/8 relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick) aria-busy:cursor-progress pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
          ref={attach}
        >
          <MoreIcon className="size-4" />
        </MenuTrigger>
        <MenuContent
          align="end"
          className={`${POPUP} max-w-80 outline-none`}
          sideOffset={4}
        >
          <Places places={row.places} />
          <RowActs
            edit={edit}
            machines={machines}
            onAsk={setAsking}
            row={row}
            setup={setup}
          />
        </MenuContent>
      </Menu>
      <Ask
        anchor={element}
        confirmLabel={asking?.confirm ?? "Give it"}
        message={asking?.ends ?? ""}
        onCancel={() => {
          setAsking(null);
        }}
        onConfirm={() => {
          setAsking(null);
          asking?.run(setup);
        }}
        open={asking !== null}
      />
      {why === null ? null : (
        <p className="basis-full pb-1 text-xs">
          <Refusal>{why}</Refusal>
        </p>
      )}
    </>
  );
};

const ListedRow = ({
  machines,
  row,
  setup,
  stopAt,
}: AboutProps & { row: ThingRow; stopAt: StopAt }) => {
  const words = oddWords(row);
  const isTall = row.thing.kind === "skill";

  return (
    <li className={`${CELL} flex-wrap ${isTall ? "min-h-13" : "min-h-11"}`}>
      <ThingMark thing={row.thing} />
      <span className="flex min-w-0 flex-1 basis-0 items-center gap-3">
        <span className="min-w-0 flex-1">
          <ThingName thing={row.thing} />
        </span>
        {words === null ? null : (
          <span className="text-muted max-w-1/2 shrink-0 text-right text-xs leading-tight text-balance wrap-anywhere">
            {words}
          </span>
        )}
      </span>
      <RowMenu
        machines={machines}
        row={row}
        setup={setup}
        stop={stopAt(row.key)}
      />
    </li>
  );
};

interface ListedProps extends AboutProps {
  action?: ReactNode;
  /** How many there are of the kind, where the list shows fewer. */
  count: number;
  rows: readonly ThingRow[];
  title: string;
}

/** The things of one kind. The arrow keys move between them, and Tab goes on to the next kind. */
export const Listed = ({
  action,
  count,
  machines,
  rows,
  setup,
  title,
}: ListedProps) => {
  const { onKeyDownCapture, stopAt } = useOneStop(rows.map(({ key }) => key));

  return (
    <Section action={action} count={count} title={title}>
      <ul className={GRID} onKeyDownCapture={onKeyDownCapture}>
        {rows.map((row) => (
          <ListedRow
            key={row.key}
            machines={machines}
            row={row}
            setup={setup}
            stopAt={stopAt}
          />
        ))}
        {rows.length % 2 === 0 ? null : (
          <li aria-hidden="true" className="bg-page @max-2xl:hidden" />
        )}
      </ul>
    </Section>
  );
};
