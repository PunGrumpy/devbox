"use client";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import type { MachineActionControl } from "@/components/actions";
import { ACTION, BusyLabel, QUIET_LINK, Section } from "@/components/frame";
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
  "col-start-2 row-start-2 mt-2 flex self-center justify-self-start empty:hidden @lg:col-start-3 @lg:row-start-1 @lg:mt-0 @lg:ml-3";

const NOTE_CELL = "col-start-2 empty:hidden @lg:col-end-4 [&>*]:mt-2";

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
      <span className={ACT_CELL}>
        <PageLink className={QUIET_LINK} href={action.href}>
          {action.label}
        </PageLink>
      </span>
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
    <li className="border-rule-half col-span-full grid grid-cols-subgrid items-start py-2.5 not-first:border-t">
      <span aria-hidden="true" className="flex h-5.25 items-center">
        <span className={`size-1.5 rounded-full ${DOT[item.severity]}`} />
      </span>
      <div className="text-nav min-h-10.5 min-w-0 leading-normal wrap-anywhere">
        <p>
          <span className="sr-only">{`${SEVERITY_LABEL[item.severity]}: `}</span>
          {sentence}
        </p>
        {detail === null && item.at === null ? null : (
          <p className="text-soft">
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
 * What needs the person on one machine, at the top of its Overview: a section of two-line rows,
 * most urgent first, each with what can be done about it just past the longest line of text, or
 * under its own text on a narrow page. That it is offline is left to the page's header, so an
 * offline machine with nothing else to say has no section, and an online one says nothing needs a
 * look.
 */
export const MachineAttention = ({
  items,
  machine,
  now,
}: MachineAttentionProps) => {
  const shown = items.filter(({ kind }) => kind !== "offline");

  if (shown.length === 0) {
    return machine.state === "offline" ? null : (
      <p className="text-nav text-soft leading-normal">Nothing needs a look.</p>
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
