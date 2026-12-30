"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Command } from "@/components/command";
import { ACTION, PANEL, PRIMARY, SMALL_QUIET } from "@/components/frame";
import { TickMark } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RoleNote } from "@/components/role";
import { ThingMark } from "@/components/setup-things";
import { SETUP_GRID, SETUP_MAIN, SETUP_SIDE } from "@/components/setups-frame";
import {
  SignInBody,
  useSettledSignIns,
  useSignIn,
  useSigningIns,
} from "@/components/sign-in";
import { useOneStop } from "@/components/use-one-stop";
import { accountDriverOf } from "@/lib/copy-ask";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { followFocus, giveFocusBack } from "@/lib/page-focus";
import { hrefOf } from "@/lib/route";
import { DRIVER_NAME } from "@/lib/setups-add";
import { calledOf } from "@/lib/setups-view";
import {
  byAccount,
  leftWords,
  nextStop,
  walkOf,
  walkWords,
} from "@/lib/setups-walk";
import type { Mistaken, WalkStop } from "@/lib/setups-walk";
import { signInDriver } from "@/lib/sign-ins";
import { isDoneHere, isGoing, signingInStore, turnOf } from "@/lib/signing-in";
import type { SigningIns } from "@/lib/signing-in";

import type { Setup } from "../../../packages/machine/src/setup";

const NOBODY: ReadonlySet<string> = new Set();

const startAt = ({ account, machine }: WalkStop) => {
  const driver = signInDriver(machine, account);

  if (driver === null) {
    signingInStore.takeBack();
  } else {
    signingInStore.start({
      driver,
      account: account.id,
      machine: machine.name,
    });
  }
};

const agentOf = ({ account }: WalkStop) => {
  const driver = accountDriverOf(account.driver);

  return driver === null ? account.driver : DRIVER_NAME[driver];
};

interface CardProps {
  before: WalkStop | null;
  hasNext: boolean;
  onBegin: () => void;
  onSkip: () => void;
  place: string | null;
  signingIns: SigningIns;
  stop: WalkStop;
}

const browserWords = (stop: WalkStop, before: WalkStop | null) =>
  before?.thing.id === stop.thing.id
    ? `Your browser is signed in to ${calledOf(stop.thing)} already.`
    : null;

const isChecking = ({ open }: SigningIns) =>
  open !== null && isGoing(open.turn) && open.turn.phase === "checking";

const Card = ({
  before,
  hasNext,
  onBegin,
  onSkip,
  place,
  signingIns,
  stop,
}: CardProps) => {
  const { account, machine, thing } = stop;
  const card = useRef<HTMLDivElement>(null);
  const signIn = useSignIn(machine, account, signingIns);
  const { command, driver, isCommandOpen, toggleCommand, turn } = signIn;
  const phase = turn?.phase ?? null;
  const isHeld = isChecking(signingIns);
  const said = browserWords(stop, before);

  useEffect(() => {
    giveFocusBack(card.current);

    if (phase === "waiting" && document.activeElement === card.current) {
      card.current
        ?.querySelector<HTMLElement>("a[target=_blank]")
        ?.focus({ preventScroll: true });
    }
  }, [phase]);

  return (
    <section
      aria-label={`Sign in to ${calledOf(thing)} on ${machine.name}`}
      className={`${PANEL} outline-none`}
      ref={card}
      tabIndex={-1}
    >
      <header className="border-line flex min-h-17 items-center gap-3 border-b px-4 py-3">
        <ThingMark thing={thing} />
        <div className="flex min-w-0 flex-col">
          <h2 className="font-heading min-w-0 text-sm wrap-anywhere">
            {calledOf(thing)}
          </h2>
          <p className="text-muted text-xs wrap-anywhere">
            {`${agentOf(stop)} on ${machine.name}`}
            {place === null ? null : `, ${place}`}
          </p>
        </div>
      </header>
      <div className="flex min-h-48 flex-col gap-4 p-4 text-sm">
        {said === null ? null : <p className="text-muted">{said}</p>}
        {turn === null && driver !== null ? (
          <div className="flex flex-col items-start gap-4">
            <p className="text-muted">
              {`${machine.name} gives a link that you open in this browser. The login stays on ${machine.name}.`}
            </p>
            <button
              aria-disabled={isHeld}
              className={PRIMARY}
              onClick={() => {
                if (!isHeld) {
                  onBegin();
                }
              }}
              type="button"
            >
              Get the link
            </button>
          </div>
        ) : null}
        <SignInBody
          account={account}
          machine={machine}
          signIn={{
            ...signIn,
            hasSibling: said === null && (before !== null || signIn.hasSibling),
          }}
        />
      </div>
      <footer className="border-line flex min-h-13 items-center justify-between gap-2 border-t px-2 py-2">
        <button
          aria-disabled={isHeld || !hasNext}
          aria-label={`Skip ${calledOf(thing)} on ${machine.name}`}
          className={`${SMALL_QUIET} off:cursor-default off:opacity-50`}
          onClick={() => {
            if (!isHeld && hasNext) {
              onSkip();
            }
          }}
          type="button"
        >
          Skip
        </button>
        {driver === null || command === null || phase === "same" ? null : (
          <button
            aria-expanded={isCommandOpen}
            aria-label={`Command for ${calledOf(thing)}`}
            className={`${SMALL_QUIET} aria-expanded:text-fg`}
            onClick={toggleCommand}
            type="button"
          >
            Command
          </button>
        )}
      </footer>
    </section>
  );
};

