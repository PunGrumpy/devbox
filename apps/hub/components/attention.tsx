"use client";

import { ACT_CELL, ROW_CELLS } from "@/components/action-cells";
import type { ActionCells } from "@/components/action-cells";
import { ClearSpace } from "@/components/clear-space";
import { BusyLabel, QUIET_LINK, Section } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { useApply } from "@/components/setup";
import { UpdateAction } from "@/components/update-action";
import { HUB_ACTIONS } from "@/lib/actions";
import { hasAct, keyOf, saidOf, SEVERITY_LABEL } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { ago } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import { canApply, chosenSpec, setupStatus } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";

interface RetryViewProps {
  cells?: ActionCells;
  machine: Machine;
  onRetry: (spec: Spec) => void;
  state: SetupState;
}

/** Try again in a row: sends what the machine chose once more, as the Users tab would, and says how it went. */
export const RetryView = ({
  cells = ROW_CELLS,
  machine,
  onRetry,
  state,
}: RetryViewProps) => {
  const { name } = machine;
  const chosen = chosenSpec(machine);
  const { phase } = state.request;
  const isOff = chosen === null || !canApply(machine, state);
  const status = setupStatus(machine, state);

  const text =
    phase === "sent" ? `Asked ${name} to set itself up again.` : status?.text;

  return (
    <>
      <span className={cells.act}>
        <button
          aria-busy={phase === "sending"}
          aria-disabled={isOff}
          className={cells.button}
          onClick={() => {
            if (!isOff) {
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
        className={`${cells.note} text-sm ${status?.ok === false ? "text-fg" : "text-muted"}`}
      >
        {text}
      </p>
    </>
  );
};

interface RetryActionProps {
  cells?: ActionCells;
  machine: Machine;
}

const RetryAction = ({ cells, machine }: RetryActionProps) => {
  const { apply, state } = useApply(machine);

  return (
    <RetryView
      cells={cells}
      machine={machine}
      onRetry={(spec) => {
        void apply(spec);
      }}
      state={state}
    />
  );
};

interface RowProps {
  item: Item;
  machine: Machine;
  now: number;
}

interface ItemActProps {
  cells?: ActionCells;
  item: Item;
  machine: Machine;
  now: number;
}

/**
 * What the hub itself can do about an item, an update, another try or a clear, as a button that asks
 * first and what came of it. An item that leads somewhere is a button there in a row that says how it
 * draws one, unless that is the machine's own page, where the row leads by itself.
 */
export const ItemAct = ({ cells, item, machine, now }: ItemActProps) => {
  const { action } = saidOf(item);

  if (action.kind === "clear") {
    return (
      <ClearSpace cells={cells ?? ROW_CELLS} machine={machine} now={now} />
    );
  }

  if (action.kind === "link") {
    return cells === undefined || !hasAct(item) ? null : (
      <span className={cells.act}>
        <PageLink
          className={`${cells.button} inline-flex items-center`}
          href={action.href}
        >
          {action.label}
        </PageLink>
      </span>
    );
  }

  return action.kind === "update" ? (
    <UpdateAction cells={cells} name={item.machine} />
  ) : (
    <RetryAction cells={cells} machine={machine} />
  );
};

const Doing = ({ item, machine, now }: RowProps) => {
  const { action } = saidOf(item);

  if (action.kind === "link") {
    return hasAct(item) ? (
      <span className={ACT_CELL}>
        <PageLink className={QUIET_LINK} href={action.href}>
          {action.label}
        </PageLink>
      </span>
    ) : null;
  }

  return <ItemAct item={item} machine={machine} now={now} />;
};

const Row = ({ item, machine, now }: RowProps) => {
  const { detail, sentence } = saidOf(item);

  return (
    <li className="border-line col-span-full grid grid-cols-subgrid items-start py-3 not-first:border-t">
      <span className="flex text-sm leading-normal">
        <SeverityMark severity={item.severity} />
      </span>
      <div className="min-w-0 text-sm leading-normal wrap-anywhere">
        <p>
          <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
          {sentence}
        </p>
        {detail === null && item.at === null ? null : (
          <p className="text-muted">
            {detail}
            {item.at === null ? null : (
              <>
                {detail === null ? null : " · "}
                <time className="tabular-nums" dateTime={item.at}>
                  {ago(item.at, now)}
                </time>
              </>
            )}
          </p>
        )}
      </div>
      <Doing item={item} machine={machine} now={now} />
    </li>
  );
};

interface MachineAttentionProps {
  items: readonly Item[];
  machine: Machine;
  now: number;
}

/**
 * What needs the person on one machine, at the top of its Overview: a section of rows as tall as
 * what they say, most urgent first, each with what can be done about it just past the longest line
 * of text, or under its own text on a narrow page. That it is offline is left to the page's header,
 * so an offline machine with nothing else to say has no section, and an online one says nothing
 * needs a look.
 */
export const MachineAttention = ({
  items,
  machine,
  now,
}: MachineAttentionProps) => {
  const shown = items.filter(({ kind }) => kind !== "offline");

  if (shown.length === 0) {
    return machine.state === "offline" ? null : (
      <p className="text-muted text-sm leading-normal">Nothing needs a look.</p>
    );
  }

  return (
    <Section count={shown.length} title="Needs a look">
      <ol className="grid grid-cols-[0.375rem_minmax(0,1fr)] gap-x-3 @lg:grid-cols-[0.375rem_fit-content(40rem)_auto_minmax(0,1fr)]">
        {shown.map((item) => (
          <Row item={item} key={keyOf(item)} machine={machine} now={now} />
        ))}
      </ol>
    </Section>
  );
};
