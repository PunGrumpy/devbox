import type { AccountDriver } from "./copy-ask";

// WARNING: the CLI's tests import this file where only the CLI's packages are installed, so it imports no package. page-account-sign-in.test.ts holds the patterns and the words for a failure to packages/machine/src/sign-in.ts.
const LINKS = {
  claudeAgent: /^https:\/\/claude\.ai\/oauth\/authorize\?[\w.~%&=+-]{1,2000}$/u,
  codex: /^https:\/\/auth\.openai\.com\/codex\/device$/u,
} satisfies Record<AccountDriver, RegExp>;

const DEVICE_CODE = /^[A-Z0-9]{4,8}-[A-Z0-9]{4,8}$/u;

const PASTED_CODE = /^[!-"$-~]{1,512}#[!-"$-~]{1,512}$/u;

/** Whether `link` is at the one address where the agent `driver` signs a person in. */
export const isSignInLink = (driver: AccountDriver, link: string) =>
  LINKS[driver].test(link);

/** Whether `code` is one that Codex gives a person to type at its address. */
export const isDeviceCode = (code: string) => DEVICE_CODE.test(code);

/** The code in what a person pasted, without the spaces and line ends a copy brings, or null. */
export const pastedCode = (text: string) => {
  const code = text.replaceAll(/\s+/gu, "");

  return PASTED_CODE.test(code) ? code : null;
};

/** Why a machine says that nobody was signed in. */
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

/** How long a machine keeps a sign-in open for its person. */
export const SIGN_IN_SECONDS = 15 * 60;
