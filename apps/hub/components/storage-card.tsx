"use client";

import { useId, useState } from "react";
import type { ReactNode } from "react";

import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import { SMALL_ACTION, SMALL_ACTION_LINK } from "@/components/frame";
import { Refusal, RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Away } from "@/components/standing";
import { DiskBar } from "@/components/storage-bar";
import { Goes, Going } from "@/components/storage-goes";
import {
  Full,
  GroupMark,
  Held,
  RowOpener,
  Stays,
  Tick,
  Went,
} from "@/components/storage-parts";
import { DOCS } from "@/lib/integrations";
import { ago, lastSeen } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { groupsOf, roomText, tickedOf } from "@/lib/storage";
import type { Without } from "@/lib/storage";
import { storageStore } from "@/lib/storage-store";
import { hasGoes, isBusy } from "@/lib/storage-view";
import type { Seen } from "@/lib/storage-view";
import {
  endedWords,
  FIRST_LOOK,
  rowWords,
  withoutWords,
} from "@/lib/storage-words";

const JUST_MS = 60_000;
const ALLOW = `${DOCS}/daemon.md#move-a-machine-from-its-spoke-to-devboxd`;

const kindsOf = ({ storage }: Machine) =>
  groupsOf(storage?.goes ?? []).flatMap(({ goes }) =>
    goes.map(({ kind }) => kind)
  );

const Update = ({ name }: { name: string }) => {
  const control = useMachineAction(name);

  return (
    <>
      <ActionButton
        action="update"
        className={SMALL_ACTION}
        control={control}
      />
      <span className="basis-full empty:hidden">
        <ActionNotice control={control} eligible={["update"]} showLog={false} />
      </span>
    </>
  );
};

interface MendProps {
  machine: Machine;
  why: Without;
}

const Mend = ({ machine: { name }, why }: MendProps) => {
  const may = useMay();

  if (why === "old") {
    return may("update") ? <Update name={name} /> : null;
  }

  if (why === "untrusted") {
    return (
      <PageLink
        className={SMALL_ACTION_LINK}
        href={hrefOf({ name, kind: "machine", tab: "users" })}
      >
        Let the hub act
      </PageLink>
    );
  }

  return why === "not-allowed" ? (
    <a
      className={SMALL_ACTION_LINK}
      href={ALLOW}
      rel="noreferrer"
      target="_blank"
    >
      Let the hub act
    </a>
  ) : null;
};

const since = (at: string, now: number) =>
  now - Date.parse(at) < JUST_MS ? "just now" : ago(at, now);

const doingOf = ({ machine, view }: Seen, now: number) => {
  const at = machine.storage?.at ?? null;

  switch (view.kind) {
    case "clearing": {
      return "Clearing now";
    }

    case "cleared": {
      return `Cleared ${since(view.last.at, now)}`;
    }

    case "ended": {
      return view.ok ? "Adding up what came back" : "Stopped before the end";
    }

    case "looking": {
      return "Looking now";
    }

    case "ready": {
      return view.isLooking || at === null
        ? "Looking now"
        : `Looked ${since(at, now)}`;
    }

    case "unknown": {
      return `Says it is “${view.state}”`;
    }

    case "unlooked": {
      return "Not looked yet";
    }

    case "without": {
      return view.isClearing
        ? "Went offline while it cleared"
        : withoutWords(view.why).state;
    }

    default: {
      return view satisfies never;
    }
  }
};

const plainOf = ({ machine: { name }, view }: Seen) => {
  switch (view.kind) {
    case "looking":
    case "unlooked": {
      return FIRST_LOOK;
    }

    case "unknown": {
      return "This page does not know that yet. Update the hub.";
    }

    case "without": {
      return view.isClearing
        ? `What went shows once ${name} is back.`
        : withoutWords(view.why).why;
    }

    case "cleared":
    case "clearing":
    case "ended":
    case "ready": {
      return null;
    }

    default: {
      return view satisfies never;
    }
  }
};