interface AccountsProps {
  current: WalkStop | null;
  isHeld: boolean;
  onGo: (stop: WalkStop) => void;
  skipped: ReadonlySet<string>;
  stops: readonly WalkStop[];
}

const Accounts = ({ current, isHeld, onGo, skipped, stops }: AccountsProps) => {
  const accounts = byAccount(stops);

  const { onKeyDownCapture, stopAt } = useOneStop(
    accounts.map(({ thing }) => thing.id)
  );

  return (
    <ul
      aria-label="Accounts"
      className="border-line divide-line divide-y border-y"
      onKeyDownCapture={onKeyDownCapture}
    >
      {accounts.map((each) => {
        const { thing } = each;
        const next = each.stops.find(({ isDone }) => !isDone);
        const isNow = current?.thing.id === thing.id;

        return (
          <li key={thing.id}>
            <button
              {...stopAt(thing.id)}
              aria-current={isNow ? "step" : undefined}
              aria-disabled={next === undefined || isHeld}
              className="text-muted hover:text-fg aria-[current]:text-fg off:cursor-default off:hover:text-muted flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-3 py-1 text-left text-sm transition-[color] duration-(--speed-quick)"
              onClick={() => {
                if (next !== undefined && !isHeld && !isNow) {
                  onGo(next);
                }
              }}
              type="button"
            >
              {next === undefined ? (
                <span className="flex w-6 shrink-0 justify-center">
                  <TickMark className="size-3" />
                </span>
              ) : (
                <ThingMark thing={thing} />
              )}
              <span className="flex min-w-0 flex-1">
                <Clipped>{calledOf(thing)}</Clipped>
              </span>
              <Clipped className="text-muted max-w-1/2 shrink-0 text-xs tabular-nums">
                {walkWords(each, skipped)}
              </Clipped>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

const OtherAccounts = ({ rows }: { rows: readonly Mistaken[] }) =>
  rows.length === 0 ? null : (
    <ul className={`${PANEL} divide-line divide-y`}>
      {rows.map(({ as, command, key, machine, thing }) => (
        <li className="flex flex-col gap-3 p-4 text-sm" key={key}>
          <p className="flex items-start gap-2">
            <SeverityMark severity="warning" />
            <span className="min-w-0 wrap-anywhere">
              {as === null
                ? `${calledOf(thing)} on ${machine} is not the account it is on the other machines.`
                : `${calledOf(thing)} on ${machine} is not the account it is on ${as}.`}{" "}
              <span className="text-muted">
                {command === null
                  ? `Sign out of it on ${machine}, and it is in this list again.`
                  : `Run this on ${machine} to sign out of it there. Then it is in this list again.`}
              </span>
            </span>
          </p>
          {command === null ? null : (
            <Command
              label={`Copy the command for ${calledOf(thing)}`}
              text={command}
            />
          )}
        </li>
      ))}
    </ul>
  );

const useWalk = (
  setup: Setup,
  machines: readonly Machine[],
  first: string | null
) => {
  const signingIns = useSigningIns();
  const [seen, setSeen] = useState(NOBODY);

  useSettledSignIns(machines);

  const walked = useMemo(
    () =>
      walkOf(setup, machines, {
        first,
        seen,
        isSeen: (machine, account) => isDoneHere(signingIns, machine, account),
      }),
    [first, machines, seen, setup, signingIns]
  );

  if (walked.stops.some(({ key }) => !seen.has(key))) {
    setSeen(new Set([...seen, ...walked.stops.map(({ key }) => key)]));
  }

  return { ...walked, signingIns };
};

const openIn = (stops: readonly WalkStop[], signingIns: SigningIns) =>
  stops.find(
    ({ account, machine }) =>
      turnOf(signingIns, machine.name, account.id) !== null
  ) ?? null;

const placeOf = (stops: readonly WalkStop[], stop: WalkStop) => {
  const same = stops.filter(({ thing }) => thing.id === stop.thing.id);

  return same.length < 2
    ? null
    : `${same.findIndex(({ key }) => key === stop.key) + 1} of ${same.length} machines`;
};

interface SetupWalkProps {
  /** The machine whose accounts come first, or null. */
  first: string | null;
  machines: readonly Machine[];
  setup: Setup;
}

const useSteps = ({ first, machines, setup }: SetupWalkProps) => {
  const walk = useWalk(setup, machines, first);
  const { signingIns, stops } = walk;
  const [at, setAt] = useState<string | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(NOBODY);
  const isBegun = useRef(false);
  const open = openIn(stops, signingIns);
  const chosen = stops.find(({ isDone, key }) => key === at && !isDone);
  const current = open ?? chosen ?? nextStop(stops, at, skipped);
  const next = nextStop(stops, current?.key ?? null, skipped);
  const openKey = open?.key ?? null;
  const wasOpen = useRef(openKey);

  useEffect(() => {
    const before = wasOpen.current;

    wasOpen.current = openKey;

    if (before === null || openKey !== null) {
      return;
    }

    if (stops.some(({ isDone, key }) => key === before && isDone)) {
      const after = nextStop(stops, before, skipped);

      setLast(before);

      if (after !== null) {
        setAt(after.key);
        startAt(after);
      }
    }
  }, [openKey, skipped, stops]);

  const begin = (stop: WalkStop) => {
    isBegun.current = true;
    setAt(stop.key);
    startAt(stop);
  };

  const goTo = (stop: WalkStop) => {
    if (isBegun.current || open !== null) {
      begin(stop);
    } else {
      setAt(stop.key);
    }
  };

  return {
    begin,
    current,
    goTo,
    skipped,
    walk,
    before: stops.find(({ key }) => key === last) ?? null,
    other: next?.key === current?.key ? null : next,
    skip: (stop: WalkStop, to: WalkStop) => {
      setSkipped(new Set([...skipped, stop.key]));
      goTo(to);
    },
  };
};

interface HeadProps {
  isOver: boolean;
  setup: Setup;
  walk: ReturnType<typeof useWalk>;
}

const Head = ({ isOver, setup: { id, name }, walk }: HeadProps) => (
  <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
    <div className="min-w-0 flex-[1_1_16rem]">
      <h1 className="font-heading text-lg">
        {isOver && walk.mistaken.length + walk.away.length === 0
          ? "All signed in"
          : "Sign in"}
      </h1>
      <output className="text-muted block text-sm wrap-anywhere tabular-nums">
        {leftWords(walk)}
      </output>
    </div>
    <PageLink
      className={`${isOver ? PRIMARY : ACTION} max-w-[min(100%,20rem)]`}
      href={hrefOf({ id, kind: "setup" })}
    >
      {isOver ? <Clipped>{`Back to ${name}`}</Clipped> : "Go on later"}
    </PageLink>
  </header>
);

/** Every sign-in that a setup waits for, one after the other. */
export const SetupWalk = (props: SetupWalkProps) => {
  const may = useMay()("sign-in");
  const steps = useSteps(props);
  const { before, begin, current, goTo, other, skip, skipped, walk } = steps;
  const { mistaken, signingIns, stops } = walk;
  const shown = may ? current : null;

  useEffect(followFocus, []);

  return (
    <>
      <Head isOver={current === null} setup={props.setup} walk={walk} />
      {may ? null : (
        <RoleNote ask="sign-in" what="Signing in to accounts">
          You see here which ones wait.
        </RoleNote>
      )}
      {stops.length === 0 ? null : (
        <progress
          aria-label="Signed in"
          className="bg-fg/8 [&::-moz-progress-bar]:bg-fg [&::-webkit-progress-value]:bg-fg block h-1 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:transition-[inline-size] [&::-webkit-progress-value]:duration-(--speed-enter) motion-reduce:[&::-webkit-progress-value]:transition-none"
          max={stops.length}
          value={stops.filter(({ isDone }) => isDone).length}
        />
      )}
      <OtherAccounts rows={mistaken} />
      {stops.length === 0 ? null : (
        <div className={SETUP_GRID}>
          {shown === null ? null : (
            <div className={SETUP_MAIN}>
              <Card
                before={before}
                hasNext={other !== null}
                key={shown.key}
                onBegin={() => {
                  begin(shown);
                }}
                onSkip={() => {
                  if (other !== null) {
                    skip(shown, other);
                  }
                }}
                place={placeOf(stops, shown)}
                signingIns={signingIns}
                stop={shown}
              />
            </div>
          )}
          <div className={shown === null ? SETUP_MAIN : SETUP_SIDE}>
            <Accounts
              current={current}
              isHeld={!may || isChecking(signingIns)}
              onGo={goTo}
              skipped={skipped}
              stops={stops}
            />
          </div>
        </div>
      )}
    </>
  );
};
