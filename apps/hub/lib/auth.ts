import { z } from "zod";

import { ROLES } from "@/lib/roles";
import { noAnswer, WAIT_MS } from "@/lib/wait";

const HTTP_SERVICE_UNAVAILABLE = 503;
const LOGOUT_MS = 10_000;

export type FetchLike = (
  url: string,
  init?: RequestInit
) => Promise<Response> | Response;

const accountSchema = z.object({
  id: z.string(),
  image: z.string().nullable(),
  login: z.string(),
  name: z.string(),
});

const REQUESTS = ["closed", "open", "refused", "sent"] as const;

const signInSchema = z.discriminatedUnion("signIn", [
  z.object({
    signIn: z.literal("ready"),
    guest: accountSchema
      .extend({ request: z.enum(REQUESTS).catch("closed") })
      .nullable()
      .optional(),
    user: accountSchema
      .extend({ role: z.enum(ROLES).optional().catch(undefined) })
      .nullable(),
  }),
  z.object({ signIn: z.literal("not-set-up") }),
]);

/**
 * How the page signs in: still asking the hub, ready to sign in with GitHub (and the GitHub user
 * it is signed in as, if any), or not set up, so nobody can sign in. A `guest` is signed in to GitHub
 * and may only take an invite, or ask to join: `request` says whether they may, or how it stands.
 */
export type SignInWay = z.infer<typeof signInSchema> | { signIn: "loading" };

/** The GitHub user the page is signed in as. */
export type SignedIn = NonNullable<
  Extract<SignInWay, { signIn: "ready" }>["user"]
>;

const UNSAID = {
  guest: null,
  signIn: "ready",
  user: null,
} as const satisfies SignInWay;

/** Somebody signed in to GitHub who has no role on the hub. */
export type Guest = NonNullable<
  Extract<SignInWay, { signIn: "ready" }>["guest"]
>;

/** How the hub signs the page in, or null when it does not say. */
export const readSignInWay = async (get: FetchLike = fetch) => {
  try {
    const response = await get("/api/login", {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS["sign-in"]),
    });

    if (!response.ok) {
      return null;
    }

    const parsed = signInSchema.safeParse(await response.json());

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

/**
 * How the hub signs the page in. A hub that does not say gets the GitHub button, since a press on
 * it says what goes wrong.
 */
export const requestSignInWay = async (get: FetchLike = fetch) =>
  (await readSignInWay(get)) ?? UNSAID;

const startedSchema = z.object({ url: z.url() });

const notStarted = (status: number) =>
  ({
    message:
      status === HTTP_SERVICE_UNAVAILABLE
        ? "GitHub sign-in is not set up on this hub, so nobody can sign in."
        : "The hub could not start a GitHub sign-in. Try again. If it stays, look at the hub's log.",
    ok: false,
  }) as const;

/** The GitHub address that signs the page in, or why the hub would not give one. */
export const requestGitHubSignIn = async (post: FetchLike = fetch) => {
  try {
    const response = await post("/api/auth/sign-in/social", {
      body: JSON.stringify({ callbackURL: "/", provider: "github" }),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS["sign-in"]),
    });

    const parsed = response.ok
      ? startedSchema.safeParse(await response.json())
      : null;

    return parsed?.success === true
      ? ({ ok: true, url: parsed.data.url } as const)
      : notStarted(response.status);
  } catch (error) {
    return { message: noAnswer(error), ok: false } as const;
  }
};

const NOT_ALLOWED = "not_allowed";

/** Whether GitHub sent back an account the hub does not let in, so another one has to be picked. */
export const isNotAllowed = (error: string | null) => error === NOT_ALLOWED;

/** Why GitHub sent the browser back, if it did, taken off the page's address. */
export const takeGitHubError = () => {
  const url = new URL(window.location.href);
  const error = url.searchParams.get("error");

  if (error !== null) {
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    window.history.replaceState(window.history.state, "", url);
  }

  return error;
};

/** What the page says when GitHub sent the browser back with `?error=`. */
export const describeGitHubError = (error: string | null) => {
  if (error === null) {
    return null;
  }

  return isNotAllowed(error)
    ? "That GitHub account may not use this hub."
    : "GitHub did not sign you in. Try again.";
};

/** Whether the hub took the sign-out. */
export const requestLogout = async (post: FetchLike = fetch) => {
  try {
    const { ok } = await post("/api/logout", {
      cache: "no-store",
      method: "POST",
      signal: AbortSignal.timeout(LOGOUT_MS),
    });

    return ok;
  } catch {
    return false;
  }
};

/** The address a GitHub OAuth app sends the browser back to, for a hub opened at `origin`. */
export const githubCallbackUrl = (origin: string) =>
  `${origin}/api/auth/callback/github`;

/** The four settings that turn on GitHub sign-in, each with what it is and, for HUB_URL, its value. */
export const githubSettings = (origin: string) =>
  [
    {
      about: "The address you open the hub at, which is this page’s.",
      name: "HUB_URL",
      value: origin,
    },
    {
      about: "The Client ID on the OAuth app’s page.",
      name: "GITHUB_CLIENT_ID",
      value: "",
    },
    {
      about: "A client secret you generate on the OAuth app’s page.",
      name: "GITHUB_CLIENT_SECRET",
      value: "",
    },
    {
      about:
        "The numeric ids of the GitHub accounts that own the hub first, separated by commas.",
      name: "HUB_GITHUB_USERS",
      value: "",
    },
  ] as const;

/** The settings as lines to copy into the hub's env file. */
export const githubSettingsText = (origin: string) =>
  githubSettings(origin)
    .map(({ name, value }) => `${name}=${value}`)
    .join("\n");