const totalOf = (seen: Seen) => {
  const { back, hasUnsized, view } = seen;

  if (view.kind === "cleared") {
    return view.last.back > 0 ? roomText(view.last.back) : null;
  }

  if (!hasGoes(seen)) {
    return null;
  }

  return back > 0 || !hasUnsized ? roomText(back) : "No size";
};

const Trouble = ({ seen: { machine, standing, view } }: { seen: Seen }) => {
  const { clearing, look } = standing;

  const messages = [
    clearing?.phase === "refused" ? clearing.message : null,
    look?.phase === "refused" ? look.message : null,
    view.kind === "clearing" ? (view.going?.trouble ?? null) : null,
  ].filter((each) => each !== null);

  const isLost = view.kind === "ended" && (view.isLate || !view.ok);

  return (
    <>
      {messages.map((message) => (
        <p className="text-sm" key={message}>
          <Refusal>{message}</Refusal>
        </p>
      ))}
      {isLost ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Refusal>{endedWords(machine.name, view.ok)}</Refusal>
          <PageLink
            className={SMALL_ACTION_LINK}
            href={hrefOf({
              kind: "machine",
              name: machine.name,
              tab: "activity",
            })}
          >
            View its log
          </PageLink>
        </p>
      ) : null}
    </>
  );
};

interface CardProps {
  /** Whether the person may clear. */
  canPick: boolean;
  now: number;
  seen: Seen;
}

const Body = ({ canPick, seen }: Omit<CardProps, "now">) => {
  const { filled, machine, standing, view } = seen;
  const { storage } = machine;

  if (storage === undefined || plainOf(seen) !== null) {
    return null;
  }

  const isGoing = view.kind === "clearing" || view.kind === "ended";
  let half: ReactNode = null;

  if (isGoing) {
    half = <Going storage={storage} view={view} />;
  } else if (view.kind === "cleared") {
    half = <Went last={view.last} />;
  } else if (hasGoes(seen)) {
    half = (
      <Goes
        canPick={canPick}
        machine={machine}
        standing={standing}
        storage={storage}
      />
    );
  }

  return (
    <>
      {filled === null ? null : <DiskBar filled={filled} />}
      <div
        className={`grid items-start gap-x-8 gap-y-4 ${half === null ? "" : "@3xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]"}`}
      >
        {half}
        <Stays storage={storage} />
      </div>
    </>
  );
};

const isInRun = ({ view: { kind } }: Seen) =>
  kind === "cleared" || kind === "clearing" || kind === "ended";

const RunLead = ({ seen }: { seen: Seen }) => {
  if (isBusy(seen)) {
    return <GroupMark phase="now" />;
  }

  return seen.view.kind === "cleared" && seen.view.last.back > 0 ? (
    <GroupMark phase="did" />
  ) : (
    <span className="size-4.5 shrink-0" />
  );
};

const All = ({ canPick, seen }: Omit<CardProps, "now">) => {
  const { machine, standing } = seen;
  const kinds = kindsOf(machine);

  if (canPick && isInRun(seen)) {
    return <RunLead seen={seen} />;
  }

  return canPick && hasGoes(seen) ? (
    <Tick
      label={`All of ${machine.name}, ${totalOf(seen) ?? "nothing"}`}
      on={tickedOf(standing.choices, kinds)}
      onTick={(isOn) => {
        storageStore.tickKinds(machine, kinds, isOn);
      }}
    />
  ) : null;
};

const Lead = ({ canPick, seen }: Omit<CardProps, "now">) => {
  if (isBusy(seen) && !(canPick && isInRun(seen))) {
    return <RunMark status="running" />;
  }

  const { view } = seen;

  return view.kind === "without" && view.why === "away" ? <Away /> : null;
};

const isPlainReady = ({ view }: Seen) =>
  view.kind === "ready" && !view.isLooking;

interface AboutProps extends CardProps {
  goes?: string | null;
}

