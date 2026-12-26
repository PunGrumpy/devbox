import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import { WAIT_MS } from "@/lib/wait";

const settingsSchema = z.object({
  address: z.string().nullable(),
  notices: z
    .object({ host: z.string(), programs: z.boolean(), signed: z.boolean() })
    .nullable(),
  people: z.array(z.string()),
  problems: z.object({
    notices: z.array(z.string()),
    tokens: z.array(z.string()),
  }),
  runsOn: z.enum(["cloudflare", "machine"]),
  tokens: z.object({ deploy: z.boolean(), read: z.boolean() }),
  version: z.string(),
});

/** How the hub is set up, as `GET /api/settings` says it. It holds no secret. */
export type HubSettings = z.infer<typeof settingsSchema>;

/** What the page has of the hub's settings: asked for, read, or failed when the hub did not say. */
export type SettingsAnswer =
  | { readonly kind: "asked" }
  | { readonly kind: "failed" }
  | { readonly kind: "read"; readonly settings: HubSettings };

const HTTP_UNAUTHORIZED = 401;

/** Asks the hub how it is set up. */
export const requestHubSettings = async (request: FetchLike = fetch) => {
  try {
    const response = await request("/api/settings", {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS["sign-in"]),
    });

    if (response.status === HTTP_UNAUTHORIZED) {
      return { kind: "signed-out" } as const;
    }

    const read = settingsSchema.safeParse(
      response.ok ? await response.json() : null
    );

    return read.success
      ? ({ kind: "read", settings: read.data } satisfies SettingsAnswer)
      : ({ kind: "failed" } satisfies SettingsAnswer);
  } catch {
    return { kind: "failed" } satisfies SettingsAnswer;
  }
};

const WHERE = {
  cloudflare: (name: string) =>
    `To change this, set ${name} as a secret of the hub’s Worker.`,
  machine: (name: string) =>
    `To change this, set ${name} in ~/.config/devbox/hub/env on the hub’s machine, then restart devbox-hub.service.`,
} satisfies Record<HubSettings["runsOn"], (name: string) => string>;

/** Where a person changes the setting `name`, which the page cannot do for them. */
export const howToSet = (runsOn: HubSettings["runsOn"], name: string) =>
  WHERE[runsOn](name);
