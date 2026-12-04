import { z } from "zod";

const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_BAD_GATEWAY = 502;

export type FetchLike = (
  url: string,
  init?: RequestInit
) => Promise<Response> | Response;

export interface LoginOutcome {
  readonly message: string;
  readonly ok: boolean;
}

export const describeLoginReply = (status: number | null) => {
  if (status === null) {
    return {
      message: "The hub is not answering.",
      ok: false,
    } satisfies LoginOutcome;
  }

  switch (status) {
    case HTTP_OK:
    case HTTP_NO_CONTENT: {
      return {
        message: "Signed in.",
        ok: true,
      } satisfies LoginOutcome;
    }

    case HTTP_BAD_REQUEST: {
      return {
        message: "Enter the hub token.",
        ok: false,
      } satisfies LoginOutcome;
    }

    case HTTP_UNAUTHORIZED:
    case HTTP_FORBIDDEN: {
      return {
        message: "The hub did not accept that token.",
        ok: false,
      } satisfies LoginOutcome;
    }

    case HTTP_NOT_FOUND: {
      return {
        message: "This hub does not support signing in.",
        ok: false,
      } satisfies LoginOutcome;
    }

    case HTTP_CONFLICT: {
      return {
        message: "The hub cannot sign you in right now.",
        ok: false,
      } satisfies LoginOutcome;
    }

    case HTTP_BAD_GATEWAY: {
      return {
        message: "The hub could not complete sign-in.",
        ok: false,
      } satisfies LoginOutcome;
    }

    default: {
      return {
        message: `The hub answered with status ${status}.`,
        ok: false,
      } satisfies LoginOutcome;
    }
  }
};

export const requestLogin = async (token: string, post: FetchLike = fetch) => {
  try {
    const response = await post("/api/login", {
      body: JSON.stringify({ token }),
      cache: "no-store",
      headers: {
        "content-type": "application/json",
      },
      method: "POST",
    });

    return describeLoginReply(response.status);
  } catch {
    return describeLoginReply(null);
  }
};

const signInWaySchema = z.object({
  github: z.boolean(),
  user: z
    .object({
      id: z.string(),
      image: z.string().nullable(),
      login: z.string(),
      name: z.string(),
    })
    .nullable(),
});

export type SignInWay = z.infer<typeof signInWaySchema>;

/** How the hub signs the page in, and the GitHub user it is signed in as. Null when it does not say. */
export const requestSignInWay = async (get: FetchLike = fetch) => {
  try {
    const response = await get("/api/login", { cache: "no-store" });

    if (!response.ok) {
      return null;
    }

    const parsed = signInWaySchema.safeParse(await response.json());

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const startedSchema = z.object({ url: z.url() });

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
      : ({
          message: "The hub could not start a GitHub sign-in.",
          ok: false,
        } as const);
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
