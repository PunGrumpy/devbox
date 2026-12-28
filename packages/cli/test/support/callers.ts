import type { Caller, Standing } from "../../src/hub/login.ts";

/** A made-up allowlisted GitHub user, as the gate names a signed-in request. */
export const SIGNED_IN = {
  kind: "signed-in",
  role: "owner",
  user: {
    id: "4242",
    login: "user-4242",
    name: "Made Up",
    image: "https://example.com/avatar.png",
  },
} as const satisfies Caller;

export const SIGNED_OUT = { kind: "signed-out" } as const satisfies Caller;

/** A request to a hub with no valid GitHub sign-in settings. */
export const NOT_SET_UP = { kind: "not-set-up" } as const satisfies Caller;

/** Somebody signed in to GitHub whom the hub gives no role. */
export const guestOf = (
  user: {
    readonly id: string;
    readonly login: string;
  },
  request: Standing = "closed"
) =>
  ({
    request,
    kind: "guest",
    user: { ...user, name: "Made Up", image: null },
  }) satisfies Caller;
