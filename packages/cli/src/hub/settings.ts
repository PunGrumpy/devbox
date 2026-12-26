import { Option, Result } from "effect";

import packageJson from "../../package.json" with { type: "json" };
import { githubSignInOf } from "./github.ts";
import type { GitHubSettings } from "./github.ts";
import { json, refuse } from "./login.ts";
import { mcpTokensOf } from "./mcp.ts";
import type { McpSettings } from "./mcp.ts";
import { hookOf } from "./notify.ts";

/** Where the page asks how the hub is set up. */
export const SETTINGS_PATH = "/api/settings";

/** Everything a person sets a hub up with that the page's Settings speak of. */
export interface HubEnvironment extends GitHubSettings, McpSettings {
  readonly DEVBOX_HUB_NOTIFY?: string | undefined;
  readonly DEVBOX_HUB_NOTIFY_SECRET?: string | undefined;
  readonly DEVBOX_HUB_NOTIFY_REX?: string | undefined;
}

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
 * How a hub is set up, for the people who may use it. It says whether a token or a webhook is set
 * and never what it is: of the webhook only its host, since the rest of the address can be a secret.
 * `problems` are the hub's own words on a setting it cannot use, which hold no secret either.
 */
export const settingsOf = (
  env: HubEnvironment,
  runsOn: "cloudflare" | "machine"
) => {
  const signIn = githubSignInOf(env);
  const { tokens, warnings } = mcpTokensOf(env);

  const hooked = hookOf(
    env.DEVBOX_HUB_NOTIFY,
    env.DEVBOX_HUB_NOTIFY_SECRET,
    env.DEVBOX_HUB_NOTIFY_REX
  );

  return {
    address: Result.isSuccess(signIn) ? signIn.success.origin : null,
    notices: noticesOf(hooked),
    people: Result.isSuccess(signIn) ? [...signIn.success.users] : [],
    problems: {
      notices: Result.isFailure(hooked) ? [hooked.failure] : [],
      tokens: warnings,
    },
    tokens: {
      deploy: Option.isSome(tokens.deploy),
      read: Option.isSome(tokens.read),
    },
    version: packageJson.version,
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
