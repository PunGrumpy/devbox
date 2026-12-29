import "@/components/add-dialog";
import { AddDialogs } from "@/components/adding";
import { MarketPage } from "@/components/market-page";
import type { Look } from "@/lib/look";
import { snapshotSchema } from "@/lib/machines";
import type { Snapshot } from "@/lib/machines";
import { RoleContext } from "@/lib/my-role";
import type { Role } from "@/lib/roles";
import type { Route } from "@/lib/route";

export const NOW = Date.parse("2026-12-02T10:00:00Z");

const NO_LOOKS: readonly Look[] = [];
const NO_PROJECTS = { phase: "ready", projects: [] } as const;

/** What a hub with nothing in it says of itself. */
export const NO_FLEET: Snapshot = snapshotSchema.parse({
  cloudflare: null,
  enroll: true,
  generatedAt: "2026-12-02T10:00:00Z",
  history: { sampleSeconds: 60, startedAt: "2026-12-02T10:00:00Z", states: {} },
  machines: [],
  tailscale: true,
  tunnels: [],
});

interface MarketProps {
  looks?: readonly Look[];
  role?: Role;
  route: Extract<Route, { kind: "marketplace" }>;
  snapshot: Snapshot;
}

/** The Marketplace at one address as somebody sees it, with the add dialogs the hub draws over it. */
export const Market = ({
  looks = NO_LOOKS,
  role = "owner",
  route,
  snapshot,
}: MarketProps) => (
  <RoleContext value={role}>
    <MarketPage looks={looks} now={NOW} route={route} snapshot={snapshot} />
    <AddDialogs now={NOW} projects={NO_PROJECTS} snapshot={snapshot} />
  </RoleContext>
);
