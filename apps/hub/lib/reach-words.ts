import type { Reach } from "@/lib/reach";

/** What the page calls each reach. */
export const REACH_LABEL = {
  every: "Every address",
  machine: "This machine only",
  some: "Some addresses",
  tailnet: "Tailscale",
} satisfies Record<Reach, string>;

/** Every address is where it listens. What a firewall or a provider's network lets through is not in any report. */
export const FIREWALL_NOTE =
  "A firewall may still stop what listens on every address. The hub does not see firewalls.";