const About = ({ canPick, goes = null, now, seen }: AboutProps) => {
  const { filled, machine, view } = seen;
  const seenAt = lastSeen(machine, now);

  return (
    <span className="text-muted flex min-w-0 flex-wrap items-center gap-x-3 text-xs">
      {filled === null || view.kind === "without" ? null : (
        <Full percent={filled.percent} />
      )}
      <span className="flex min-w-0 items-center gap-2">
        <Lead canPick={canPick} seen={seen} />
        <Held room={goes}>
          {(isPlainReady(seen) ? goes : null) ?? doingOf(seen, now)}
          {seenAt === null ? null : `, seen ${seenAt}`}
        </Held>
      </span>
    </span>
  );
};

interface NameProps extends AboutProps {
  id: string;
}

const Name = ({ canPick, goes, id, now, seen }: NameProps) => {
  const { name } = seen.machine;

  return (
    <span className="min-w-0 flex-1">
      <h2 className="flex min-w-0 text-sm" id={id}>
        <PageLink
          className="text-fg font-heading flex min-w-0 underline-offset-4 hover:underline"
          href={hrefOf({ name, kind: "machine", tab: "overview" })}
        >
          <Clipped>{name}</Clipped>
        </PageLink>
      </h2>
      <About canPick={canPick} goes={goes} now={now} seen={seen} />
    </span>
  );
};

/** One machine on Storage: how full it is, what goes, what stays, and how a clear on it went. */
export const StorageCard = ({ canPick, now, seen }: CardProps) => {
  const id = useId();
  const { machine, view } = seen;
  const plain = plainOf(seen);

  return (
    <section
      aria-labelledby={id}
      className="edge rounded-frame @container flex min-w-0 flex-col gap-4 p-4 sm:p-6"
    >
      <header className="flex flex-wrap items-center gap-3">
        <All canPick={canPick} seen={seen} />
        <Name canPick={canPick} id={id} now={now} seen={seen} />
        <span className="text-lg tabular-nums empty:hidden">
          {totalOf(seen)}
        </span>
        {view.kind === "without" ? (
          <Mend machine={machine} why={view.why} />
        ) : null}
      </header>
      <Trouble seen={seen} />
      {plain === null ? null : (
        <p className="text-muted text-sm wrap-anywhere">{plain}</p>
      )}
      <Body canPick={canPick} seen={seen} />
    </section>
  );
};

const briefOf = (seen: Seen) =>
  seen.view.kind === "ready" || isInRun(seen)
    ? rowWords(groupsOf(seen.machine.storage?.goes ?? []))
    : null;

/** One machine of many on Storage: a line that opens into what its card shows. */
export const StorageRow = ({ canPick, now, seen }: CardProps) => {
  const id = useId();
  const box = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { filled, machine, view } = seen;
  const canOpen = machine.storage !== undefined && plainOf(seen) === null;
  const isShut = !isOpen || !canOpen;

  return (
    <li
      aria-labelledby={id}
      className="border-line @container flex min-w-0 flex-col border-b px-4 py-3 last:border-b-0 sm:px-6"
    >
      <div className="flex min-h-10 flex-wrap items-center gap-3">
        {canPick ? (
          <span className="w-4.5 shrink-0">
            <All canPick={canPick} seen={seen} />
          </span>
        ) : null}
        <Name
          canPick={canPick}
          goes={isShut ? briefOf(seen) : null}
          id={id}
          now={now}
          seen={seen}
        />
        {filled === null || !canOpen || isOpen ? null : (
          <span className="hidden w-32 shrink-0 @2xl:block @4xl:w-56">
            <DiskBar filled={filled} thin />
          </span>
        )}
        {canOpen ? (
          <span className="min-w-18 shrink-0 text-right text-sm tabular-nums">
            {totalOf(seen)}
          </span>
        ) : null}
        {view.kind === "without" ? (
          <Mend machine={machine} why={view.why} />
        ) : null}
        {canOpen ? (
          <RowOpener
            controls={box}
            isOpen={isOpen}
            label={machine.name}
            onToggle={() => {
              setIsOpen(!isOpen);
            }}
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-2 pt-2 empty:hidden">
        <Trouble seen={seen} />
      </div>
      {isShut ? null : (
        <div className="flex flex-col gap-4 pt-3 pb-4" id={box}>
          <Body canPick={canPick} seen={seen} />
        </div>
      )}
    </li>
  );
};
