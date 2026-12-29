"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { RunOn, UntrustedNote, useFocusNext } from "@/components/actions";
import { SystemMark } from "@/components/brand";
import { DocsLink } from "@/components/docs-link";
import {
  BusyLabel,
  Card,
  CardFoot,
  EmptyCard,
  PRIMARY,
  Section,
  SMALL_ACTION,
} from "@/components/frame";
import { TickMark } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { Logo } from "@/components/logo";
import { Refusal, RunMark, StateMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Pick, PickList, Settled } from "@/components/pick-list";
import { Clipped } from "@/components/popover";
import { RoleText } from "@/components/role";
import { RunLog } from "@/components/run-log";
import { Select } from "@/components/select";
import { SignIns, useSignIns } from "@/components/sign-ins";
import { OwnerPicture } from "@/components/skills";
import { TOOL_SELECT } from "@/components/tab-parts";
import { HUB_ACTIONS } from "@/lib/actions";
import {
  asksOf,
  bringable,
  canCopyFrom,
  COPY_TITLE,
  pickedKeys,
  setupCopy,
  setupWords,
} from "@/lib/copy-setup";
import type { CopyGroup, CopyRow, SetupCopy } from "@/lib/copy-setup";
import { standingOf } from "@/lib/copy-standing";
import type { CopyStanding } from "@/lib/copy-standing";
import {
  applyingStore,
  copyingStore,
  copyingTo,
  getServerCopyings,
} from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { listed } from "@/lib/count";
import { countWords } from "@/lib/host";
import { ago, isTailscaleOnly, machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf, router } from "@/lib/route";

type Keys = ReadonlySet<string>;

const NONE: Keys = new Set();

const FOLLOWED = { apply: applyingStore, copy: copyingStore } as const;

/** How `to` stands with a copy, or with a change to what it chose where `what` says so. */
export const useCopying = (
  to: Machine,
  what: keyof typeof FOLLOWED = "copy"
) => {
  const mayRead = useMay()("log");
  const store = FOLLOWED[what];

  const copyings = useSyncExternalStore(
    store.subscribe,
    store.getCopyings,
    getServerCopyings
  );

  const copying = copyingTo(copyings.get(to.name), to, what);

  const { line, run } =
    copying?.phase === "going" ? copying : { line: null, run: null };

  useEffect(() => {
    if (mayRead && run !== null) {
      store.join(to.name, { line, run });
    }
  }, [line, mayRead, run, store, to.name]);

  return copying;
};

const optionOf = (machine: Machine) => ({
  label: machine.name,
  mark: <SystemMark machine={machine} />,
  said: machine.state,
  state:
    machine.state === "offline" ? <StateMark state={machine.state} /> : null,
  value: machine.name,
});

interface PairPickerProps {
  from: Machine | null;
  machines: readonly Machine[];
  to: Machine | null;
}

const pick = (from: string | undefined, to: string | undefined) => {
  router.navigate({ kind: "copy-setup", from, to }, { replace: true });
};

/** Where the two machines stand: one under the other where it is narrow, with their labels in line. */
export const PAIR_GRID =
  "grid grid-cols-[auto_minmax(0,1fr)] items-center justify-items-start gap-x-3 gap-y-3 p-4 @xl:grid-cols-[auto_fit-content(45%)_auto_minmax(0,1fr)] @xl:gap-x-4";

const PairPicker = ({ from, machines, to }: PairPickerProps) => (
  <div className={PAIR_GRID}>
    <Select
      className={TOOL_SELECT}
      label="From"
      labelShown
      onChoose={(name) => {
        pick(name, to?.name);
      }}
      options={machines.flatMap((machine) =>
        machine === from || (machine !== to && canCopyFrom(machine))
          ? [
              {
                ...optionOf(machine),
                note: setupWords(machine).join(", "),
              },
            ]
          : []
      )}
      placeholder="Pick a machine"
      value={from?.name ?? null}
    />
    <Select
      className={TOOL_SELECT}
      label="To"
      labelShown
      onChoose={(name) => {
        pick(from?.name, name);
      }}
      options={machines.flatMap((machine) =>
        machine === from ? [] : [optionOf(machine)]
      )}
      placeholder="Pick a machine"
      value={to?.name ?? null}
    />
  </div>
);

const WORD = {
  cannot: "not copied",
  comes: "comes by itself",
  has: "has it",
} satisfies Record<Exclude<CopyRow["stand"]["kind"], "gets">, string>;

const FIXED = new Set<CopyStanding["kind"]>(["blocked", "going", "reporting"]);

