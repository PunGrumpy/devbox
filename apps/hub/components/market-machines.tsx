"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { Ask, RunOn, useAnchor, useFocusNext } from "@/components/actions";
import { SystemMark } from "@/components/brand";
import { Progress, useCopying } from "@/components/copy-progress";
import { SMALL_ACTION } from "@/components/frame";
import { TEXT_LINK } from "@/components/list";
import { RunMark, SeverityMark } from "@/components/mark";
import { FirstRows } from "@/components/market-rows";
import { MoreMenu } from "@/components/more-menu";
import { PageLink } from "@/components/page-link";
import { Setting, SettingCard } from "@/components/setting";
import { SignInRow, useSignIns } from "@/components/sign-ins";
import { addingStore } from "@/lib/adding";
import { appOf } from "@/lib/agents";
import type { OneTick } from "@/lib/copy-one";
import {
  applyingStore,
  copyingStore,
  copyingTo,
  getServerCopyings,
  isCopying,
} from "@/lib/copying";
import type { Copying } from "@/lib/copying";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { install, startAgain, takeOff } from "@/lib/market-asks";
import type { EntryId } from "@/lib/market-ids";
import {
  canChange,
  canRemove,
  installStand,
  isAbout,
  isRemoval,
  onMachine,
  versionOn,
  whyNot,
} from "@/lib/market-standing";
import type { OnMachine } from "@/lib/market-standing";
import { removalQuestion } from "@/lib/marketplace";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { isLockedTick } from "@/lib/setup-change";
import { isTooOldToSignIn, signInDriver } from "@/lib/sign-ins";

const isHeldBack = ({ phase }: Copying) =>
  phase === "refused" || phase === "stopped";

/** The machines this page asked something about `tick`, by name. */
export const useAskedOn = (
  tick: OneTick | null,
  machines: readonly Machine[]
) => {
  const copyings = useSyncExternalStore(
    copyingStore.subscribe,
    copyingStore.getCopyings,
    getServerCopyings
  );

  const applyings = useSyncExternalStore(
    applyingStore.subscribe,
    applyingStore.getCopyings,
    getServerCopyings
  );

  const asked = machines.filter(
    (machine) =>
      tick !== null &&
      [
        copyingTo(copyings.get(machine.name), machine),
        copyingTo(applyings.get(machine.name), machine, "apply"),
      ].some((each) => isAbout(tick, each))
  );

  return new Set(asked.map(({ name }) => name));
};

/** What this page asked of `machine` about `tick`, while it goes or where it stopped. */
export const useAsked = (tick: OneTick, machine: Machine) => {
  const copying = useCopying(machine);
  const applying = useCopying(machine, "apply");
  const { name } = machine;

  useEffect(
    () => () => {
      copyingStore.forgetRefused(name);
      applyingStore.forgetRefused(name);
    },
    [name]
  );

  const asked = [applying, copying].filter(
    (each): each is Copying => isAbout(tick, each) && each.phase !== "ended"
  );

  return {
    applying,
    copying,
    isBusy: isCopying(applying) || isCopying(copying),
    shown: asked.find((each) => isCopying(each)) ?? asked.at(0) ?? null,
  };
};

/** How a run about `tick` goes on `machine`, with a button to try again where it stopped. */
export const AskedProgress = ({
  asked: { applying, isBusy, shown },
  machine,
  now,
  tick,
}: {
  asked: ReturnType<typeof useAsked>;
  machine: Machine;
  now: number;
  tick: OneTick;
}) => {
  if (shown === null) {
    return null;
  }

  const isApply = shown === applying;
  const isGone = isApply && isRemoval(shown);
  const waits = shown.phase === "stopped" && shown.waits;

  const again = () => {
    if (!isApply) {
      install(tick, machine, waits);
    } else if (isGone) {
      takeOff(tick, machine);
    } else {
      startAgain(tick, machine);
    }
  };

  return (
    <div className="-mx-4 -my-3">
      <Progress
        copying={shown}
        now={now}
        to={machine}
        work={isGone ? "removal" : "install"}
      >
        {isHeldBack(shown) && !isBusy ? (
          <button
            aria-label={`${waits ? "Restart T3 Code and go on" : "Try again"} on ${machine.name}`}
            className={SMALL_ACTION}
            onClick={again}
            type="button"
          >
            {waits ? "Restart and go on" : "Try again"}
          </button>
        ) : null}
      </Progress>
    </div>
  );
};

