import { appOf } from "@/lib/agents";
import { accountDriverOf } from "@/lib/copy-ask";
import type { Account, Machine } from "@/lib/machines";
import type { SignInFailure } from "@/lib/sign-in-ask";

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

const isReached = ({ spoke, state }: Machine) =>
  spoke === "trusted" && state !== "offline";

/** Whether `machine` has a devbox from before a hub could sign an account in there. */
export const isTooOldToSignIn = (machine: Machine) =>
  isReached(machine) && machine.copying?.signsIn !== true;

/** The agent that signs the account in from here, or null where only its own machine can do it. */
export const signInDriver = (
  machine: Machine,
  { driver, home }: Pick<Account, "driver" | "home">
) =>
  isReached(machine) && machine.copying?.signsIn === true && home !== undefined
    ? accountDriverOf(driver)
    : null;

/** Whether the machine has another account of the same agent that somebody is signed in to. */
export const hasSignedInSibling = (
  { accounts = [] }: Machine,
  { driver, id }: Pick<Account, "driver" | "id">,
  isDone: (id: string) => boolean
) =>
  accounts.some(
    (other) =>
      other.driver === driver &&
      other.id !== id &&
      (other.signedIn === true || isDone(other.id))
  );

/** What a person calls the account `id` of `machine`, with its id where another one has that name. */
export const accountCalled = ({ accounts = [] }: Machine, id: string) => {
  const found = accounts.find((each) => each.id === id);

  if (found === undefined) {
    return id;
  }

  const isOnly =
    accounts.filter(
      ({ driver, name }) => driver === found.driver && name === found.name
    ).length === 1;

  return isOnly ? found.name : `${found.name} (${id})`;
};

type Why = SignInFailure | "gone";

/** What to call the agent, its page and the machine in {@link endedWords}. */
interface Names {
  readonly agent: string;
  readonly machine: string;
  readonly site: string;
}

const NEW_LINK = "Get a new link";
const TRY_AGAIN = "Try again";

/** What the button to go on says, or null where another try would end the same way. */
export const AGAIN = {
  ended: TRY_AGAIN,
  gone: NEW_LINK,
  late: NEW_LINK,
  "no-agent": TRY_AGAIN,
  "no-link": TRY_AGAIN,
  "old-agent": null,
  stopped: NEW_LINK,
  "wrong-code": NEW_LINK,
  "wrong-link": null,
} satisfies Record<Why, string | null>;

const COMMAND_HELPS: ReadonlySet<Why> = new Set([
  "ended",
  "no-link",
  "old-agent",
  "wrong-link",
]);

/** Whether the account's own command helps, or says more, where this page did not. */
export const isForCommand = (why: Why) => COMMAND_HELPS.has(why);

/** Why nobody was signed in, and what to do next. */
export const endedWords = (why: Why, { agent, machine, site }: Names) => {
  switch (why) {
    case "ended": {
      return `${agent} on ${machine} stopped before anybody was signed in. Try again, or run its command there to see what it says.`;
    }

    case "gone": {
      return `${machine} no longer waits for this sign-in. Its devbox may have started again.`;
    }

    case "late": {
      return "Nobody finished this sign-in in time, so its link is dead.";
    }

    case "no-agent": {
      return `${agent} is not installed on ${machine}. Install it there first.`;
    }

    case "no-link": {
      return `${agent} on ${machine} gave no link in time. Try again, or run its command there.`;
    }

    case "old-agent": {
      return `${agent} on ${machine} is too old for this page. Update it there, or run its command.`;
    }

    case "stopped": {
      return "This sign-in was taken back, or another one took its place.";
    }

    case "wrong-code": {
      return `${agent} did not take that code. A code works once, and only with the link it came from.`;
    }

    case "wrong-link": {
      return `${agent} on ${machine} gave a link that does not lead to ${site}, so this page does not show it. Run its command there and look at what it says.`;
    }

    default: {
      return why satisfies never;
    }
  }
};
