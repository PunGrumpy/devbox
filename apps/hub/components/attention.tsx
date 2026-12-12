"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import type { MachineActionControl } from "@/components/actions";
import {
  ACTION,
  BusyLabel,
  Card,
  EmptyCard,
  Frame,
  Panel,
} from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { useApply } from "@/components/setup";
import { HUB_ACTIONS } from "@/lib/actions";
import { keyOf, saidOf, SEVERITY_LABEL } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import { hrefOf } from "@/lib/route";
import { canApply, chosenSpec, setupStatus } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";

const ACT_CELL = "col-start-3 row-start-1 flex justify-self-end";

const NOTE_CELL = "col-span-2 col-start-2 empty:hidden [&>*]:mt-2";

const QUIET =
  "hover:text-ink transition-[color] duration-(--speed-quick) ease-out";

const overviewOf = (name: string) =>
  hrefOf({ kind: "machine", tab: "overview", name });

/** Update in a row: the button, which asks first, until the hub takes the update, and the answer under the row. */
export const UpdateView = ({ control }: { control: MachineActionControl }) => (
  <>
    <span className={ACT_CELL}>
      {control.state?.phase === "done" && control.state.ok ? null : (
        <ActionButton action="update" control={control} />
      )}
    </span>
    <div className={NOTE_CELL}>
      <ActionNotice control={control} eligible={["update"]} showLog={false} />
    </div>
  </>
);

const UpdateAction = ({ name }: { name: string }) => {
  const control = useMachineAction(name);

  return <UpdateView control={control} />;
};

interface RetryViewProps {
  machine: Machine;
  onRetry: (spec: Spec) => void;
  state: SetupState;
}