const wordFor = (
  { key, stand }: CopyRow,
  standing: CopyStanding,
  brought: Keys
) => {
  if (stand.kind !== "gets") {
    return WORD[stand.kind];
  }

  if (brought.has(key) && standing.kind === "going") {
    return "on its way";
  }

  if (brought.has(key) && standing.kind === "reporting") {
    return "added";
  }

  if (FIXED.has(standing.kind)) {
    return "not there";
  }

  return stand.isLeftOut ? "left out" : "gets it";
};

const RowMark = ({ row: { kind, mark, name, of } }: { row: CopyRow }) => {
  if (kind === "system") {
    return null;
  }

  return (
    <span className="flex h-5 shrink-0 items-center">
      {kind === "skills" ? (
        <OwnerPicture lit owner={of?.split("/")[0] ?? name} />
      ) : (
        <Logo id={mark ?? name} name={name} size={16} slot />
      )}
    </span>
  );
};

const detailOf = ({ stand }: CopyRow) =>
  stand.kind === "has" || stand.kind === "gets" ? stand.note : stand.why;

const RowWords = ({ row, word }: { row: CopyRow; word: string }) => {
  const detail = detailOf(row);

  return (
    <span className="flex w-full min-w-0 items-start gap-2">
      <RowMark row={row} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <Clipped>{row.name}</Clipped>
          {row.of === null ? null : (
            <span className="text-muted min-w-0 shrink-0 grow basis-12 truncate text-xs">
              {row.of}
            </span>
          )}
          <span className="text-muted ml-auto shrink-0 pl-2 text-xs">
            {word}
          </span>
        </span>
        {detail === null ? null : (
          <span className="text-muted text-xs leading-normal wrap-anywhere">
            {detail}
          </span>
        )}
      </span>
    </span>
  );
};

type OnLeave = (keys: readonly string[], isLeft: boolean) => void;

interface RowsProps {
  brought: Keys;
  onLeave: OnLeave;
  standing: CopyStanding;
}

const Row = ({
  brought,
  onLeave,
  row,
  standing,
}: RowsProps & { row: CopyRow }) => {
  const { key, stand } = row;
  const words = <RowWords row={row} word={wordFor(row, standing, brought)} />;

  if (stand.kind !== "gets" || FIXED.has(standing.kind)) {
    return (
      <Settled on={stand.kind === "has" || brought.has(key)}>{words}</Settled>
    );
  }

  return (
    <Pick
      on={!stand.isLeftOut}
      onToggle={() => {
        onLeave([key], !stand.isLeftOut);
      }}
    >
      {words}
    </Pick>
  );
};

const isLeft = ({ stand }: CopyRow) => stand.kind === "gets" && stand.isLeftOut;

const summaryOf = ({ rows }: CopyGroup, isBlocked: boolean) => {
  const lacking = bringable(rows);

  if (lacking.length === 0) {
    return rows.length > 0 && rows.every(({ stand }) => stand.kind === "has")
      ? "all there"
      : "";
  }

  return isBlocked
    ? `${lacking.length} not there`
    : `${lacking.filter((row) => !isLeft(row)).length} to add`;
};

const Group = ({ group, ...shared }: RowsProps & { group: CopyGroup }) => {
  const { onLeave, standing } = shared;
  const { kind, note, rows } = group;
  const isBlocked = standing.kind === "blocked";
  const isFixed = FIXED.has(standing.kind);
  const lacking = bringable(rows);
  const isAllLeft = lacking.every((row) => isLeft(row));

  return (
    <Section
      action={
        <div className="flex items-center gap-3">
          <span className="text-muted text-sm tabular-nums">
            {summaryOf(group, isBlocked)}
          </span>
          {lacking.length < 2 || isBlocked ? null : (
            <button
              aria-disabled={isFixed}
              aria-label={`${isAllLeft ? "Take all" : "Leave all out"}: ${COPY_TITLE[kind]}`}
              className={SMALL_ACTION}
              onClick={() => {
                if (!isFixed) {
                  onLeave(
                    lacking.map(({ key }) => key),
                    !isAllLeft
                  );
                }
              }}
              type="button"
            >
              <BusyLabel
                busy={isAllLeft}
                idle="Leave all out"
                working="Take all"
              />
            </button>
          )}
        </div>
      }
      title={COPY_TITLE[kind]}
    >
      <div className="flex flex-col gap-2">
        {rows.length === 0 ? null : (
          <PickList full>
            {rows.map((row) => (
              <Row {...shared} key={row.key} row={row} />
            ))}
          </PickList>
        )}
        {note === null ? null : (
          <p className="text-muted text-xs leading-normal">{note}</p>
        )}
      </div>
    </Section>
  );
};

