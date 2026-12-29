"use client";

import { useState } from "react";
import type { RefObject } from "react";

import { Command } from "@/components/command";
import { PANEL, Section, UNDERLINED_LINK } from "@/components/frame";
import { TickMark } from "@/components/icons";
import { Logo } from "@/components/logo";
import { Clipped } from "@/components/popover";
import { appOf } from "@/lib/agents";
import { signInCommand } from "@/lib/copy-ask";
import type { Account, Machine } from "@/lib/machines";
import { waitingSignIns } from "@/lib/sign-ins";

const NOBODY: ReadonlySet<string> = new Set();

/**
 * The accounts of `machine` that waited for a sign-in at any time since the page opened, in the
 * machine's own order. One that is signed in meanwhile keeps its place, so nothing moves under a
 * person who works down the list.
 */
export const useSignIns = (machine: Machine | null) => {
  const name = machine?.name ?? null;
  const [seen, setSeen] = useState({ ids: NOBODY, name });
  const before = seen.name === name ? seen.ids : NOBODY;
  const waiting = machine === null ? [] : waitingSignIns(machine);
  const isNew = waiting.some(({ id }) => !before.has(id));

  if (isNew || seen.name !== name) {
    setSeen({
      ids: new Set([...before, ...waiting.map(({ id }) => id)]),
      name,
    });
  }

  return {
    listed: (machine?.accounts ?? []).filter(({ id }) => before.has(id)),
    waiting,
  };
};

interface SignInProps {
  account: Account;
  isDone: boolean;
}

const SignIn = ({ account, isDone }: SignInProps) => {
  const command = signInCommand(account);

  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm">
      <span className="flex min-w-0 items-center gap-2">
        <Logo id={appOf(account.driver)} name={account.driver} size={16} slot />
        <Clipped>{account.name}</Clipped>
        <span
          className={`ml-auto flex shrink-0 items-center gap-2 pl-2 text-xs ${isDone ? "" : "text-muted"}`}
        >
          {isDone ? <TickMark className="size-3 shrink-0" /> : null}
          {isDone ? "Signed in" : "Not signed in"}
        </span>
      </span>
      {command === null ? (
        <span className="text-muted">Sign in to it in T3 Code.</span>
      ) : (
        <Command
          label={`Copy the command for ${account.name}`}
          text={command}
        />
      )}
    </li>
  );
};

interface SignInsProps extends ReturnType<typeof useSignIns> {
  /** Goes to the title, for whoever is sent here from elsewhere on the page. */
  headRef: RefObject<HTMLDivElement | null>;
  machine: Machine;
}

/** What is left for a person once a machine has its accounts: to sign in to each one, there. */
export const SignIns = ({
  headRef,
  listed,
  machine: { name, t3 },
  waiting,
}: SignInsProps) => {
  const left = new Set(waiting.map(({ id }) => id));
  const done = listed.length - left.size;
  const url = t3?.url ?? null;
  const hasCommand = listed.some((account) => signInCommand(account) !== null);

  return (
    <div className="scroll-mt-16 outline-none" ref={headRef} tabIndex={-1}>
      <Section
        action={
          <output className="text-muted text-sm tabular-nums">
            {`${done} of ${listed.length} signed in`}
          </output>
        }
        title="Left for you"
      >
        <div className="flex flex-col gap-3">
          <p className="text-muted text-sm leading-normal">
            {`Sign in to each account on ${name}. In `}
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
            {hasCommand
              ? ` Or run the account’s command in a terminal on ${name}.`
              : ""}
          </p>
          <ul className={`${PANEL} divide-line divide-y`}>
            {listed.map((account) => (
              <SignIn
                account={account}
                isDone={!left.has(account.id)}
                key={account.id}
              />
            ))}
          </ul>
        </div>
      </Section>
    </div>
  );
};
