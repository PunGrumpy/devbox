import { appOf } from "@/lib/agents";
import { accountDriverOf } from "@/lib/copy-ask";
import type { Account, Machine } from "@/lib/machines";

const isUnread = ({ checkedAt, driver, signedIn }: Account) =>
  signedIn === null && checkedAt === null && accountDriverOf(driver) !== null;

/**
 * The accounts of a machine that wait for a person to sign in there: those it says are not signed in,
 * and those its T3 Code has not looked at yet, once their agent is installed.
 */
export const waitingSignIns = ({ accounts = [], installed }: Machine) => {
  const has = new Set<string>(installed?.agents);

  return accounts.filter(
    (account) =>
      account.signedIn === false ||
      (isUnread(account) && has.has(appOf(account.driver)))
  );
};