interface BlockedProps {
  hubKey: string | null;
  name: string;
  why: Extract<CopyStanding, { kind: "blocked" }>["why"];
}

const Blocked = ({ hubKey, name, why }: BlockedProps) => {
  switch (why) {
    case "not-set-up": {
      return (
        <>
          devbox is not set up on {name} yet.{" "}
          <RunOn command="devbox up" name={name} />, then copy.
        </>
      );
    }

    case "offline": {
      return `${name} is offline. It takes a copy once it answers again.`;
    }

    case "old": {
      return (
        <>
          {name} runs a devbox from before a setup could be copied.{" "}
          <RunOn command="devbox update" name={name} />, then copy.
        </>
      );
    }

    case "role": {
      return <RoleText ask="copy" what="Copying a setup" />;
    }

    case "silent": {
      return `The hub has not heard from devbox on ${name} yet. It takes a copy once it answers.`;
    }

    case "untrusted": {
      return (
        <>
          {name} does not trust this hub yet, so it takes no copy from here.
          <UntrustedNote hubKey={hubKey} name={name} show />
        </>
      );
    }

    default: {
      return why satisfies never;
    }
  }
};

const WORK = {
  copy: { called: "copy", stays: " What it added stays." },
  install: { called: "install", stays: " What it added stays." },
  removal: { called: "removal", stays: "" },
} as const;

/** What a run brings to a machine, or takes off it, as the page calls it. */
export type Work = keyof typeof WORK;

const saidOf = (
  copying: Copying,
  { name, now, work }: { name: string; now: number; work: Work }
) => {
  const { called, stays } = WORK[work];

  switch (copying.phase) {
    case "asking": {
      return `Asking ${name} to start…`;
    }

    case "going": {
      return copying.line ?? "Starting…";
    }

    case "refused": {
      return copying.message;
    }

    case "stopped": {
      const { waits, why } = copying;

      if (waits) {
        return `T3 Code on ${name} has agent sessions open, and this ${called} has to restart it.`;
      }

      const cause = why ?? `The ${called} stopped, and said nothing.`;

      return `${cause}${stays}`;
    }

    case "done": {
      return `Done there. Waiting for ${name} to say what it has now…`;
    }

    case "ended": {
      return copying.at === null
        ? `Last ${called} done.`
        : `Last ${called} done ${ago(copying.at, now)}.`;
    }

    default: {
      return copying satisfies never;
    }
  }
};

const PhaseMark = ({ phase }: Pick<Copying, "phase">) =>
  phase === "ended" ? (
    <TickMark className="mt-1 size-3 shrink-0" />
  ) : (
    <RunMark status="running" />
  );

interface ProgressProps {
  children?: ReactNode;
  copying: Copying;
  now: number;
  to: Machine;
  work?: Work;
}

/** How a run on `to` goes: its last line, or how it ended, with its log a press away. */
export const Progress = ({
  children,
  copying,
  now,
  to,
  work = "copy",
}: ProgressProps) => {
  const run = "run" in copying ? copying.run : null;
  const [opened, setOpened] = useState<string | null>(null);
  const isOpen = run !== null && opened === run;
  const said = saidOf(copying, { name: to.name, now, work });

  return (
    <div className="flex flex-col gap-3 px-4 py-3 text-sm">
      <div className="flex min-h-7 items-start gap-3">
        <span className="flex min-w-0 flex-1 items-start gap-2 pt-1">
          {copying.phase === "refused" || copying.phase === "stopped" ? (
            <Refusal>{said}</Refusal>
          ) : (
            <>
              <PhaseMark phase={copying.phase} />
              <Clipped className="text-muted">{said}</Clipped>
            </>
          )}
        </span>
        {run === null ? null : (
          <button
            aria-expanded={isOpen}
            className={SMALL_ACTION}
            onClick={() => {
              setOpened(isOpen ? null : run);
            }}
            type="button"
          >
            {isOpen ? "Hide the log" : "See the log"}
          </button>
        )}
        {children}
      </div>
      {copying.phase === "going" && copying.trouble !== null ? (
        <p className="text-muted text-xs wrap-anywhere">
          {`The hub cannot say how it goes just now: ${copying.trouble} ${to.name} goes on by itself.`}
        </p>
      ) : null}
      {isOpen ? (
        <RunLog
          key={run}
          machine={to.name}
          run={run}
          tail={to.runs?.find(({ id }) => id === run)?.tail ?? []}
        />
      ) : null}
    </div>
  );
};

