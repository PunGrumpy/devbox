import type { Spec } from "./recipe";

// WARNING: the CLI's tests import this file where only the CLI's packages are installed, as on a machine, so it imports no package.
/** The agents that keep a login of their own for each account, by the name T3 Code calls their driver. */
export const ACCOUNT_DRIVERS = ["claudeAgent", "codex"] as const;

export type AccountDriver = (typeof ACCOUNT_DRIVERS)[number];

/** An agent account as a copy asks a machine to add it. */
export interface AccountAsked {
  readonly color?: string;
  readonly driver: AccountDriver;
  readonly id: string;
  readonly name: string;
}

/** What one request asks a machine to add. */
export interface CopyAsk extends Spec {
  readonly accounts: readonly AccountAsked[];
  /** Whether a person agreed that T3 Code restarts there, which ends the agent sessions open in it. */
  readonly restart: boolean;
}

export const accountDriverOf = (driver: string) =>
  ACCOUNT_DRIVERS.find((known) => known === driver) ?? null;

// WARNING: these are the patterns of packages/machine/src/accounts.ts, and the CLI's test page-copy.test.ts keeps the two taking the same words.
const ID = /^(?![a-zA-Z]+$)[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u;
const COLOR = /^#[0-9a-fA-F]{6}$/u;
const NOT_IN_A_NAME = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/gu;
const NAME_CHARS = 64;

export const isAccountId = (id: string) => ID.test(id);

/** Whether T3 Code makes the account itself, one for each agent and named after it. */
export const isBuiltIn = (id: string) => /^[a-zA-Z]+$/u.test(id);

const REDACTED = "[redacted]";

const firstOf = (name: string) => {
  let kept = "";
  let left = NAME_CHARS;

  for (const char of name) {
    if (left === 0) {
      break;
    }

    kept += char;
    left -= 1;
  }

  return kept;
};

/**
 * The account as a machine takes it. A name the hub has no whole of, since what looked like a secret
 * was taken out of it, gives way to the account's id.
 */
export const accountToAsk = (
  { color, id, name }: { color?: string; id: string; name: string },
  driver: AccountDriver
) => {
  const plain = firstOf(name.replaceAll(NOT_IN_A_NAME, "").trim()).trim();

  const asked: AccountAsked = {
    driver,
    id,
    name: plain === "" || plain.includes(REDACTED) ? id : plain,
  };

  return color !== undefined && COLOR.test(color) ? { ...asked, color } : asked;
};

// WARNING: this is `accountHome` in packages/machine/src/accounts.ts, and page-copy.test.ts holds the two together.
const homeOf = (id: string) => `~/.agent-accounts/${id}`;

const SIGN_IN = {
  claudeAgent: { command: "claude auth login", home: "CLAUDE_CONFIG_DIR" },
  codex: { command: "codex login --device-auth", home: "CODEX_HOME" },
} satisfies Record<AccountDriver, { command: string; home: string }>;

/**
 * The command that signs an account in on its own machine, or null for one whose home devbox did not
 * make and the page does not know. An id a shell could read as more than a word gets none.
 */
export const signInCommand = ({
  driver,
  home,
  id,
}: {
  driver: string;
  home?: "account" | "default";
  id: string;
}) => {
  const known = accountDriverOf(driver);

  if (known === null || home === undefined) {
    return null;
  }

  const { command, home: variable } = SIGN_IN[known];

  if (home === "default") {
    return command;
  }

  return isAccountId(id) ? `${variable}=${homeOf(id)} ${command}` : null;
};

const MOST_ACCOUNTS = 32;
const MOST_BODY_BYTES = 4096;
const MOST_FIELD_BYTES = 3840;
const MOST_SKILL_CHARS = 1760;

const bytesOf = (value: CopyAsk | ReturnType<typeof fieldsOf>) =>
  new TextEncoder().encode(JSON.stringify(value)).length;

const listed = (ids: readonly string[]) => ids.join(",") || "none";

const fieldsOf = (ask: CopyAsk) => ({
  accounts: JSON.stringify(ask.accounts),
  agents: listed(ask.agents),
  apps: listed(ask.apps),
  restart: ask.restart ? "yes" : "no",
  skills: listed(ask.skills),
  tools: listed(ask.tools),
});

const fits = (ask: CopyAsk) =>
  ask.accounts.length <= MOST_ACCOUNTS &&
  listed(ask.skills).length <= MOST_SKILL_CHARS &&
  bytesOf(ask) <= MOST_BODY_BYTES &&
  bytesOf(fieldsOf(ask)) <= MOST_FIELD_BYTES;

const isEmpty = ({ accounts, agents, apps, skills, tools }: CopyAsk) =>
  [accounts, agents, apps, skills, tools].every((list) => list.length === 0);

/**
 * `whole` as the requests that carry it, one after the other, since a machine reads only so much at
 * once. The agents, apps and tools go first: an account needs T3 Code there.
 */
export const copyAsks = (whole: CopyAsk) => {
  const asks: CopyAsk[] = [];
  let ask: CopyAsk = { ...whole, accounts: [], skills: [] };

  const add = (next: CopyAsk, alone: CopyAsk) => {
    if (fits(next)) {
      ask = next;
    } else {
      asks.push(ask);
      ask = alone;
    }
  };

  const none: CopyAsk = {
    accounts: [],
    agents: [],
    apps: [],
    restart: whole.restart,
    skills: [],
    tools: [],
  };

  for (const skill of whole.skills) {
    add(
      { ...ask, skills: [...ask.skills, skill] },
      { ...none, skills: [skill] }
    );
  }

  for (const account of whole.accounts) {
    add(
      { ...ask, accounts: [...ask.accounts, account] },
      { ...none, accounts: [account] }
    );
  }

  return [...asks, ask].filter((each) => !isEmpty(each));
};

// WARNING: these are the words of packages/cli/src/machine/agree.ts, and the CLI's test page-copy.test.ts holds the two together.
const T3_RUNS_ON = "so T3 Code runs on as it was";

/** Whether a copy stopped because T3 Code has to restart there, with agent sessions open in it. */
export const waitsForRestart = (lines: readonly string[]) =>
  lines.some((line) => line.includes(T3_RUNS_ON));

// WARNING: `exitCodeOf` in packages/machine/src/output.ts writes an error and its hint like this, and page-copy.test.ts holds the two together.
const ERROR = "Error: ";
const HINT = "> ";

const sentence = (text: string) => {
  const said = `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

  return /[.!?]$/u.test(said) ? said : `${said}.`;
};

/**
 * Why a run stopped and what to do next, from the lines it printed, or null when it said nothing. The
 * first error is the reason: a run within a run ends with an error of its own that only says so.
 */
export const whyStopped = (lines: readonly string[]) => {
  const at = lines.findIndex((line) => line.startsWith(ERROR));
  const last = lines.findLast((line) => line.trim() !== "");
  const error = lines[at];

  if (error === undefined) {
    return last === undefined ? null : sentence(last);
  }

  const next = lines[at + 1] ?? "";

  return [
    sentence(error.slice(ERROR.length)),
    ...(next.startsWith(HINT) ? [sentence(next.slice(HINT.length))] : []),
  ].join(" ");
};
