import { Result, Schema } from "effect";

/** The agents that keep a login of their own for each account, by the name T3 Code calls their driver. */
export const ACCOUNT_DRIVERS = ["claudeAgent", "codex"] as const;

export type AccountDriver = (typeof ACCOUNT_DRIVERS)[number];

export const isAccountDriver = (driver: string): driver is AccountDriver =>
  ACCOUNT_DRIVERS.some((known) => known === driver);

/** What tells each agent which home, so which login, it uses. */
export const HOME_VARIABLES = {
  claudeAgent: "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
} as const satisfies Record<AccountDriver, string>;

/** The most accounts one request adds, and the most a report lists. */
export const MOST_ACCOUNTS = 32;

const NAME =
  /^(?!\s)[^\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]{1,64}(?<!\s)$/u;

export const AccountColor = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u))
);

/**
 * An agent account a hub asks a machine to set up in T3 Code. It holds no path, command or setting:
 * the machine makes the account's home from its id, by `accountHome`.
 */
export const AccountToAdd = Schema.Struct({
  /**
   * As T3 Code takes one, so it is a safe folder name too, and never letters alone: those are the
   * accounts T3 Code makes itself, one for each agent and named after it.
   */
  id: Schema.String.pipe(
    Schema.check(
      Schema.isPattern(/^(?![a-zA-Z]+$)[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u)
    )
  ),
  driver: Schema.Literals(ACCOUNT_DRIVERS),
  name: Schema.String.pipe(Schema.check(Schema.isPattern(NAME))),
  color: Schema.optionalKey(AccountColor),
});

export type AccountToAdd = typeof AccountToAdd.Type;

const AccountsToAdd = Schema.fromJsonString(Schema.Array(AccountToAdd));

/** What a machine answers, with 400, to a request that names an account it does not take. */
export const ACCOUNTS_REFUSED = `the hub names accounts this machine does not take: each needs an id, a name and one of ${ACCOUNT_DRIVERS.join(", ")}, and no two may share an id`;

/** The accounts a request names, or why this machine takes none of them. */
export const parseAccounts = (text: string) =>
  Result.mapError(
    Result.filterOrFail(
      Schema.decodeUnknownResult(AccountsToAdd)(text),
      (accounts) =>
        accounts.length <= MOST_ACCOUNTS &&
        new Set(accounts.map(({ id }) => id.toLowerCase())).size ===
          accounts.length,
      () => ACCOUNTS_REFUSED
    ),
    () => ACCOUNTS_REFUSED
  );

/**
 * The folder of a home that holds the homes of the accounts devbox set up. Nothing else keeps
 * anything there, so no id a hub sends can name a folder that means something to another program.
 */
export const ACCOUNTS_DIR = ".agent-accounts";

/** The home of the account `id`, as T3 Code's settings and a command line both take it. */
export const accountHome = (id: string) => `~/${ACCOUNTS_DIR}/${id}`;