interface ComparedProps {
  copy: SetupCopy;
  from: Machine;
  hubKey: string | null;
  signIns: number;
  standing: CopyStanding;
  to: Machine;
}

const settledText = ({ copy, from, signIns, to }: ComparedProps) => {
  if (signIns > 0) {
    return `Nothing left to copy. ${countWords(signIns, "account")} ${signIns === 1 ? "waits" : "wait"} for you to sign in.`;
  }

  return copy.verdict === "same"
    ? `${to.name} has everything ${from.name} has.`
    : `${to.name} has everything a copy brings from ${from.name}.`;
};

const differsText = ({ copy, from, to }: ComparedProps) => {
  const lacking = copy.groups.flatMap(({ rows }) => bringable(rows)).length;
  const picked = pickedKeys(copy).length;
  const had = from.state === "offline" ? "had when it last answered" : "has";
  const lacks = `${to.name} lacks ${countWords(lacking, "thing")} that ${from.name} ${had}.`;

  if (picked === 0) {
    return `${lacks} You left out all of it.`;
  }

  return picked === lacking
    ? `${lacks} A copy adds ${lacking === 1 ? "it" : "them"}, and takes nothing off.`
    : `${lacks} A copy adds ${picked}, and takes nothing off.`;
};

const FootNote = (props: ComparedProps) => {
  const { hubKey, standing, to } = props;

  switch (standing.kind) {
    case "blocked": {
      return <Blocked hubKey={hubKey} name={to.name} why={standing.why} />;
    }

    case "busy": {
      return `${to.name} is setting itself up now, and takes a copy once that is done.`;
    }

    case "going": {
      return standing.hasMore
        ? `Keep this page open. The copy goes in parts, and the page asks ${to.name} for each once the one before it is done.`
        : `You can leave this page. ${to.name} goes on by itself.`;
    }

    case "reporting": {
      return `${to.name} tells the hub what it has once a minute, and then it shows here.`;
    }

    case "settled": {
      return settledText(props);
    }

    case "ready": {
      const { restarts, waits } = standing;

      if (waits) {
        return `Going on restarts T3 Code on ${to.name}, which ends the agent sessions open in it.`;
      }

      return restarts.length === 0
        ? differsText(props)
        : `${differsText(props)} Installing ${listed(restarts)} restarts T3 Code there, which ends the agent sessions open in it.`;
    }

    default: {
      return standing satisfies never;
    }
  }
};

const labelOf = (standing: CopyStanding, to: Machine) => {
  if (standing.kind === "ready" && standing.waits) {
    return "Restart T3 Code and go on";
  }

  return standing.kind === "ready" && standing.isAgain
    ? "Try again"
    : `Copy to ${to.name}`;
};

const FootAction = ({
  copy,
  onSignIns,
  signIns,
  standing,
  to,
}: ComparedProps & { onSignIns: () => void }) => {
  const { kind } = standing;

  if (kind === "settled") {
    return signIns === 0 ? null : (
      <button className={PRIMARY} onClick={onSignIns} type="button">
        See what is left
      </button>
    );
  }

  if (kind === "blocked") {
    return null;
  }

  const isGoing = kind === "going" || kind === "reporting";
  const keys = pickedKeys(copy);
  const isOff = kind !== "ready" || keys.length === 0;

  return (
    <button
      aria-busy={isGoing}
      aria-disabled={isOff}
      className={PRIMARY}
      onClick={() => {
        if (!isOff) {
          copyingStore.start({
            keys,
            asks: asksOf(copy, standing.waits || standing.restarts.length > 0),
            to: to.name,
          });
        }
      }}
      type="button"
    >
      <BusyLabel
        busy={isGoing}
        idle={labelOf(standing, to)}
        working={HUB_ACTIONS.copy.busyLabel}
      />
    </button>
  );
};

interface PairProps {
  from: Machine;
  hubKey: string | null;
  now: number;
  picker: ReactNode;
  to: Machine;
}

