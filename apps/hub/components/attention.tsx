"use client";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import type { MachineActionControl } from "@/components/actions";
import { ACTION, BusyLabel, QUIET_LINK } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { useApply } from "@/components/setup";
import { HUB_ACTIONS } from "@/lib/actions";
import { keyOf, saidOf, SEVERITY_LABEL } from "@/lib/attention";
import type { Item, Severity } from "@/lib/attention";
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

const DOT = {
  info: "bg-soft",
  urgent: "bg-destructive",
  warning: "bg-severity-warning",
} satisfies Record<Severity, string>;

interface RowProps {
  item: Item;
  machine: Machine;
  now: number;
}

const Doing = ({ item, machine }: Omit<RowProps, "now">) => {
  const { action } = saidOf(item);

  if (action.kind === "link") {
    return action.href === overviewOf(item.machine) ? null : (
      <PageLink className={QUIET_LINK} href={action.href}>
        {action.label}
      </PageLink>
    );
  }

  return action.kind === "update" ? (
    <UpdateAction name={item.machine} />
  ) : (
    <RetryAction machine={machine} />
  );
};

const Row = ({ item, machine, now }: RowProps) => {
  const { detail, sentence } = saidOf(item);

  return (
    <li className="grid grid-cols-[0.375rem_minmax(0,1fr)_auto] items-center gap-x-3 py-1">
      <span
        aria-hidden="true"
        className={`size-1.5 rounded-full ${DOT[item.severity]}`}
      />
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <p className="text-nav leading-normal wrap-anywhere">
          <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
          {sentence}
        </p>
        {detail === null && item.at === null ? null : (
          <p className="text-soft text-xs leading-normal wrap-anywhere">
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
      <Doing item={item} machine={machine} />
    </li>
  );
};

interface MachineAttentionProps {
  items: readonly Item[];
  machine: Machine;
  now: number;
}

/**
 * What needs the person on one machine, for the top of that machine's page: a line each, most
 * urgent first, with what can be done about it at the right. That it is offline is left to the
 * page's header, and with nothing else to say there is no list.
 */
export const MachineAttention = ({
  items,
  machine,
  now,
}: MachineAttentionProps) => {
  const shown = items.filter(({ kind }) => kind !== "offline");

  return shown.length === 0 ? null : (
    <ol aria-label="Needs a look" className="@container">
      {shown.map((item) => (
        <Row item={item} key={keyOf(item)} machine={machine} now={now} />
      ))}
    </ol>
  );
};
