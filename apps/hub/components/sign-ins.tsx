"use client";

import { useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import { RunOn } from "@/components/actions";
import { PANEL, Section, UNDERLINED_LINK } from "@/components/frame";
import { TickMark } from "@/components/icons";
import { Logo } from "@/components/logo";
import { Clipped } from "@/components/popover";
import {
  SignInActs,
  SignInBody,
  useNextSignIn,
  useSettledSignIns,
  useSignIn,
  useSigningIns,
} from "@/components/sign-in";
import { appOf } from "@/lib/agents";
import { signInCommand } from "@/lib/copy-ask";
import type { Account, Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { isTooOldToSignIn, signInDriver, waitingSignIns } from "@/lib/sign-ins";
import { isDoneHere } from "@/lib/signing-in";
import type { SigningIns } from "@/lib/signing-in";

const NOBODY: ReadonlySet<string> = new Set();

/**
 * The accounts of `machine` that waited for a sign-in at any time since the page opened, in the
 * machine's own order. One that is signed in meanwhile keeps its place, so nothing moves under a
 * person who works down the list. One that this page saw signed in waits no more, whatever the
 * machine's last report says.
 */
export const useSignIns = (machine: Machine) => {
  const { name } = machine;
  const signingIns = useSigningIns();
  const [seen, setSeen] = useState({ ids: NOBODY, name });
  const before = seen.name === name ? seen.ids : NOBODY;
  const reported = waitingSignIns(machine);
  const isNew = reported.some(({ id }) => !before.has(id));

  useSettledSignIns(useMemo(() => [machine], [machine]));

  if (isNew || seen.name !== name) {
    setSeen({
      name,
      ids: new Set([...before, ...reported.map(({ id }) => id)]),
    });
  }

  return {
    signingIns,
    listed: (machine.accounts ?? []).filter(({ id }) => before.has(id)),
    waiting: reported.filter(({ id }) => !isDoneHere(signingIns, name, id)),
  };
};

interface SignInRowProps {
  account: Account;
  isDone: boolean;
  machine: Machine;
  signingIns: SigningIns;
}

/** One account that waits, or waited, for a person to sign in to it. */
export const SignInRow = ({
  account,
  isDone,
  machine,
  signingIns,
}: SignInRowProps) => {
  const signIn = useSignIn(machine, account, signingIns);
  const isOver = isDone && signIn.turn === null;

  return (
    <li className="flex flex-col gap-4 px-4 py-3 text-sm">
      <span className="flex min-h-7 min-w-0 items-center gap-2">
        <Logo id={appOf(account.driver)} name={account.driver} size={16} slot />
        <span className="flex min-w-0 flex-1">
          <Clipped>{account.name}</Clipped>
        </span>
        <span
          className={`flex shrink-0 items-center gap-2 pl-2 text-xs ${isDone ? "" : "text-muted"} ${isDone || signIn.driver === null ? "" : "@max-md:sr-only"}`}
        >
          {isDone ? <TickMark className="size-3 shrink-0" /> : null}
          {isDone ? "Signed in" : "Not signed in"}
        </span>
        {isOver ? null : (
          <SignInActs account={account} machine={machine} signIn={signIn} />
        )}
      </span>
      {isOver ? null : (
        <SignInBody account={account} machine={machine} signIn={signIn} />
      )}
    </li>
  );
};

const Where = ({ url }: { url: string | null }) => (
  <>
    {url === null ? (
      "its T3 Code"
    ) : (
      <a
        className={UNDERLINED_LINK}
        href={url}
        rel="noreferrer"
        target="_blank"
      >
        its T3 Code
      </a>
    )}
    , open Settings, then Providers.
  </>
);

interface SignInsProps extends ReturnType<typeof useSignIns> {
  /** Goes to the title, for whoever is sent here from elsewhere on the page. */
  headRef: RefObject<HTMLDivElement | null>;
  machine: Machine;
}

/** What is left for a person once a machine has its accounts: to sign in to each one. */
export const SignIns = ({
  headRef,
  listed,
  machine,
  signingIns,
  waiting,
}: SignInsProps) => {
  const { name, t3 } = machine;
  const list = useRef<HTMLUListElement>(null);
  const may = useMay()("sign-in");

  const left = new Set(waiting.map(({ id }) => id));

  const isHere =
    may && listed.some((account) => signInDriver(machine, account) !== null);

  const hasCommand = listed.some((account) => signInCommand(account) !== null);

  useNextSignIn(
    list,
    signingIns,
    listed.map(({ id }) => `${name}/${id}`),
    headRef
  );

  return (
    <div className="scroll-mt-16 outline-none" ref={headRef} tabIndex={-1}>
      <Section
        action={
          <output className="text-muted text-sm tabular-nums">
            {`${listed.length - left.size} of ${listed.length} signed in`}
          </output>
        }
        title="Left for you"
      >
        <div className="flex flex-col gap-3">
          <p className="text-muted text-sm leading-normal">
            {isHere
              ? `Sign in to each account from here, and the login stays on ${name}. To do it there instead, in `
              : `Sign in to each account on ${name}. In `}
            <Where url={t3?.url ?? null} />
            {!isHere && hasCommand
              ? ` Or run the account’s command in a terminal on ${name}.`
              : ""}
            {may && isTooOldToSignIn(machine) ? (
              <>
                {" "}
                <RunOn command="devbox update" name={name} />, and this page
                signs them in with a link.
              </>
            ) : null}
          </p>
          <ul className={`${PANEL} divide-line divide-y`} ref={list}>
            {listed.map((account) => (
              <SignInRow
                account={account}
                isDone={!left.has(account.id)}
                key={account.id}
                machine={machine}
                signingIns={signingIns}
              />
            ))}
          </ul>
        </div>
      </Section>
    </div>
  );
};
