"use client";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import type { MachineActionControl } from "@/components/actions";
import { ACTION, BusyLabel, Panel } from "@/components/frame";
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

const ACT_CELL =
  "col-start-2 row-start-2 mt-2 flex justify-self-start empty:hidden @sm:col-start-3 @sm:row-start-1 @sm:mt-0 @sm:justify-self-end";

const NOTE_CELL = "col-span-2 col-start-2 empty:hidden [&>*]:mt-2";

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

const Doing = ({ item, machine }: { item: Item; machine: Machine }) => {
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

  return <RetryAction machine={machine} />;
};

interface RowProps {
  item: Item;
  machine: Machine;
  now: number;
}

const Row = ({ item, machine, now }: RowProps) => {
  const { detail, sentence } = saidOf(item);
  const when = item.at === null ? null : ago(item.at, now);

  return (
    <li className="border-rule-half grid min-h-14.25 grid-cols-[0.5rem_minmax(0,1fr)_auto] items-center gap-x-3 border-t px-4 py-2 first:border-t-0">
      <span className="col-start-1 row-start-1 flex justify-center">
        <SeverityMark severity={item.severity} />
        <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
      </span>
      <div className="col-span-2 col-start-2 row-start-1 min-w-0 @sm:col-span-1">
        <p className="text-nav leading-normal wrap-anywhere">{sentence}</p>
        <p className="text-soft text-xs leading-normal wrap-anywhere">
          {detail}
          {when === null ? null : (
            <>
              {detail === null ? null : " · "}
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

const urgentIn = (items: readonly Item[]) =>
  items.filter(({ severity }) => severity === "urgent").length;

const Count = ({ total, urgent }: { total: number; urgent: number }) => (
  <span className="tabular-nums">
    {total}
    {urgent === 0 ? null : (
      <span className="@max-xs:sr-only">{`, ${urgent} urgent`}</span>
    )}
  </span>
);

interface MachineAttentionProps {
  items: readonly Item[];
  machine: Machine;
  now: number;
}

/**
 * What needs the person on one machine, for that machine's page, as a framed panel with the count
 * in its head: the same rows as the fleet's list without the machine's name, every one of them,
 * and nothing at all when nothing needs them.
 */
export const MachineAttention = ({
  items,
  machine,
  now,
}: MachineAttentionProps) =>
  items.length === 0 ? null : (
    <Panel
      flush
      icon="info"
      meta={<Count total={items.length} urgent={urgentIn(items)} />}
      title="Needs a look"
    >
      <ol>
        {items.map((item) => (
          <Row item={item} key={keyOf(item)} machine={machine} now={now} />
        ))}
      </ol>
    </Panel>
  );
