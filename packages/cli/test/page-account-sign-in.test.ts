import { describe, expect, test } from "bun:test";

import { ACCOUNT_DRIVERS } from "@devbox/machine/accounts.ts";
import {
  isPastedCode,
  isSignInLink,
  SIGN_IN_FAILURES,
  SIGN_IN_MS,
  SignInState,
} from "@devbox/machine/sign-in.ts";
import { Schema } from "effect";

import {
  isDeviceCode,
  isSignInLink as isPageLink,
  pastedCode,
  SIGN_IN_FAILURES as PAGE_FAILURES,
  SIGN_IN_SECONDS,
} from "../../../apps/hub/lib/sign-in-ask.ts";

const CLAUDE = "https://claude.ai/oauth/authorize?code=true&state=made-up";
const CODEX = "https://auth.openai.com/codex/device";

const LINKS = [
  CLAUDE,
  CODEX,
  `${CLAUDE}&scope=org%3Acreate+user~1.2`,
  `${CODEX}?next=made-up`,
  `${CODEX}/`,
  "https://claude.ai/oauth/authorize",
  "https://claude.ai/oauth/authorize?",
  "https://claude.ai/login?code=true",
  "https://claude.ai.example.com/oauth/authorize?code=true",
  "https://claude.ai@example.com/oauth/authorize?code=true",
  "https://example.com/?https://claude.ai/oauth/authorize?code=true",
  CLAUDE.replace("https:", "http:"),
  CLAUDE.toUpperCase(),
  `${CLAUDE}#here`,
  `${CLAUDE}"onclick`,
  `${CLAUDE}\n`,
  ` ${CLAUDE}`,
  `${CLAUDE}${"a".repeat(2000)}`,
  "",
];

const CODES = [
  "made-up-code#made-up-state",
  "a#b",
  "a#",
  "#b",
  "a",
  "",
  "a#b#c",
  "a.~/+=%#b.~/+=%",
  "\u0000a#b",
  "a#b\u007F",
  "\u001B[Aa#b",
  "é#b",
  `${"a".repeat(512)}#${"b".repeat(512)}`,
  `${"a".repeat(513)}#b`,
];

const DEVICE_CODES = [
  "ABCD-12345",
  "ABCD-1234",
  "ABCDEFGH-12345678",
  "ABC-12345",
  "ABCDEFGHI-12345",
  "abcd-12345",
  "ABCD12345",
  "ABCD-12345\n",
  "",
];

const isState = Schema.is(SignInState);

describe("the hub page's sign-in", () => {
  test("shows a link at exactly the addresses a machine takes for one", () => {
    for (const driver of ACCOUNT_DRIVERS) {
      for (const link of LINKS) {
        expect({ driver, link, page: isPageLink(driver, link) }).toEqual({
          driver,
          link,
          page: isSignInLink(driver, link),
        });
      }
    }

    expect(LINKS.filter((link) => isPageLink("claudeAgent", link))).toEqual([
      CLAUDE,
      `${CLAUDE}&scope=org%3Acreate+user~1.2`,
    ]);
    expect(LINKS.filter((link) => isPageLink("codex", link))).toEqual([CODEX]);
  });

  test("sends exactly the codes a machine takes", () => {
    for (const code of CODES) {
      expect({ code, page: pastedCode(code) }).toEqual({
        code,
        page: isPastedCode(code) ? code : null,
      });
    }

    expect(CODES.filter(isPastedCode)).toHaveLength(4);
  });

  test("shows exactly the codes that a machine reads from Codex", () => {
    for (const code of DEVICE_CODES) {
      expect({ code, page: isDeviceCode(code) }).toEqual({
        code,
        page: isState({
          at: "waiting",
          driver: "codex",
          link: CODEX,
          secondsLeft: 1,
          code,
        }),
      });
    }

    expect(DEVICE_CODES.filter(isDeviceCode)).toHaveLength(3);
  });

  test("knows every way a sign-in ends with nobody signed in, and how long one waits", () => {
    expect(PAGE_FAILURES).toEqual(SIGN_IN_FAILURES);
    expect(SIGN_IN_SECONDS * 1000).toBe(SIGN_IN_MS);
  });
});
