import type { Machine } from "@/lib/machines";

import { machine } from "./machine";

// WARNING: a page drawn without a browser takes 1970 for now, so every time here is near it.
export const EARLIER = "1969-12-20T00:00:00Z";

const tailnet = (online: boolean) =>
  ({
    spoke: null,
    state: online ? "online" : "offline",
    tailscale: {
      dns: "made-up.tail1234.ts.net",
      ip: "tailscale-ip-21",
      lastSeen: null,
      os: "linux",
      online,
    },
  }) satisfies Partial<Machine>;

/** One machine of each kind that counts as one. */
export const MACHINES = [
  machine("trusted"),
  machine("asleep", { state: "offline" }),
  machine("heard", { ...tailnet(false), lastHeard: EARLIER }),
  machine("joining", { ...tailnet(true), settingUp: true }),
];

/** What the hub knows from Tailscale alone, which counts as no machine. */
export const DEVICES = [
  machine("tablet", tailnet(true)),
  machine("old-phone", tailnet(false)),
];

/** Every way to have some of `kinds` and not the others. */
export const mixesOf = (kinds: readonly Machine[]) =>
  Array.from({ length: 2 ** kinds.length }, (_, mix) =>
    kinds.filter((_kind, at) => Math.floor(mix / 2 ** at) % 2 === 1)
  );

/** What a test of `mix` is called by. */
export const namesOf = (mix: readonly Machine[]) =>
  mix.length === 0 ? "none" : mix.map(({ name }) => name).join(" and ");
