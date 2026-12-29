import type { Account, Copying, ShortAccount } from "./vitals.ts";

/** An account as a page gets it. */
export type Shown<A extends ShortAccount> = Omit<A, "same"> & {
  /**
   * Accounts with one number are one account, and accounts with two are two, whatever their ids and
   * names say. The number means nothing outside the snapshot it came in. Absent where nobody can tell.
   */
  readonly sameAs?: number;
};

export type AccountShown = Shown<Account>;

/** `Copying` as a page gets it. */
export type CopyingShown = Omit<Copying, "rest" | "sameFor"> & {
  readonly rest?: readonly Shown<ShortAccount>[];
};

interface Told {
  readonly accounts?: readonly Account[] | undefined;
  readonly copying?: Copying | undefined;
}

const TAG = /^[\da-f]{8}$/u;

/**
 * Takes the tags out of what the machines of one snapshot say of their accounts, and gives which
 * accounts are the same in their place. Only a tag made for the hub key with the fingerprint `hubKey`
 * counts. Use one for the whole snapshot, since the numbers it gives come from what it saw before.
 */
export const withoutTags = (hubKey: string | undefined) => {
  const numbers = new Map<string, number>();

  const numberOf = (tag: string) => {
    const number = numbers.get(tag) ?? numbers.size + 1;
    numbers.set(tag, number);

    return number;
  };

  const shown = <A extends ShortAccount>(
    { same = "", ...account }: A,
    isOurs: boolean
  ) => {
    const told: Shown<A> =
      isOurs && TAG.test(same)
        ? { ...account, sameAs: numberOf(`${account.driver} ${same}`) }
        : account;

    return told;
  };

  return ({ accounts, copying }: Told) => {
    if (copying === undefined) {
      return {
        accounts: accounts?.map((account) => shown(account, false)),
        copying,
      };
    }

    const { rest, sameFor, ...known } = copying;
    const isOurs = hubKey !== undefined && sameFor === hubKey;
    const listed = accounts?.map((account) => shown(account, isOurs));
    const others = rest?.map((account) => shown(account, isOurs));

    const told: CopyingShown =
      others === undefined ? known : { ...known, rest: others };

    return { accounts: listed, copying: told };
  };
};
