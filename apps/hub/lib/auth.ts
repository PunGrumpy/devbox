import { z } from "zod";

const HTTP_SERVICE_UNAVAILABLE = 503;

export type FetchLike = (
  url: string,
  init?: RequestInit
) => Promise<Response> | Response;

const signInSchema = z.discriminatedUnion("signIn", [
  z.object({
    signIn: z.literal("ready"),
    user: z
      .object({
        id: z.string(),
        image: z.string().nullable(),
        login: z.string(),
        name: z.string(),
      })
      .nullable(),
  }),
  z.object({ signIn: z.literal("not-set-up") }),
]);

/**
 * How the page signs in: still asking the hub, ready to sign in with GitHub (and the GitHub user
 * it is signed in as, if any), or not set up, so nobody can sign in.
 */
export type SignInWay = z.infer<typeof signInSchema> | { signIn: "loading" };

const UNSAID = { signIn: "ready", user: null } as const satisfies SignInWay;

/**
 * How the hub signs the page in. A hub that does not say gets the GitHub button, since a press on
 * it says what goes wrong.
 */
export const requestSignInWay = async (get: FetchLike = fetch) => {
  try {
    const response = await get("/api/login", { cache: "no-store" });

    if (!response.ok) {
      return UNSAID;
    }

    const parsed = signInSchema.safeParse(await response.json());

    return parsed.success ? parsed.data : UNSAID;
  } catch {
    return UNSAID;
  }
};

const startedSchema = z.object({ url: z.url() });

const notStarted = (status: number) =>
  ({
    message:
      status === HTTP_SERVICE_UNAVAILABLE
        ? "GitHub sign-in is not set up on this hub, so nobody can sign in."
        : "The hub could not start a GitHub sign-in.",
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
    });

    const parsed = response.ok
      ? startedSchema.safeParse(await response.json())
      : null;

    return parsed?.success === true
      ? ({ ok: true, url: parsed.data.url } as const)
      : notStarted(response.status);
  } catch {
    return { message: "The hub is not answering.", ok: false } as const;
  }
};

/** What the page says when GitHub sent the browser back with `?error=`. */
export const describeGitHubError = (error: string | null) => {
  if (error === null) {
    return null;
  }

  return error === "not_allowed"
    ? "That GitHub account may not use this hub."
    : "GitHub did not sign you in. Try again.";
};

export const requestLogout = async (post: FetchLike = fetch) => {
  try {
    await post("/api/logout", {
      cache: "no-store",
      method: "POST",
    });

    return true;
  } catch {
    return false;
  }
};
