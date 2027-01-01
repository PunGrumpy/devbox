"use client";

import { useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import {
  ActionButton,
  ActionNotice,
  Ask,
  useAnchor,
  useMachineAction,
} from "@/components/actions";
import { Command } from "@/components/command";
import { useCopying } from "@/components/copy-progress";
import { Section, SMALL_ACTION, SMALL_ACTION_LINK } from "@/components/frame";
import { CheckIcon, PlusIcon } from "@/components/icons";
import { Refusal, RunMark, SeverityMark, StateMark } from "@/components/mark";
import { MoreMenu } from "@/components/more-menu";
import type { Choice } from "@/components/more-menu";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { useEdit } from "@/components/setup-acts";
import { SetupWaits } from "@/components/setup-waits";
import { useOneStop } from "@/components/use-one-stop";
import type { StopAt } from "@/components/use-one-stop";
import { ENROLL_CAVEAT } from "@/lib/commands";
import { copyingStore, copyingTo, getServerCopyings } from "@/lib/copying";
import { lastSeen, machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import type { Stop } from "@/lib/one-stop";
import { hrefOf, router } from "@/lib/route";
import { handOut } from "@/lib/setups-giving";
import {
  broughtBy,
  canUpdate,
  lineOf,
  lineWords,
  manyNamed,
} from "@/lib/setups-lines";
import type { MachineLine } from "@/lib/setups-lines";
import type { SetupMachine } from "@/lib/setups-lists";
import { tell } from "@/lib/setups-takers";
import type { Told } from "@/lib/setups-takers";
import { trustLine } from "@/lib/setups-trust";
import type { Trust } from "@/lib/setups-trust";
import { notesOn } from "@/lib/setups-view";
import type { SetupView } from "@/lib/setups-view";
import { GIVE_LATER, waitsFor } from "@/lib/setups-waits";

import type { Setup } from "../../../packages/machine/src/setup";

type Updatable = Extract<MachineLine, { kind: "behind" | "held" }>;

interface Row {
  readonly line: MachineLine;
  readonly machine: Machine | null;
  readonly name: string;
}

const useLines = (
  view: SetupView,
  machines: readonly SetupMachine[],
  now: number
) => {
  const copyings = useSyncExternalStore(
    copyingStore.subscribe,
    copyingStore.getCopyings,
    getServerCopyings
  );

  return view.standings.map((each) => {
    const machine = machineNamed(machines, each.machine);
    const followed = copyings.get(machine?.name ?? "");
    const copying = machine === null ? null : copyingTo(followed, machine);

    return {
      machine,
      line: lineOf({
        copying,
        machine,
        now,
        brought: broughtBy(followed, copying),
        notes: notesOn(view, each.machine),
        standings: each,
      }),
      name: machine?.name ?? each.machine,
    } satisfies Row;
  });
};

const Follow = ({ machine }: { machine: Machine }) => {
  useCopying(machine);

  return null;
};

const LineMark = ({
  line,
  state,
}: {
  line: MachineLine;
  state: Machine["state"];
}) => {
  switch (line.kind) {
    case "all":
    case "reporting": {
      return <CheckIcon className="mt-px size-3 shrink-0" />;
    }

    case "getting": {
      return <RunMark status="running" />;
    }

    case "offline": {
      return <StateMark state={state} />;
    }

    case "busy":
    case "fewer":
    case "in-the-way":
    case "silent":
    case "unsure": {
      return null;
    }

    case "another":
    case "behind":
    case "blocked":
    case "gone":
    case "held":
    case "sign-in": {
      return <SeverityMark severity="warning" />;
    }

    case "waiting": {
      return line.trouble === null ? null : <SeverityMark severity="warning" />;
    }

    default: {
      return line satisfies never;
    }
  }
};

const updateLabel = (line: Updatable) => {
  if (line.kind === "behind") {
    return "Update";
  }

  return line.waits ? "Go on" : "Try again";
};

const asksOf = (told: Told) => (told.waits.length > 0 ? told.words : told.ends);

const useGiving = (setup: Setup) => {
  const { attach, element } = useAnchor();

  const [asking, setAsking] = useState<{
    readonly confirm: string;
    readonly told: Told;
  } | null>(null);

  return {
    attach,
    askProps: {
      anchor: element,
      confirmLabel: asking?.confirm ?? "Update",
      message: asking === null ? "" : (asksOf(asking.told) ?? ""),
      onCancel: () => {
        setAsking(null);
      },
      onConfirm: () => {
        setAsking(null);

        if (asking !== null) {
          void handOut(asking.told, setup);
        }
      },
      open: asking !== null,
    },
    press: (told: Told, confirm: string) => {
      if (asking !== null) {
        setAsking(null);
      } else if (asksOf(told) === null) {
        void handOut(told, setup);
      } else {
        setAsking({ confirm, told });
      }
    },
  };
};

interface UpdateProps {
  machines: readonly Machine[];
  setup: Setup;
}

const UpdateButton = ({
  line,
  machines,
  name,
  setup,
  stop,
}: UpdateProps & {
  line: Updatable;
  name: string;
  stop: Stop;
}) => {
  const { askProps, attach, press } = useGiving(setup);
  const label = updateLabel(line);
  const goesOn = line.kind === "held" && line.waits;

  return (
    <>
      <button
        {...stop}
        aria-label={`${label} ${name}`}
        className={SMALL_ACTION}
        onClick={() => {
          press(
            tell(setup, machines, { goesOn, on: [name] }),
            goesOn ? "Restart and go on" : `Update ${name}`
          );
        }}
        ref={attach}
        type="button"
      >
        {label}
      </button>
      <Ask {...askProps} />
    </>
  );
};

const howOf = (
  why: Extract<MachineLine, { kind: "blocked" }>["why"],
  machine: Machine,
  trust: Trust
) => {
  const { name } = machine;

  if (why === "not-set-up") {
    return {
      command: "devbox up",
      words: `devbox is not set up on ${name} yet. Run this there.`,
    };
  }

  const command = trustLine(machine, trust);
  const cannot = `${name} does not trust this hub, so it takes nothing from here.`;

  if (command === null) {
    return {
      command,
      words: `${cannot} Its own page says how root there lets the hub in.`,
    };
  }

  return {
    command,
    words:
      machine.host === undefined
        ? `${cannot} Run this there once.`
        : `${cannot} Root there runs this once. ${ENROLL_CAVEAT}`,
  };
};

const How = ({
  trust,
  machine,
  stop,
  why,
}: {
  trust: Trust;
  machine: Machine;
  stop: Stop;
  why: Extract<MachineLine, { kind: "blocked" }>["why"];
}) => {
  const { attach, element } = useAnchor();
  const [isOpen, setIsOpen] = useState(false);
  const { command, words } = howOf(why, machine, trust);

  const shut = () => {
    setIsOpen(false);
  };

  return (
    <>
      <button
        {...stop}
        aria-label={`See how to let ${machine.name} take from this hub`}
        className={SMALL_ACTION}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        ref={attach}
        type="button"
      >
        See how
      </button>
      <Ask
        anchor={element}
        confirmLabel={null}
        message={words}
        onCancel={shut}
        onConfirm={shut}
        open={isOpen}
      >
        {command === null ? null : (
          <div className="mt-3">
            <Command text={command} />
          </div>
        )}
      </Ask>
    </>
  );
};

interface MachineRowProps extends Row {
  machines: readonly Machine[];
  trust: Trust;
  now: number;
  onSee: (machine: string) => void;
  onSeeWaits: () => void;
  setup: Setup;
  stopAt: StopAt;
}

const useLeave = (setup: Setup, name: string) => {
  const edit = useEdit(setup.id);
  const [isAsking, setIsAsking] = useState(false);

  return {
    ...edit,
    ask: () => {
      setIsAsking(true);
    },
    cancel: () => {
      setIsAsking(false);
    },
    isAsking,
    leave: () => {
      setIsAsking(false);
      void edit.send({ leave: [name] }, `${name} left`);
    },
  };
};

type ActKind = "how" | "see" | "sign-in" | "update" | "update-devbox";

const actOf = (line: MachineLine, may: ReturnType<typeof useMay>) => {
  if (canUpdate(line)) {
    return may("give") ? ("update" satisfies ActKind) : null;
  }

  if (line.kind === "waiting" || (line.kind === "offline" && line.waits > 0)) {
    return "see" satisfies ActKind;
  }

  if (line.kind === "sign-in" || line.kind === "another") {
    return may("sign-in") ? ("sign-in" satisfies ActKind) : null;
  }

  if (line.kind === "unsure" && line.why === "old-devbox") {
    return may("update") ? ("update-devbox" satisfies ActKind) : null;
  }

  if (line.kind !== "blocked" || line.why === "silent") {
    return null;
  }

  if (line.why === "old") {
    return may("update") ? ("update-devbox" satisfies ActKind) : null;
  }

  return may("copy") ? ("how" satisfies ActKind) : null;
};

const UpdateDevbox = ({ name, stop }: { name: string; stop: Stop }) => {
  const control = useMachineAction(name);
  const isTaken = control.state?.phase === "done" && control.state.ok;

  return (
    <>
      {isTaken ? null : (
        <ActionButton
          action="update"
          className={SMALL_ACTION}
          control={control}
          stop={stop}
        />
      )}
      <div className="order-last basis-full pt-1 empty:hidden">
        <ActionNotice control={control} eligible={["update"]} showLog={false} />
      </div>
    </>
  );
};

interface ActProps {
  trust: Trust;
  line: MachineLine;
  machine: Machine | null;
  machines: readonly Machine[];
  name: string;
  onSeeWaits: () => void;
  setup: Setup;
  stop: Stop;
}

const Act = ({
  trust,
  line,
  machine,
  machines,
  name,
  onSeeWaits,
  setup,
  stop,
}: ActProps) => {
  const act = actOf(line, useMay());

  if (act === "how" && line.kind === "blocked" && machine !== null) {
    return <How trust={trust} machine={machine} stop={stop} why={line.why} />;
  }

  if (act === "see") {
    return (
      <button
        {...stop}
        aria-label={`See what waits for ${name}`}
        className={SMALL_ACTION}
        onClick={onSeeWaits}
        type="button"
      >
        See
      </button>
    );
  }

  if (act === "update-devbox") {
    return <UpdateDevbox name={name} stop={stop} />;
  }

  if (act === "sign-in") {
    return (
      <PageLink
        {...stop}
        aria-label={
          line.kind === "another"
            ? `See which account ${name} has`
            : `Sign in on ${name}`
        }
        className={SMALL_ACTION_LINK}
        href={hrefOf({
          id: setup.id,
          kind: "setup",
          machine: name,
          part: "sign-in",
        })}
      >
        {line.kind === "another" ? "See" : "Sign in"}
      </PageLink>
    );
  }

  return act === "update" && canUpdate(line) ? (
    <UpdateButton
      line={line}
      machines={machines}
      name={name}
      setup={setup}
      stop={stop}
    />
  ) : null;
};

const hasMenu = (
  { machine }: Pick<Row, "machine">,
  may: ReturnType<typeof useMay>
) => machine !== null || may("change-setup");

const stopsOf = (row: Row, may: ReturnType<typeof useMay>) => [
  ...(row.machine === null ? [] : [`${row.name} open`]),
  ...(actOf(row.line, may) === null ? [] : [`${row.name} act`]),
  ...(hasMenu(row, may) ? [`${row.name} more`] : []),
];

const MachineRow = ({
  trust,
  line,
  machine,
  machines,
  name,
  now,
  onSee,
  onSeeWaits,
  setup,
  stopAt,
}: MachineRowProps) => {
  const may = useMay();
  const { attach, element } = useAnchor();

  const { ask, cancel, isAsking, isSending, leave, why } = useLeave(
    setup,
    name
  );

  const giving = useGiving(setup);
  const act = actOf(line, may);

  const later =
    line.kind === "offline" && may("give")
      ? tell(setup, machines, { now, on: [name] })
      : null;

  const seen = machine === null ? null : lastSeen(machine, now);
  const words = lineWords(line, seen);

  const choices = [
    machine === null
      ? null
      : {
          key: "open",
          label: `Open ${name}`,
          onSelect: () => {
            router.navigate({ name, kind: "machine", tab: "overview" });
          },
        },
    act === "see" || waitsFor(setup, name).length === 0
      ? null
      : {
          key: "waits",
          label: "See what waits",
          onSelect: onSeeWaits,
        },
    later === null || later.waits.length === 0
      ? null
      : {
          key: "give",
          label: GIVE_LATER,
          onSelect: () => {
            giving.press(later, "Give it then");
          },
        },
    setup.machines.length < 2 || machine === null
      ? null
      : {
          key: "differs",
          label: "See what differs",
          onSelect: () => {
            onSee(name);
          },
        },
    may("change-setup")
      ? { key: "leave", label: `Take out of ${setup.name}`, onSelect: ask }
      : null,
  ].flatMap((choice) => choice ?? []) satisfies readonly Choice[];

  return (
    <li className="dense flex min-h-14.25 min-w-0 flex-wrap items-center gap-x-2 py-2">
      {machine === null ? null : <Follow machine={machine} />}
      <div className="min-w-0 flex-1">
        {machine === null ? (
          <div className="font-heading text-sm">
            <Clipped>{name}</Clipped>
          </div>
        ) : (
          <PageLink
            {...stopAt(`${name} open`)}
            aria-label={name}
            className="font-heading block w-fit max-w-full text-sm hover:underline"
            href={hrefOf({ name, kind: "machine", tab: "overview" })}
          >
            <Clipped>{name}</Clipped>
          </PageLink>
        )}
        <p className="text-muted flex min-w-0 items-start gap-2 text-xs">
          <LineMark line={line} state={machine?.state ?? "offline"} />
          <span className="min-w-0 wrap-anywhere">{words}</span>
        </p>
      </div>
      <Act
        line={line}
        machine={machine}
        machines={machines}
        name={name}
        onSeeWaits={onSeeWaits}
        setup={setup}
        stop={stopAt(`${name} act`)}
        trust={trust}
      />
      <MoreMenu
        asking={isAsking || giving.askProps.open}
        busy={isSending}
        choices={choices}
        name={name}
        onTakeBack={() => {
          cancel();
          giving.askProps.onCancel();
        }}
        ref={(button) => {
          attach(button);
          giving.attach(button);
        }}
        stop={stopAt(`${name} more`)}
      />
      {why === null ? null : (
        <p className="basis-full pt-1 text-xs">
          <Refusal>{why}</Refusal>
        </p>
      )}
      <Ask
        anchor={element}
        confirmLabel="Take it out"
        message={`${name} keeps everything it has, and no longer follows ${setup.name}. What it keeps for itself is forgotten.`}
        onCancel={cancel}
        onConfirm={leave}
        open={isAsking}
        sending={isSending}
      />
      <Ask {...giving.askProps} />
    </li>
  );
};

const UpdateAll = ({
  machines,
  rows,
  setup,
}: UpdateProps & { rows: readonly Row[] }) => {
  const { askProps, attach, press } = useGiving(setup);

  const behind = rows.flatMap(({ line, name }) =>
    line.kind === "behind" ? [name] : []
  );

  if (behind.length < 2) {
    return null;
  }

  const label = `Update ${behind.length}`;

  return (
    <>
      <button
        aria-label={`Update ${manyNamed(behind)}`}
        className={SMALL_ACTION}
        onClick={() => {
          press(tell(setup, machines, { on: behind }), label);
        }}
        ref={attach}
        type="button"
      >
        {label}
      </button>
      <Ask {...askProps} />
    </>
  );
};

/** The way to the question that has another machine share the setup. */
export const AddMachine = ({
  children,
  id,
  machine,
}: {
  children: string;
  id: string;
  machine?: string;
}) => (
  <PageLink
    className="text-muted hover:text-fg relative inline-flex w-fit items-center gap-2 text-sm transition-[color] duration-(--speed-quick) pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
    href={hrefOf({ id, machine, kind: "setup", part: "join" })}
  >
    <PlusIcon className="size-3" />
    {children}
  </PageLink>
);

interface SetupMachinesProps {
  /** What stands under the list, such as what a second machine would bring. */
  children?: ReactNode;
  trust: Trust;
  machines: readonly SetupMachine[];
  now: number;
  /** Shows what differs on a machine, in the list beside. */
  onSee: (machine: string) => void;
  setup: Setup;
  view: SetupView;
}

/** The machines that share a setup, each with one line and at most one button. */
export const SetupMachines = ({
  children,
  trust,
  machines,
  now,
  onSee,
  setup,
  view,
}: SetupMachinesProps) => {
  const may = useMay();
  const rows = useLines(view, machines, now);
  const [seeing, setSeeing] = useState<string | null>(null);
  const seen = rows.find(({ name }) => name === seeing);

  const { onKeyDownCapture, stopAt } = useOneStop(
    rows.flatMap((row) => stopsOf(row, may))
  );

  return (
    <Section
      action={
        may("give") ? (
          <UpdateAll machines={machines} rows={rows} setup={setup} />
        ) : null
      }
      title="Machines"
    >
      <ul
        className="border-line divide-line divide-y border-y"
        onKeyDownCapture={onKeyDownCapture}
      >
        {rows.map((row) => (
          <MachineRow
            {...row}
            trust={trust}
            key={row.name}
            machines={machines}
            now={now}
            onSee={onSee}
            onSeeWaits={() => {
              setSeeing(row.name);
            }}
            setup={setup}
            stopAt={stopAt}
          />
        ))}
      </ul>
      {seen === undefined ? null : (
        <SetupWaits
          isOff={seen.line.kind === "offline"}
          label={canUpdate(seen.line) ? updateLabel(seen.line) : null}
          name={seen.name}
          onClose={() => {
            setSeeing(null);
          }}
          setup={setup}
        />
      )}
      {children === undefined ? null : (
        <div className="mt-3 flex flex-col gap-3">{children}</div>
      )}
    </Section>
  );
};
