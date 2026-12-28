import { useId, useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { PANEL, SMALL_ACTION, Unknown } from "@/components/frame";
import { Logo } from "@/components/logo";
import { Clipped } from "@/components/popover";
import type { FleetAccount, LimitNow } from "@/lib/accounts";
import { appOf } from "@/lib/agents";

/** How many accounts show before `Show all`. */
export const FIRST_ACCOUNTS = 6;

/** The cards of the accounts, three to a row where they fit. */
export const ACCOUNT_CARDS = "grid gap-3 @2xl:grid-cols-2 @3xl:grid-cols-3";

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
  <li className="grid grid-cols-[3.25rem_minmax(0,1fr)_4ch_5rem] items-center gap-2 text-xs">
    <Clipped className="text-muted">{label}</Clipped>
    <span
      aria-hidden="true"
      className="bg-line h-1 overflow-hidden rounded-full"
    >
      <span
        className={`block h-full rounded-full ${isNearlyUsed ? "bg-destructive" : "bg-fg/70"}`}
        style={{ width: `${Math.min(percent ?? 0, 100)}%` }}
      />
    </span>
    <span className="text-right tabular-nums">
      {percent === null ? <Unknown /> : `${percent}%`}
    </span>
    <span className="text-muted text-right whitespace-nowrap tabular-nums">
      {resets}
    </span>
  </li>
);

const Body = ({
  account: { limits, machine, readAgo, standing },
}: {
  account: FleetAccount;
}) => {
  if (standing === "signed-out") {
    return (
      <p className="text-muted text-xs">
        <span className="text-fg">{`Signed out on ${machine}.`}</span>
        {" Sign in under Providers in T3 Code’s settings."}
      </p>
    );
  }

  return (
    <>
      {limits.length === 0 ? (
        <p className="text-muted text-xs">T3 Code reports no limit for it.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {limits.map((limit) => (
            <Limit key={limit.label} limit={limit} />
          ))}
        </ul>
      )}
      {readAgo === null ? null : (
        <p className="text-muted text-xs">{`Read ${readAgo}`}</p>
      )}
    </>
  );
};

const Card = ({ each, isNamed }: { each: FleetAccount; isNamed: boolean }) => {
  const { account, machine } = each;

  const about = [
    account.plan,
    isNamed && each.standing !== "signed-out" ? `on ${machine}` : null,
  ].filter((words) => words !== null);

  return (
    <li className={ACCOUNT_CARD}>
      <div className="flex items-center gap-2">
        <Logo fit id={appOf(account.driver)} name={account.name} size={16} />
        <h3 className="font-heading max-w-3/5 shrink-0 text-sm">
          <Clipped>{account.name}</Clipped>
        </h3>
        <Clipped className="text-muted ml-auto text-xs">
          {about.join(" ")}
        </Clipped>
      </div>
      <Body account={each} />
    </li>
  );
};

/**
 * The accounts the agents run on, a card each with its limits, those that ask for a person first. The
 * first few show, and `Show all` has the rest. A card says its machine when more than one has accounts.
 */
export const Accounts = ({
  accounts,
}: {
  accounts: readonly FleetAccount[];
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const cards = useId();
  const isNamed = new Set(accounts.map(({ machine }) => machine)).size > 1;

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
            type="button"
          >
            {isOpen ? "Show fewer" : `Show all ${accounts.length}`}
          </button>
        ) : null
      }
    >
      <ul className={ACCOUNT_CARDS} id={cards}>
        {(isOpen ? accounts : accounts.slice(0, FIRST_ACCOUNTS)).map((each) => (
          <Card each={each} isNamed={isNamed} key={each.key} />
        ))}
      </ul>
    </AccountsBox>
  );
};