const Pair = ({ from, hubKey, now, picker, to }: PairProps) => {
  const pair = `${from.name} ${to.name}`;
  const [left, setLeft] = useState({ keys: NONE, pair });
  const copying = useCopying(to);
  const signIns = useSignIns(to);
  const foot = useRef<HTMLDivElement>(null);
  const todo = useRef<HTMLDivElement>(null);

  const leftOut = left.pair === pair ? left.keys : NONE;
  const copy = setupCopy(from, to, leftOut);
  const standing = standingOf(copy, to, copying);

  useFocusNext(
    foot,
    standing.kind === "going" || standing.kind === "reporting"
  );

  useEffect(
    () => () => {
      copyingStore.forgetRefused(to.name);
    },
    [to.name]
  );

  const shared = {
    copy,
    from,
    hubKey,
    standing,
    to,
    signIns: signIns.waiting.length,
  };

  const leave: OnLeave = (keys, isOut) => {
    const next = new Set(leftOut);

    for (const key of keys) {
      if (isOut) {
        next.add(key);
      } else {
        next.delete(key);
      }
    }

    setLeft({ keys: next, pair });
  };

  return (
    <>
      <Card flush>
        {picker}
        {copying === null ? null : (
          <div className="border-line border-t">
            <Progress copying={copying} key={to.name} now={now} to={to} />
          </div>
        )}
        <CardFoot
          note={
            <div
              className="flex min-h-9 items-center outline-none"
              ref={foot}
              tabIndex={-1}
            >
              <output>
                <FootNote {...shared} />
              </output>
            </div>
          }
        >
          <FootAction
            {...shared}
            onSignIns={() => {
              todo.current?.scrollIntoView({ block: "start" });
              todo.current?.focus({ preventScroll: true });
            }}
          />
        </CardFoot>
      </Card>
      {to.chosen === null ? null : (
        <>
          {copy.groups.map((group) => (
            <Group
              brought={copying?.keys ?? NONE}
              group={group}
              key={group.kind}
              onLeave={leave}
              standing={standing}
            />
          ))}
          <p className="text-muted text-sm leading-normal">
            {copy.stays.length === 0
              ? null
              : `Only ${to.name} has ${listed(copy.stays)}. A copy leaves that there. `}
            No login is copied, nor T3 Code’s other settings, agent rules, MCP
            servers or repositories.{" "}
            <DocsLink to="manage-machines.md#copy-a-setup">
              What a copy brings
            </DocsLink>
          </p>
        </>
      )}
      {signIns.listed.length === 0 ? null : (
        <SignIns {...signIns} headRef={todo} machine={to} />
      )}
    </>
  );
};

const only = (machines: readonly Machine[]) =>
  machines.length === 1 ? (machines[0] ?? null) : null;

interface CopySetupProps {
  from?: string;
  hubKey: string | null;
  machines: readonly Machine[];
  now: number;
  to?: string;
}

const missingText = (names: readonly string[]) =>
  `This hub has no machine called ${listed(names)}. Pick another.`;

/**
 * Copies what one machine has to another: which two, what differs between them, the one button that
 * asks for it, how that goes, and which accounts are left to sign in to. What it shows comes from the
 * reports of the two machines, so it is as true after a reload or from another browser.
 */
export const CopySetup = ({
  from,
  hubKey,
  machines,
  now,
  to,
}: CopySetupProps) => {
  const may = useMay();
  const known = machines.filter((machine) => !isTailscaleOnly(machine));
  const named = (name = "") => machineNamed(known, name);

  const given = { from: named(from), to: named(to) };

  const source =
    given.from ??
    only(known.filter((each) => each !== given.to && canCopyFrom(each)));

  const target =
    given.to === null || given.to === source
      ? only(known.filter((each) => each !== source))
      : given.to;

  const gone = [from, to].flatMap((name) =>
    name === undefined || named(name) !== null ? [] : [name]
  );

  const picker = <PairPicker from={source} machines={known} to={target} />;

  if (known.length < 2) {
    return (
      <EmptyCard>
        A copy goes from one machine to another, and this hub has only one.
        {may("enroll") ? (
          <PageLink
            className={TEXT_LINK}
            href={hrefOf({ kind: "provision", way: "code" })}
          >
            Add a machine
          </PageLink>
        ) : null}
      </EmptyCard>
    );
  }

  const isReady = source !== null && canCopyFrom(source) && target !== null;

  const saidNothing = () => {
    if (gone.length > 0) {
      return missingText(gone);
    }

    if (source !== null && !canCopyFrom(source)) {
      return `${source.name} has not said what it has, so there is nothing to copy from it yet.`;
    }

    return known.some(canCopyFrom)
      ? "Pick the machine to copy from, and the one to change."
      : "None of your machines has said what it has yet. A machine does once devbox is set up on it.";
  };

  return (
    <div className="@container flex max-w-(--measure) flex-col gap-6">
      {isReady && gone.length === 0 ? (
        <Pair
          from={source}
          hubKey={hubKey}
          now={now}
          picker={picker}
          to={target}
        />
      ) : (
        <Card flush>
          {picker}
          <CardFoot note={saidNothing()} />
        </Card>
      )}
    </div>
  );
};
