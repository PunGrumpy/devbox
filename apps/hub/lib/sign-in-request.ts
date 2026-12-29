import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import type { AccountDriver } from "@/lib/copy-ask";
import {
  isDeviceCode,
  isSignInLink,
  SIGN_IN_FAILURES,
  SIGN_IN_SECONDS,
} from "@/lib/sign-in-ask";
import { garbled, late, noAnswer, unreadable, WAIT_MS } from "@/lib/wait";

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

const secondsLeft = z.number().int().min(0).max(SIGN_IN_SECONDS);

const linkOf = (driver: AccountDriver) =>
  z.string().refine((link) => isSignInLink(driver, link));

const stateSchema = z.union([
  z.object({ at: z.enum(["asking", "checking"]) }),
  z.object({
    at: z.literal("waiting"),
    driver: z.literal("claudeAgent"),
    link: linkOf("claudeAgent"),
    secondsLeft,
  }),
  z.object({
    at: z.literal("waiting"),
    code: z.string().refine(isDeviceCode),
    driver: z.literal("codex"),
    link: linkOf("codex"),
    secondsLeft,
  }),
  z.object({ at: z.literal("signed-in"), same: z.string().optional() }),
  z.object({ at: z.literal("failed"), why: z.enum(SIGN_IN_FAILURES) }),
]);

/** How a machine says that the sign-in of one account goes. */
export type SignInState = z.infer<typeof stateSchema>;

const waitingSchema = z.object({ at: z.literal("waiting") });

const errorSchema = z.object({ error: z.string().min(1) });

/** What an owner asks a machine about the sign-in of the account with the id `account`. */
export type SignInAsk =
  | { readonly account: string; readonly act: "look" | "start" | "stop" }
  | { readonly account: string; readonly act: "code"; readonly code: string };

/**
 * What came of asking. `gone` is a sign-in that the machine knows nothing of any more. `elsewhere` is
 * one whose link or code is not of the shape its agent gives, which nothing here shows. `unsure` is
 * no answer from the machine or the hub, or one that says no, with why in `message`.
 */
export type SignInAnswer =
  | { readonly kind: "elsewhere" }
  | { readonly kind: "gone"; readonly message: string }
  | { readonly kind: "signed-out" }
  | { readonly kind: "state"; readonly state: SignInState }
  | { readonly kind: "unsure"; readonly message: string };

const answerOf = async (response: Response) => {
  if (response.status === HTTP_UNAUTHORIZED) {
    return { kind: "signed-out" } satisfies SignInAnswer;
  }

  const body: unknown = await response.json().catch(unreadable);
  const state = stateSchema.safeParse(body);

  if (state.success) {
    return { kind: "state", state: state.data } satisfies SignInAnswer;
  }

  if (waitingSchema.safeParse(body).success) {
    return { kind: "elsewhere" } satisfies SignInAnswer;
  }

  return {
    kind: response.status === HTTP_NOT_FOUND ? "gone" : "unsure",
    message: errorSchema.safeParse(body).data?.error ?? garbled(),
  } satisfies SignInAnswer;
};

// WARNING: `ask` may hold the code a person pasted, so nothing here says it, logs it or puts it in an address.
/** Asks the hub to have `machine` start a sign-in, take its code, say how it goes, or end it. */
export const requestSignIn = async (
  machine: string,
  ask: SignInAsk,
  request: FetchLike = askOnce
) => {
  try {
    const response = await request(
      `/api/machines/${encodeURIComponent(machine)}/sign-in`,
      {
        body: JSON.stringify(ask),
        cache: "no-store",
        headers: { "content-type": "application/json" },
        method: "POST",
        signal: AbortSignal.timeout(WAIT_MS["account-sign-in"]),
      }
    );

    return await answerOf(response);
  } catch (error) {
    return {
      kind: "unsure",
      message: noAnswer(error, late()),
    } satisfies SignInAnswer;
  }
};
