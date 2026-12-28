import { Option, Result } from "effect";

import { githubSignInOf } from "./github.ts";
import type { GitHubSettings } from "./github.ts";
import { json, refuse } from "./login.ts";
import { hookOf } from "./notify.ts";

/** Where the page asks how the hub is set up. */
export const SETTINGS_PATH = "/api/settings";

/** Everything a person sets a hub up with that the page's Settings speak of. */
export interface HubEnvironment extends GitHubSettings {
  readonly DEVBOX_HUB_NOTIFY?: string | undefined;
  readonly DEVBOX_HUB_NOTIFY_SECRET?: string | undefined;
  readonly DEVBOX_HUB_NOTIFY_REX?: string | undefined;
  readonly HUB_READ_TOKEN?: string | undefined;
  readonly HUB_DEPLOY_TOKEN?: string | undefined;
}

const GONE = ["HUB_READ_TOKEN", "HUB_DEPLOY_TOKEN"] as const;

const goneOf = (env: HubEnvironment) => {
  const set = GONE.filter((name) => (env[name]?.trim() ?? "") !== "");

  return set.length === 0
    ? []
    : [
        `${set.join(" and ")} no longer ${set.length === 1 ? "opens" : "open"} anything. Make each agent a token of its own, then take ${set.length === 1 ? "it" : "them"} out of the hub's settings`,
      ];
};

const noticesOf = (hooked: ReturnType<typeof hookOf>) =>
  Option.getOrNull(
    Option.map(
      Option.flatten(Result.getSuccess(hooked)),
      ({ key, programs, url }) => ({
        programs,
        host: url.host,
        signed: key !== null,
      })
    )
  );

/**
 * How a hub is set up, for the people who may use it. Of the webhook it says only the host, since the
 * rest of the address can be a secret. `problems` are the hub's own words on a setting that does
 * nothing, which hold no secret either.
 */
export const settingsOf = (
  env: HubEnvironment,
  runsOn: "cloudflare" | "machine"
) => {
  const signIn = githubSignInOf(env);

  const hooked = hookOf(
    env.DEVBOX_HUB_NOTIFY,
    env.DEVBOX_HUB_NOTIFY_SECRET,
    env.DEVBOX_HUB_NOTIFY_REX
  );

  return {
    address: Result.isSuccess(signIn) ? signIn.success.origin : null,
    notices: noticesOf(hooked),
    problems: {
      notices: Result.isFailure(hooked) ? [hooked.failure] : [],
      tokens: goneOf(env),
    },
    runsOn,
  };
};

/** What {@link settingsOf} says of a hub. */
export type HubSettings = ReturnType<typeof settingsOf>;

/** The reply to a signed-in request for `SETTINGS_PATH`. */
export const settingsReply = (method: string, settings: HubSettings) =>
  method === "GET"
    ? json(200, settings)
    : refuse(405, "Use GET.", { allow: "GET" });
