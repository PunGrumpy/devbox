import { useId, useRef, useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { PANEL, SMALL_ACTION, Unknown } from "@/components/frame";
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
import { machinesOf, placesText } from "@/lib/accounts";
import type { FleetAccount, LimitNow } from "@/lib/accounts";
import { appOf } from "@/lib/agents";
import type { Machine } from "@/lib/machines";
import { isDoneHere } from "@/lib/signing-in";
import type { SigningIns } from "@/lib/signing-in";

/** How many accounts show before `Show all`. */
export const FIRST_ACCOUNTS = 6;

/** The cards of the accounts, three to a row where they fit. One that is open leaves the others as they are. */
export const ACCOUNT_CARDS =
  "grid gap-3 has-data-open:items-start @2xl:grid-cols-2 @3xl:grid-cols-3";

/** One account's card. */
export const ACCOUNT_CARD = `${PANEL} flex min-h-27.5 flex-col gap-3 p-4`;

interface AccountsBoxProps extends PropsWithChildren {
  action?: ReactNode;
}

/** The accounts under their title, with what shows the rest of them at its right. */
export const AccountsBox = ({ action, children }: AccountsBoxProps) => {
  const heading = useId();

  return (
    <section aria-labelledby={heading} className="@container">
      <div className="mb-2 flex min-h-8 items-center justify-between gap-4">
        <h2 className="font-heading text-sm" id={heading}>
          Accounts
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
};

const Limit = ({
  limit: { isNearlyUsed, label, percent, resets },
}: {
  limit: LimitNow;
}) => (
  <li className="col-span-full grid grid-cols-subgrid items-center text-xs">
    <Clipped className="text-muted min-w-13">{label}</Clipped>
    <span
      aria-hidden="true"
      className="bg-line h-1 overflow-hidden rounded-full @max-[13rem]:hidden"
    >
      <span
        className={`block h-full rounded-full ${isNearlyUsed ? "bg-destructive" : "bg-fg/70"}`}
        style={{ width: `${Math.min(percent ?? 0, 100)}%` }}
      />
    </span>
    <span className="text-right tabular-nums">
      {percent === null ? <Unknown /> : `${percent}%`}
    </span>
    <span className="text-muted text-right whitespace-nowrap tabular-nums @max-[13rem]:col-span-full @max-[13rem]:text-left">
      {resets}
    </span>
  </li>
);

const Limits = ({ limits }: Pick<FleetAccount, "limits">) =>
  limits.length === 0 ? (
    <p className="text-muted text-xs">T3 Code reports no limit for it.</p>
  ) : (
    <ul className="grid grid-cols-[fit-content(45%)_minmax(0,1fr)_4ch_5rem] gap-x-2 gap-y-3 @max-[13rem]:grid-cols-[minmax(0,1fr)_auto]">
      {limits.map((limit) => (
        <Limit key={limit.label} limit={limit} />
      ))}
    </ul>
  );

interface SignedOutProps {
  account: FleetAccount;
  machine: Machine;
  signingIns: SigningIns;
}

const SignedOut = ({
  account: { account },
  machine,
  signingIns,
}: SignedOutProps) => {
  const signIn = useSignIn(machine, account, signingIns);

  if (
    isDoneHere(signingIns, machine.name, account.id) &&
    signIn.turn === null
  ) {
    return (
      <p className="flex min-h-7 items-center gap-2 text-xs">
        <TickMark className="size-3 shrink-0" />
        Signed in
      </p>
    );
  }

  const isOpen = signIn.turn !== null || signIn.isCommandOpen;

  return (
    <>
      <div
        className="flex min-h-7 flex-wrap items-center justify-between gap-2"
        data-open={isOpen ? "" : undefined}
      >
        <p className="text-xs">Not signed in</p>
        <SignInActs account={account} machine={machine} signIn={signIn} />
      </div>
      <SignInBody account={account} machine={machine} signIn={signIn} />
    </>
  );
};

interface CardProps extends SignedOutProps {
  isElsewhere: boolean;
  isNamed: boolean;
}

const Card = ({
  account: each,
  isElsewhere,
  isNamed,
  machine,
  signingIns,
}: CardProps) => {
  const { account, limits, readAgo, standing } = each;
  const isOut = standing === "signed-out";

  return (
    <li className={ACCOUNT_CARD}>
      <div className="flex items-center gap-2">
        <Logo fit id={appOf(account.driver)} name={account.name} size={16} />
        <h3 className="font-heading max-w-3/5 shrink-0 text-sm">
          <Clipped>{account.name}</Clipped>
        </h3>
        <Clipped className="text-muted ml-auto text-xs">{account.plan}</Clipped>
      </div>
      {isOut && isElsewhere ? (
        <p className="flex min-h-7 items-center text-xs">Not signed in</p>
      ) : null}
      {isOut && !isElsewhere ? (
        <SignedOut account={each} machine={machine} signingIns={signingIns} />
      ) : null}
      {isOut ? null : <Limits limits={limits} />}
      {isNamed || readAgo !== null ? (
        <p className="text-muted mt-auto flex justify-between gap-4 text-xs">
          {isNamed ? <Clipped>{`On ${placesText(each)}`}</Clipped> : null}
          {readAgo === null ? null : (
            <span className="shrink-0">{`Read ${readAgo}`}</span>
          )}
        </p>
      ) : null}
    </li>
  );
};

const keysOf = (accounts: readonly FleetAccount[]) =>
  accounts.flatMap(({ key, standing }) =>
    standing === "signed-out" ? [key] : []
  );

const useStill = (accounts: readonly FleetAccount[]) => {
  const [waited, setWaited] = useState(() => keysOf(accounts));
  const before = new Set(waited);
  const more = keysOf(accounts).filter((key) => !before.has(key));

  if (more.length > 0) {
    setWaited([...waited, ...more]);
  }

  const byKey = new Map(accounts.map((each) => [each.key, each]));

  return [
    ...waited.flatMap((key) => byKey.get(key) ?? []),
    ...accounts.filter(({ key }) => !before.has(key)),
  ];
};

interface AccountsProps {
  accounts: readonly FleetAccount[];
  /** The key of the account another part of the page signs in to, so that this one does not offer it too. */
  elsewhere?: string | null;
  machines: readonly Machine[];
}

/**
 * The accounts the agents run on, a card each with its limits, those that ask for a person first. The
 * first few show, and `Show all` has the rest. A card says its machine when more than one has accounts.
 * One that waited for a sign-in keeps its place once it has it, so nothing moves under a person who
 * works through them.
 */
export const Accounts = ({
  accounts,
  elsewhere = null,
  machines,
}: AccountsProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const cards = useId();
  const list = useRef<HTMLUListElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const signingIns = useSigningIns();
  const still = useStill(accounts);
  const byName = new Map(machines.map((machine) => [machine.name, machine]));
  const isNamed = machinesOf(accounts).length > 1;

  const shown = isOpen ? still : still.slice(0, FIRST_ACCOUNTS);

  useSettledSignIns(machines);
  useNextSignIn(
    list,
    signingIns,
    shown.map(({ on: [{ id, machine }] }) => `${machine}/${id}`),
    more
  );

  return (
    <AccountsBox
      action={
        accounts.length > FIRST_ACCOUNTS ? (
          <button
            aria-controls={cards}
            aria-expanded={isOpen}
            className={SMALL_ACTION}
            onClick={() => {
              setIsOpen(!isOpen);
            }}
            ref={more}
            type="button"
          >
            {isOpen ? "Show fewer" : `Show all ${accounts.length}`}
          </button>
        ) : null
      }
    >
      <ul className={ACCOUNT_CARDS} id={cards} ref={list}>
        {shown.flatMap((each) => {
          const machine = each.on
            .flatMap(({ machine: name }) => byName.get(name) ?? [])
            .at(0);

          return machine === undefined
            ? []
            : [
                <Card
                  account={each}
                  isElsewhere={each.key === elsewhere}
                  isNamed={isNamed}
                  key={each.key}
                  machine={machine}
                  signingIns={signingIns}
                />,
              ];
        })}
      </ul>
    </AccountsBox>
  );
};
