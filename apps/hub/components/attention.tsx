"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { ACTION, Dot, PANEL } from "@/components/frame";
import { CheckIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { useApply } from "@/components/setup";
import { HUB_ACTIONS } from "@/lib/actions";
import type { MachineAction, MachineActionState } from "@/lib/actions";
import { byMachine, keyOf, saidOf, SEVERITY_LABEL } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { ago } from "@/lib/machines";
import type { Machine, MachineState } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import { hrefOf } from "@/lib/route";
import { canApply, setupStatus } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";

const GROUPINGS = [
  { key: "machine", label: "By machine" },
  { key: "urgency", label: "By urgency" },
] as const;

type Grouping = (typeof GROUPINGS)[number]["key"];

const PLACE = {
  machine: {
    act: "side:col-start-4",
    row: "side:grid-cols-[0.5rem_minmax(0,1fr)_4.5rem_7.5rem]",
    text: "side:col-start-2",
    time: "side:col-start-3",
  },
  urgency: {
    act: "side:col-start-5",
    row: "side:grid-cols-[0.5rem_7rem_minmax(0,1fr)_4.5rem_7.5rem]",
    text: "side:col-start-3",
    time: "side:col-start-4",
  },
} satisfies Record<Grouping, Record<string, string>>;

const ACT_CELL =
  "col-start-3 row-span-2 row-start-1 flex justify-self-end side:row-span-1";

const NOTE_CELL = "col-span-full empty:hidden [&>*]:mt-2";

interface UpdateViewProps {
  name: string;
  onCancel: () => void;
  onConfirm: () => void;
  onTrigger: (action: MachineAction) => void;
  place: string;
  state: MachineActionState | null;
}

/** Update in a row: the button until the hub takes the update, and the confirm or the answer under the row. */
export const UpdateView = ({
  name,
  onCancel,
  onConfirm,
  onTrigger,
  place,
  state,
}: UpdateViewProps) => (
  <>
    <span className={`${ACT_CELL} ${place}`}>
      {state?.phase === "done" && state.ok ? null : (
        <ActionButton action="update" onTrigger={onTrigger} state={state} />
      )}
    </span>
    <div className={NOTE_CELL}>
      <ActionNotice
        eligible={["update"]}
        name={name}
        onCancel={onCancel}
        onConfirm={onConfirm}
        state={state}
        zone={null}
      />
    </div>
  </>
);

const UpdateAction = ({ name, place }: { name: string; place: string }) => {
  const { handleCancel, handleConfirm, handleTrigger, state } =
    useMachineAction(name);

  return (
    <UpdateView
      name={name}
      onCancel={handleCancel}
      onConfirm={handleConfirm}
      onTrigger={handleTrigger}
      place={place}
      state={state}
    />
  );
};

interface RetryViewProps {
  machine: Machine;
  onRetry: (spec: Spec) => void;
  place: string;
  state: SetupState;
}

/** Try again in a row: sends what the machine chose once more, as the Setup section would, and says how it went. */
export const RetryView = ({
  machine,
  onRetry,
  place,
  state,
}: RetryViewProps) => {
  const { chosen, name } = machine;
  const { phase } = state.request;
  const status = setupStatus(machine, state);

  const text =
    phase === "sent" ? `Asked ${name} to set itself up again.` : status?.text;

  return (
    <>
      <span className={`${ACT_CELL} ${place}`}>
        <button
          className={ACTION}
          disabled={chosen === null || !canApply(machine, state)}
          onClick={() => {
            if (chosen !== null) {
              onRetry(chosen);
            }
          }}
          type="button"
        >
          {phase === "sending" ? HUB_ACTIONS.apply.busyLabel : "Try again"}
        </button>
      </span>
      <p
        aria-live="polite"
        className={`${NOTE_CELL} text-nav ${status?.ok === false ? "text-ink" : "text-soft"}`}
      >
        {text}
      </p>
    </>
  );
};

const RetryAction = ({
  machine,
  place,
}: {
  machine: Machine;
  place: string;
}) => {
  const { apply, state } = useApply(machine);

  return (
    <RetryView
      machine={machine}
      onRetry={(spec) => {
        void apply(spec);
      }}
      place={place}
      state={state}
    />
  );
};

interface RowProps {
  grouping: Grouping;
  here?: string | null;
  item: Item;
  machine: Machine | undefined;
  now: number;
}

const Row = ({ grouping, here = null, item, machine, now }: RowProps) => {
  const { action, detail, sentence } = saidOf(item);
  const place = PLACE[grouping];
  const act = `${ACT_CELL} ${place.act}`;

  const doing = () => {
    if (action.kind === "link" && action.href === here) {
      return null;
    }

    if (action.kind === "link") {
      return (
        <span className={act}>
          <a className={ACTION} href={action.href}>
            {action.label}
          </a>
        </span>
      );
    }

    if (action.kind === "update") {
      return <UpdateAction name={item.machine} place={place.act} />;
    }

    return machine === undefined ? null : (
      <RetryAction machine={machine} place={place.act} />
    );
  };

  return (
    <li
      className={`hover:bg-hover grid grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-lg px-3 py-1.5 transition-[background-color] duration-150 ease-out ${place.row}`}
    >
      <span className="side:mt-0 side:self-center col-start-1 row-start-1 mt-1.5 self-start">
        <SeverityMark severity={item.severity} />
        <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
      </span>
      <p
        className={`text-nav col-start-2 row-start-1 leading-normal wrap-anywhere ${place.text}`}
      >
        {sentence}
        {detail === null ? null : (
          <span className="text-soft">{` ${detail}`}</span>
        )}
      </p>
      <span className="text-muted side:contents col-start-2 row-start-2 flex min-w-0 gap-2 text-xs">
        {grouping === "urgency" ? (
          <a
            className="side:col-start-2 side:row-start-1 side:text-nav text-soft hover:text-ink min-w-0 transition-[color] duration-150"
            href={hrefOf({
              kind: "machine",
              name: item.machine,
              tab: "overview",
            })}
          >
            <Clipped>{item.machine}</Clipped>
          </a>
        ) : null}
        {item.at === null ? null : (
          <time
            className={`side:row-start-1 side:text-right side:text-[0.8125rem] tabular-nums ${place.time}`}
            dateTime={item.at}
          >
            {ago(item.at, now)}
          </time>
        )}
      </span>
      {doing()}
    </li>
  );
};

interface GroupProps {
  count: number;
  machine: string;
  rows: ReactNode;
  state: MachineState | null;
}

const Group = ({ count, machine, rows, state }: GroupProps) => {
  const heading = useId();

  return (
    <section
      aria-labelledby={heading}
      className="border-rule-half mt-1 border-t pt-2.5 first:mt-0 first:border-t-0 first:pt-2"
    >
      <h3
        className="text-label flex items-center gap-2 px-3 pb-0.5 text-[0.8125rem]"
        id={heading}
      >
        {state === null ? null : <Dot state={state} />}
        <a
          className="hover:text-ink min-w-0 transition-[color] duration-150"
          href={hrefOf({ kind: "machine", name: machine, tab: "overview" })}
        >
          <Clipped>{machine}</Clipped>
        </a>
        <span className="text-muted tabular-nums">{count}</span>
      </h3>
      <ol>{rows}</ol>
    </section>
  );
};

const AllClear = () => (
  <div className={`${PANEL} text-nav flex items-center gap-3 px-4 py-3.5`}>
    <span className="bg-mark text-code-function grid size-6 shrink-0 place-items-center rounded-full">
      <CheckIcon className="size-3.5" />
    </span>
    <p>
      Nothing needs you.{" "}
      <span className="text-soft">When something does, it shows here.</span>
    </p>
  </div>
);

const countOf = (items: readonly Item[]) => {
  const urgent = items.filter(({ severity }) => severity === "urgent").length;

  return urgent === 0 ? `${items.length}` : `${items.length}, ${urgent} urgent`;
};

interface NeedsAttentionProps {
  items: readonly Item[];
  machines: readonly Machine[];
  now: number;
}

/**
 * What needs the person across the fleet, each with one sentence and one thing to do. By machine,
 * each machine is a section named by its heading, with its own list; by urgency, one list.
 */
export const NeedsAttention = ({
  items,
  machines,
  now,
}: NeedsAttentionProps) => {
  const [grouping, setGrouping] = useState<Grouping>("machine");
  const heading = useId();
  const named = new Map(machines.map((machine) => [machine.name, machine]));

  const row = (item: Item) => (
    <Row
      grouping={grouping}
      item={item}
      key={keyOf(item)}
      machine={named.get(item.machine)}
      now={now}
    />
  );

  const list =
    grouping === "urgency" ? (
      <ol className={`${PANEL} p-1`}>{items.map(row)}</ol>
    ) : (
      <div className={`${PANEL} p-1`}>
        {byMachine(items).map(({ items: own, machine }) => (
          <Group
            count={own.length}
            key={machine}
            machine={machine}
            rows={own.map(row)}
            state={named.get(machine)?.state ?? null}
          />
        ))}
      </div>
    );

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-heading" id={heading}>
          Needs attention
        </h2>
        {items.length === 0 ? null : (
          <span className="text-nav text-muted tabular-nums">
            {countOf(items)}
          </span>
        )}
        {items.length === 0 ? null : (
          <fieldset className="bg-wash ml-auto flex gap-0.5 rounded-full p-0.5 text-[0.8125rem]">
            <legend className="sr-only">Group</legend>
            {GROUPINGS.map(({ key, label }) => (
              <button
                aria-pressed={key === grouping}
                className="text-soft hover:text-ink aria-pressed:bg-surface aria-pressed:text-ink press cursor-pointer rounded-full px-2.5 py-0.5 aria-pressed:shadow-(--shadow-search)"
                key={key}
                onClick={() => {
                  setGrouping(key);
                }}
                type="button"
              >
                {label}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      {items.length === 0 ? <AllClear /> : list}
    </section>
  );
};

interface MachineAttentionProps {
  items: readonly Item[];
  machine: Machine;
  now: number;
}

/**
 * What needs the person on one machine, for that machine's page: the same rows as the fleet's
 * list, with nothing when nothing needs them, and no link back to the page they are on.
 */
export const MachineAttention = ({
  items,
  machine,
  now,
}: MachineAttentionProps) => {
  const heading = useId();

  if (items.length === 0) {
    return null;
  }

  const here = hrefOf({ kind: "machine", name: machine.name, tab: "overview" });

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <h2 className="text-heading" id={heading}>
          Needs attention
        </h2>
        <span className="text-nav text-muted tabular-nums">
          {countOf(items)}
        </span>
      </div>
      <ol className={`${PANEL} p-1`}>
        {items.map((item) => (
          <Row
            grouping="machine"
            here={here}
            item={item}
            key={keyOf(item)}
            machine={machine}
            now={now}
          />
        ))}
      </ol>
    </section>
  );
};