/** Try again in a row: sends what the machine chose once more, as the Setup section would, and says how it went. */
export const RetryView = ({ machine, onRetry, state }: RetryViewProps) => {
  const { name } = machine;
  const chosen = chosenSpec(machine);
  const { phase } = state.request;
  const status = setupStatus(machine, state);

  const text =
    phase === "sent" ? `Asked ${name} to set itself up again.` : status?.text;

  return (
    <>
      <span className={ACT_CELL}>
        <button
          aria-busy={phase === "sending"}
          className={ACTION}
          disabled={chosen === null || !canApply(machine, state)}
          onClick={() => {
            if (chosen !== null) {
              onRetry(chosen);
            }
          }}
          type="button"
        >
          <BusyLabel
            busy={phase === "sending"}
            idle="Try again"
            working={HUB_ACTIONS.apply.busyLabel}
          />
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

const RetryAction = ({ machine }: { machine: Machine }) => {
  const { apply, state } = useApply(machine);

  return (
    <RetryView
      machine={machine}
      onRetry={(spec) => {
        void apply(spec);
      }}
      state={state}
    />
  );
};

const Doing = ({
  item,
  machine,
}: {
  item: Item;
  machine: Machine | undefined;
}) => {
  const { action } = saidOf(item);

  if (action.kind === "link") {
    return action.href === overviewOf(item.machine) ? null : (
      <span className={ACT_CELL}>
        <a className={ACTION} href={action.href}>
          {action.label}
        </a>
      </span>
    );
  }

  if (action.kind === "update") {
    return <UpdateAction name={item.machine} />;
  }

  return machine === undefined ? null : <RetryAction machine={machine} />;
};

interface RowProps {
  item: Item;
  machine: Machine | undefined;
  named: boolean;
  now: number;
}

const Row = ({ item, machine, named, now }: RowProps) => {
  const { detail, sentence } = saidOf(item);
  const when = item.at === null ? null : ago(item.at, now);

  return (
    <li className="border-rule-half grid min-h-14.25 grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-x-3 border-t px-4 py-2 first:border-t-0">
      <span className="col-start-1 row-start-1 flex justify-center">
        <SeverityMark severity={item.severity} />
        <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
      </span>
      <div className="col-start-2 row-start-1 min-w-0">
        <p className="text-nav leading-normal wrap-anywhere">{sentence}</p>
        <p className="text-soft text-xs leading-normal wrap-anywhere">
          {named ? (
            <a className={QUIET} href={overviewOf(item.machine)}>
              {item.machine}
            </a>
          ) : null}
          {named && detail !== null ? " · " : null}
          {detail}
          {when === null ? null : (
            <>
              {named || detail !== null ? " · " : null}
              <time className="tabular-nums" dateTime={item.at ?? undefined}>
                {when}
              </time>
            </>
          )}
        </p>
      </div>
      <Doing item={item} machine={machine} />
    </li>
  );
};

const SHOWN = 4;

const urgentIn = (items: readonly Item[]) =>
  items.filter(({ severity }) => severity === "urgent").length;

const Count = ({ total, urgent }: { total: number; urgent: number }) => (
  <span className="tabular-nums">
    {urgent === 0 ? `${total}` : `${total}, ${urgent} urgent`}
  </span>
);

interface ViewAllProps {
  controls: string;
  onToggle: () => void;
  open: boolean;
}

const ViewAll = ({ controls, onToggle, open }: ViewAllProps) => (
  <button
    aria-controls={controls}
    aria-expanded={open}
    className="text-nav text-soft hover:text-ink press inline-flex cursor-pointer items-center gap-1 transition-[color] duration-(--speed-quick)"
    onClick={onToggle}
    type="button"
  >
    {open ? "Show fewer" : "View all"}
    <ChevronIcon className={`size-3 ${open ? "" : "rotate-90"}`} />
  </button>
);

interface NeedsAttentionProps {
  items: readonly Item[];
  machines: readonly Machine[];
  now: number;
}

/**
 * What needs the person across the fleet, most urgent first, as ServerOS's Needs a look: a framed
 * panel with the count in its head, the first four rows, and View all at the right of the head when
 * there are more. Each row is a dot in the colour of its severity, the sentence, a quieter line with
 * the machine, the detail and when, and the one thing to do at the right; a row whose one thing to
 * do is to open its machine has no button, since the machine's name is that link. Once every row
 * shows, the list says nothing else needs a look.
 */
export const NeedsAttention = ({
  items,
  machines,
  now,
}: NeedsAttentionProps) => {
  const [open, setOpen] = useState(false);
  const list = useId();
  const named = new Map(machines.map((machine) => [machine.name, machine]));
  const more = items.length > SHOWN;
  const shown = open || !more ? items : items.slice(0, SHOWN);

  return (
    <Frame
      action={
        more ? (
          <ViewAll
            controls={list}
            onToggle={() => {
              setOpen((was) => !was);
            }}
            open={open}
          />
        ) : undefined
      }
      icon="info"
      meta={
        items.length === 0 ? undefined : (
          <Count total={items.length} urgent={urgentIn(items)} />
        )
      }
      title="Needs a look"
    >
      {items.length === 0 ? (
        <EmptyCard>
          Nothing needs you.{" "}
          <span className="text-muted">
            When something does, it shows here.
          </span>
        </EmptyCard>
      ) : (
        <Card className="flex-1" flush>
          <ol id={list}>
            {shown.map((item) => (
              <Row
                item={item}
                key={keyOf(item)}
                machine={named.get(item.machine)}
                named
                now={now}
              />
            ))}
          </ol>
          {shown.length === items.length ? (
            <p className="border-rule-half text-nav text-soft border-t py-3 pr-4 pl-9">
              Nothing else needs a look.
            </p>
          ) : null}
        </Card>
      )}
    </Frame>
  );
};

/** The rows a machine's Needs attention takes from elsewhere: how many, how many urgent, and the rows. */
export interface MoreRows {
  count: number;
  /** List items, drawn after the machine's own. */
  rows: ReactNode;
  urgent: number;
}

interface MachineAttentionProps {
  items: readonly Item[];
  machine: Machine;
  /** What devboxd's inventory raises on this machine, after what the hub raises. */
  more?: MoreRows | null;
  now: number;
}

/**
 * What needs the person on one machine, for that machine's page, as a framed panel with the count
 * in its head: the same rows as the fleet's list without the machine's name, every one of them,
 * then the rows its inventory raises, and nothing at all when nothing needs them.
 */
export const MachineAttention = ({
  items,
  machine,
  more = null,
  now,
}: MachineAttentionProps) => {
  const total = items.length + (more?.count ?? 0);

  return total === 0 ? null : (
    <Panel
      flush
      icon="info"
      meta={
        <Count total={total} urgent={urgentIn(items) + (more?.urgent ?? 0)} />
      }
      title="Needs attention"
    >
      <ol>
        {items.map((item) => (
          <Row
            item={item}
            key={keyOf(item)}
            machine={machine}
            named={false}
            now={now}
          />
        ))}
        {more?.rows}
      </ol>
    </Panel>
  );
};
