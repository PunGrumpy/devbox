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
import { useOneStop } from "@/components/setup-things";
import type { StopAt } from "@/components/setup-things";
import { copyingStore, copyingTo, getServerCopyings } from "@/lib/copying";
import { ENROLL_CAVEAT } from "@/lib/host";
import { lastSeen, machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import type { Stop } from "@/lib/one-stop";
import { hrefOf, router } from "@/lib/route";
import { give } from "@/lib/setups-giving";
import {
  canUpdate,
  lineOf,
  lineWords,
  manyNamed,
  restartWords,
} from "@/lib/setups-lines";
import type { MachineLine } from "@/lib/setups-lines";
import { trustLine } from "@/lib/setups-trust";
import type { Trust } from "@/lib/setups-trust";

import type {
  MachineStandings,
  Setup,
} from "../../../packages/machine/src/setup";

type Updatable = Extract<MachineLine, { kind: "behind" | "held" }>;

interface Row {
  readonly line: MachineLine;
  readonly machine: Machine | null;
  readonly name: string;
}

const useLines = (
  standings: readonly MachineStandings[],
  machines: readonly Machine[]
) => {
  const copyings = useSyncExternalStore(
    copyingStore.subscribe,
    copyingStore.getCopyings,
    getServerCopyings
  );

  return standings.map((each) => {
    const machine = machineNamed(machines, each.machine);

    const copying =
      machine === null ? null : copyingTo(copyings.get(machine.name), machine);

    return {
      machine,
      line: lineOf({ copying, machine, standings: each }),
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
    case "silent": {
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

    default: {
      return line satisfies never;
    }
  }
};

const start = (
  name: string,
  { restarts, things }: Updatable,
  waits: boolean
) => {
  give({ machine: name, restart: waits || restarts.length > 0, things });
};

const askFor = (name: string, line: Updatable) => {
  if (line.kind === "held" && line.waits) {
    return {
      confirm: "Restart and go on",
      words: `Going on restarts T3 Code on ${name}, which ends the agent sessions open in it.`,
    };
  }

  const words = restartWords([{ machine: name, restarts: line.restarts }]);

  return words === null ? null : { confirm: `Update ${name}`, words };
};

const updateLabel = (line: Updatable) => {
  if (line.kind === "behind") {
    return "Update";
  }

  return line.waits ? "Go on" : "Try again";
};

const UpdateButton = ({
  line,
  name,
  stop,
}: {
  line: Updatable;
  name: string;
  stop: Stop;
}) => {
  const { attach, element } = useAnchor();
  const [isAsking, setIsAsking] = useState(false);
  const question = askFor(name, line);
  const label = updateLabel(line);

  return (
    <>
      <button
        {...stop}
        aria-label={`${label} ${name}`}
        className={SMALL_ACTION}
        onClick={() => {
          if (question === null) {
            start(name, line, false);
          } else {
            setIsAsking(!isAsking);
          }
        }}
        ref={attach}
        type="button"
      >
        {label}
      </button>
      <Ask
        anchor={element}
        confirmLabel={question?.confirm ?? "Update"}
        message={question?.words ?? ""}
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={() => {
          setIsAsking(false);
          start(name, line, line.kind === "held" && line.waits);
        }}
        open={isAsking}
      />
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
  trust: Trust;
  now: number;
  onSee: (machine: string) => void;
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

type ActKind = "how" | "sign-in" | "update" | "update-devbox";

const actOf = (line: MachineLine, may: ReturnType<typeof useMay>) => {
  if (canUpdate(line)) {
    return may("copy") ? ("update" satisfies ActKind) : null;
  }

  if (line.kind === "sign-in" || line.kind === "another") {
    return may("sign-in") ? ("sign-in" satisfies ActKind) : null;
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
  name: string;
  setup: Setup;
  stop: Stop;
}

const Act = ({ trust, line, machine, name, setup, stop }: ActProps) => {
  const act = actOf(line, useMay());

  if (act === "how" && line.kind === "blocked" && machine !== null) {
    return <How trust={trust} machine={machine} stop={stop} why={line.why} />;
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
    <UpdateButton line={line} name={name} stop={stop} />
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

const TAIL = 5;
const LEAST_CUT = 20;

const WholeName = ({ children }: { children: string }) =>
  children.length < LEAST_CUT ? (
    <Clipped>{children}</Clipped>
  ) : (
    <Clipped>
      <span className="flex min-w-0">
        <span className="truncate" data-part>
          {children.slice(0, -TAIL)}
        </span>
        <span className="shrink-0 whitespace-pre">{children.slice(-TAIL)}</span>
      </span>
    </Clipped>
  );

const MachineRow = ({
  trust,
  line,
  machine,
  name,
  now,
  onSee,
  setup,
  stopAt,
}: MachineRowProps) => {
  const may = useMay();
  const { attach, element } = useAnchor();

  const { ask, cancel, isAsking, isSending, leave, why } = useLeave(
    setup,
    name
  );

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
    <li className="flex min-h-14.25 min-w-0 flex-wrap items-center gap-x-2 py-2">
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
            <WholeName>{name}</WholeName>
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
        name={name}
        setup={setup}
        stop={stopAt(`${name} act`)}
        trust={trust}
      />
      <MoreMenu
        asking={isAsking}
        busy={isSending}
        choices={choices}
        name={name}
        onTakeBack={cancel}
        ref={attach}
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
    </li>
  );
};

const UpdateAll = ({ rows }: { rows: readonly Row[] }) => {
  const { attach, element } = useAnchor();
  const [isAsking, setIsAsking] = useState(false);

  const behind = rows.flatMap(({ line, name }) =>
    line.kind === "behind" ? [{ line, name }] : []
  );

  if (behind.length < 2) {
    return null;
  }

  const words = restartWords(
    behind.map(({ line, name }) => ({ machine: name, restarts: line.restarts }))
  );

  const update = () => {
    setIsAsking(false);

    for (const { line, name } of behind) {
      start(name, line, false);
    }
  };

  return (
    <>
      <button
        aria-label={`Update ${manyNamed(behind.map(({ name }) => name))}`}
        className={SMALL_ACTION}
        onClick={() => {
          if (words === null) {
            update();
          } else {
            setIsAsking(!isAsking);
          }
        }}
        ref={attach}
        type="button"
      >
        {`Update ${behind.length}`}
      </button>
      <Ask
        anchor={element}
        confirmLabel={`Update ${behind.length}`}
        message={words ?? ""}
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={update}
        open={isAsking}
      />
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
  machines: readonly Machine[];
  now: number;
  /** Shows what differs on a machine, in the list beside. */
  onSee: (machine: string) => void;
  setup: Setup;
  standings: readonly MachineStandings[];
}

/** The machines that share a setup, each with one line and at most one button. */
export const SetupMachines = ({
  children,
  trust,
  machines,
  now,
  onSee,
  setup,
  standings,
}: SetupMachinesProps) => {
  const may = useMay();
  const rows = useLines(standings, machines);

  const { onKeyDownCapture, stopAt } = useOneStop(
    rows.flatMap((row) => stopsOf(row, may))
  );

  return (
    <Section
      action={may("copy") ? <UpdateAll rows={rows} /> : null}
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
            now={now}
            onSee={onSee}
            setup={setup}
            stopAt={stopAt}
          />
        ))}
      </ul>
      {children === undefined ? null : (
        <div className="mt-3 flex flex-col gap-3">{children}</div>
      )}
    </Section>
  );
};
