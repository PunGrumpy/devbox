import type { Project, Release } from "@/lib/projects";

/** A release that went live, changed by `over`. */
export const release = (id: string, over: Partial<Release> = {}) =>
  ({
    askedAt: "2026-12-02T09:00:00Z",
    askedBy: "sam",
    back: null,
    endedAt: "2026-12-02T09:01:00Z",
    of: "0".repeat(40),
    outcome: "deployed",
    step: null,
    why: null,
    id,
    ...over,
  }) satisfies Release;

/**
 * A project with one release, live on edge-7, changed by `over`, and last set to what visitors get
 * unless `over` has a spec of its own.
 */
export const project = (name: string, over: Partial<Project> = {}) => {
  const shown = {
    backup: null,
    data: [],
    deployKey: null,
    deployment: { kept: null, live: "1", next: null },
    domains: [{ certificate: "valid", name: `${name}.example.com` }],
    health: "/healthz",
    machine: "edge-7",
    online: true,
    port: 3000,
    releases: [release("1")],
    running: true,
    sealTo: "",
    secrets: [],
    watch: null,
    source: {
      branch: "main",
      kind: "repo",
      url: `https://github.com/example/${name}`,
    },
    name,
    ...over,
  } satisfies Omit<Project, "spec">;

  return {
    ...shown,
    spec: over.spec ?? {
      data: shown.data.map(({ path }) => path),
      domains: shown.domains.map((domain) => domain.name),
      health: shown.health,
      https: true,
      name: shown.name,
      port: shown.port,
      source: shown.source,
    },
  } satisfies Project;
};