const Trouble = ({ children }: { children: ReactNode }) => (
  <span className="text-fg flex items-start gap-2">
    <SeverityMark severity="warning" />
    <span className="min-w-0 wrap-anywhere">{children}</span>
  </span>
);

const accountsOf = ({ id }: OneTick, { accounts = [] }: Machine) =>
  accounts.filter(({ driver }) => appOf(driver) === id).length;

const hasText = (tick: OneTick, machine: Machine) => {
  const version = versionOn(tick, machine);

  if (version !== null) {
    return version;
  }

  const count = tick.kind === "agents" ? accountsOf(tick, machine) : 0;

  return count === 0
    ? "Installed"
    : `Installed, with ${countWords(count, "account")}`;
};

interface SaysProps {
  machine: Machine;
  stand: OnMachine;
  tick: OneTick;
}

const Says = ({ machine, stand, tick }: SaysProps) => {
  const mayAdd = useMay()("copy");
  const why = mayAdd ? whyNot(machine) : null;

  switch (stand.kind) {
    case "cannot": {
      return stand.why;
    }

    case "coming": {
      return (
        <span className="flex items-center gap-2">
          <RunMark status="running" />
          On its way
        </span>
      );
    }

    case "has": {
      return hasText(tick, machine);
    }

    case "lacks": {
      const told = installStand(tick, machine, null);

      return mayAdd && told.kind === "cannot" ? told.note : "Not there";
    }

    case "missing": {
      return (
        <Trouble>
          {`${machine.name} chose it, and does not have it.`} {why}
        </Trouble>
      );
    }

    case "signed-out": {
      return (
        <Trouble>
          {`${countWords(stand.accounts.length, "account")} not signed in`}
        </Trouble>
      );
    }

    case "stopped": {
      return (
        <Trouble>
          It is installed, and does not run. {canChange(machine) ? null : why}
          {tick.id === "capy" ? (
            <>
              {" "}
              If it was never paired,{" "}
              <RunOn command="~/.capy/bin/capy dock" name={machine.name} />{" "}
              first.
            </>
          ) : null}
        </Trouble>
      );
    }

    case "unkept": {
      return "Installed, and devbox does not keep it";
    }

    case "unknown": {
      return "devbox there has not said what it has";
    }

    default: {
      return stand satisfies never;
    }
  }
};

interface ActProps extends SaysProps {
  id: EntryId;
  isBusy: boolean;
}

const ACTS: Partial<Record<OnMachine["kind"], string>> = {
  lacks: "Install",
  missing: "Try again",
  stopped: "Start it",
  unkept: "Keep it",
};

const Act = ({ id, isBusy, machine, stand: { kind }, tick }: ActProps) => {
  const may = useMay();
  const label = ACTS[kind];

  const isOpen =
    kind === "stopped"
      ? canChange(machine)
      : may("copy") && installStand(tick, machine, null).kind === "open";

  const act = () => {
    if (kind === "stopped") {
      startAgain(tick, machine);
    } else if (kind === "missing") {
      install(tick, machine, false);
    } else {
      addingStore.open(id, machine.name);
    }
  };

  return label !== undefined && isOpen ? (
    <button
      aria-label={`${label} on ${machine.name}`}
      className={SMALL_ACTION}
      disabled={isBusy}
      onClick={act}
      type="button"
    >
      {label}
    </button>
  ) : null;
};

const RemoveMenu = ({ id, isBusy, machine, tick }: Omit<ActProps, "stand">) => {
  const { attach, element, ref } = useAnchor();
  const [asking, setAsking] = useState(false);

  useFocusNext(ref, asking);

  return (
    <>
      <MoreMenu
        asking={asking}
        busy={isBusy}
        choices={
          canRemove(tick, machine) && !isLockedTick(machine, tick)
            ? [
                {
                  disabled: isBusy,
                  key: "remove",
                  label: "Remove",
                  onSelect: () => {
                    setAsking(true);
                  },
                },
              ]
            : []
        }
        name={machine.name}
        onTakeBack={() => {
          setAsking(false);
        }}
        ref={attach}
      />
      <Ask
        anchor={element}
        confirmLabel="Remove"
        message={removalQuestion(id, machine)}
        onCancel={() => {
          setAsking(false);
        }}
        onConfirm={() => {
          setAsking(false);
          takeOff(tick, machine);
        }}
        open={asking}
      />
    </>
  );
};

