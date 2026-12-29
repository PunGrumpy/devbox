import { Schema } from "effect";

import type { AccountDriver } from "./accounts.ts";

/** What a hub may ask about the sign-in of one agent account. */
export const SIGN_IN_ACTS = ["start", "code", "look", "stop"] as const;

export type SignInAct = (typeof SIGN_IN_ACTS)[number];

export const isSignInAct = (act: string | undefined): act is SignInAct =>
  SIGN_IN_ACTS.some((known) => known === act);

/** How long a sign-in waits for its person: as long as Codex keeps its code. */
export const SIGN_IN_MS = 15 * 60_000;

const LINKS = {
  claudeAgent: /^https:\/\/claude\.ai\/oauth\/authorize\?[\w.~%&=+-]{1,2000}$/u,
  codex: /^https:\/\/auth\.openai\.com\/codex\/device$/u,
} as const satisfies Record<AccountDriver, RegExp>;

/** Whether `link` is at the one address where the agent `driver` signs a person in. */
export const isSignInLink = (driver: AccountDriver, link: string) =>
  LINKS[driver].test(link);

/** An account's id, as devbox and T3 Code make them. */
export const AccountId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u))
);

const DEVICE_CODE = /^[A-Z0-9]{4,8}-[A-Z0-9]{4,8}$/u;

const PASTED_CODE = /^[!-"$-~]{1,512}#[!-"$-~]{1,512}$/u;

/** The code claude.ai gives a person to paste: two parts around a `#`. */
export const PastedCode = Schema.String.pipe(
  Schema.check(Schema.isPattern(PASTED_CODE))
);

export const isPastedCode = Schema.is(PastedCode);

const linkOf = (driver: AccountDriver) =>
  Schema.String.pipe(Schema.check(Schema.isPattern(LINKS[driver])));

const secondsLeft = Schema.Int.pipe(
  Schema.check(Schema.isBetween({ minimum: 0, maximum: SIGN_IN_MS / 1000 }))
);

/**
 * Why a sign-in ended with nobody signed in. `stopped` is one that somebody took back or that made
 * room for another. `old-agent` is an agent that did not say whether the account is signed in, or
 * knows no such command. `wrong-link` is one that gave a link to anywhere else, or two of them.
 */
export const SIGN_IN_FAILURES = [
  "wrong-code",
  "late",
  "stopped",
  "no-agent",
  "old-agent",
  "wrong-link",
  "no-link",
  "ended",
] as const;

export type SignInFailure = (typeof SIGN_IN_FAILURES)[number];

/**
 * How the sign-in of one account goes. It never holds the code a person pastes, or anything of who
 * they are: `same` is the id of another account of this machine.
 */
export const SignInState = Schema.Union([
  Schema.Struct({ at: Schema.Literal("asking") }),
  Schema.Struct({
    at: Schema.Literal("waiting"),
    driver: Schema.Literal("claudeAgent"),
    link: linkOf("claudeAgent"),
    secondsLeft,
  }),
  Schema.Struct({
    at: Schema.Literal("waiting"),
    driver: Schema.Literal("codex"),
    link: linkOf("codex"),
    code: Schema.String.pipe(Schema.check(Schema.isPattern(DEVICE_CODE))),
    secondsLeft,
  }),
  Schema.Struct({ at: Schema.Literal("checking") }),
  Schema.Struct({
    at: Schema.Literal("signed-in"),
    same: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    at: Schema.Literal("failed"),
    why: Schema.Literals(SIGN_IN_FAILURES),
  }),
]);

export type SignInState = typeof SignInState.Type;

/** What a machine answers, with 400, to a sign-in request it cannot read. */
export const SIGN_IN_REFUSED = `a sign-in names an account and one of ${SIGN_IN_ACTS.join(", ")}, and only code carries the code the agent's page gave`;

/** What a machine answers, with 404, to a sign-in for an account devbox cannot sign in. */
export const NO_ACCOUNT_TO_SIGN_IN =
  "T3 Code here has no such account that devbox can sign in";

/** What a machine answers, with 404, when nothing waits for what the hub sent. */
export const NO_SIGN_IN = "no sign-in of that account waits here";

const LINK = /https?:\/\/\S+/gu;

const DEVICE_CODES = /(?<![\w-])[A-Z0-9]{4,8}-[A-Z0-9]{4,8}(?![\w-])/gu;

/** What a person needs to go on, as the agent printed it. */
export type Offer =
  | { readonly driver: "claudeAgent"; readonly link: string }
  | { readonly driver: "codex"; readonly link: string; readonly code: string };

/**
 * What `said`, all the agent printed so far with no terminal codes in it, offers a person: none
 * while it may still print the rest, and `wrong-link` once it holds a link to anywhere but the one
 * address, or two. A link counts once something follows it, since the rest may yet come.
 */
export const offerIn = (driver: AccountDriver, said: string) => {
  const links = new Set(
    [...said.matchAll(LINK)].flatMap(({ 0: link, index }) =>
      index + link.length < said.length ? [link] : []
    )
  );

  const [link, ...more] = links;

  if (link === undefined) {
    return null;
  }

  if (more.length > 0 || !isSignInLink(driver, link)) {
    return "wrong-link" as const;
  }

  if (driver === "claudeAgent") {
    return { driver, link } satisfies Offer;
  }

  const after = said.slice(said.indexOf(link) + link.length);

  const codes = new Set(
    [...after.matchAll(DEVICE_CODES)].flatMap(({ 0: code, index }) =>
      index + code.length < after.length ? [code] : []
    )
  );

  const [code, ...others] = codes;

  if (code === undefined) {
    return null;
  }

  return others.length > 0
    ? ("wrong-link" as const)
    : ({ driver, link, code } satisfies Offer);
};