const SignInThere = ({ machine }: { machine: Machine }) => (
  <p className="text-muted px-4 py-3 text-xs leading-normal">
    {isTooOldToSignIn(machine) ? (
      <>
        <RunOn command="devbox update" name={machine.name} />, and this page
        signs it in with a link.
      </>
    ) : (
      `Sign in to it in the T3 Code of ${machine.name}: open Settings, then Providers.`
    )}
  </p>
);

interface MachineRowProps {
  id: EntryId;
  machine: Machine;
  now: number;
  tick: OneTick;
}

const MachineRow = ({ id, machine, now, tick }: MachineRowProps) => {
  const may = useMay();
  const asked = useAsked(tick, machine);
  const signIns = useSignIns(machine);
  const stand = onMachine(tick, machine);
  const { isBusy, shown } = asked;

  const accounts =
    tick.kind === "agents" && shown === null && stand.kind !== "unknown"
      ? signIns.listed.filter(({ driver }) => appOf(driver) === tick.id)
      : [];

  const waiting = new Set(signIns.waiting.map((account) => account.id));
  const isLeft = accounts.some((account) => waiting.has(account.id));

  const isElsewhere =
    may("sign-in") &&
    isLeft &&
    accounts.every((account) => signInDriver(machine, account) === null);

  const isSignedIn = stand.kind === "signed-out" && !isLeft;

  return (
    <Setting
      about={
        shown === null ? (
          <Says
            machine={machine}
            stand={isSignedIn ? { kind: "has" } : stand}
            tick={tick}
          />
        ) : undefined
      }
      mark={<SystemMark machine={machine} />}
      more={
        shown === null && accounts.length === 0 ? undefined : (
          <>
            <AskedProgress
              asked={asked}
              machine={machine}
              now={now}
              tick={tick}
            />
            {accounts.length === 0 ? null : (
              <div className="border-line -mx-4 -mb-3 border-t">
                <ul className="divide-line divide-y">
                  {accounts.map((account) => (
                    <SignInRow
                      account={account}
                      isDone={!waiting.has(account.id)}
                      key={account.id}
                      machine={machine}
                      signingIns={signIns.signingIns}
                    />
                  ))}
                </ul>
                {isElsewhere ? <SignInThere machine={machine} /> : null}
              </div>
            )}
          </>
        )
      }
      name={
        <PageLink
          className={TEXT_LINK}
          href={hrefOf({
            kind: "machine",
            name: machine.name,
            tab: "overview",
          })}
        >
          {machine.name}
        </PageLink>
      }
    >
      {shown === null ? (
        <Act
          id={id}
          isBusy={isBusy}
          machine={machine}
          stand={stand}
          tick={tick}
        />
      ) : null}
      <RemoveMenu id={id} isBusy={isBusy} machine={machine} tick={tick} />
    </Setting>
  );
};

interface EntryMachinesProps {
  id: EntryId;
  machines: readonly Machine[];
  now: number;
  tick: OneTick;
}

/**
 * Each machine of this hub, how an agent, app or tool stands there, and what can be done about it.
 * Those that never said what they have come last, and one that was asked always shows.
 */
export const EntryMachines = ({ machines, ...rest }: EntryMachinesProps) => {
  const { tick } = rest;
  const asked = useAskedOn(tick, machines);

  const isSilent = (machine: Machine) =>
    onMachine(tick, machine).kind === "unknown";

  return (
    <FirstRows
      isKept={({ name }) => asked.has(name)}
      rows={[
        ...machines.filter((machine) => !isSilent(machine)),
        ...machines.filter(isSilent),
      ]}
      title="Your machines"
    >
      {(shown) => (
        <SettingCard>
          {shown.map((machine) => (
            <MachineRow key={machine.name} machine={machine} {...rest} />
          ))}
        </SettingCard>
      )}
    </FirstRows>
  );
};
