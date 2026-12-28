import type { Service } from "@/lib/host";
import type { LogChunk } from "@/lib/install";
import type { Run } from "@/lib/machines";

/** A service that has run since December, changed by `over`. */
export const service = (over: Partial<Service> & Pick<Service, "unit">) =>
  ({
    active: "active",
    description: "",
    restarts: 0,
    since: "2026-12-01T00:00:00.000Z",
    sub: "running",
    ...over,
  }) satisfies Service;

/** A run that ended well, changed by `over`. */
export const run = (over: Partial<Run> = {}) =>
  ({
    endedAt: "2026-12-02T09:48:00Z",
    id: "20261202T094600000Z-aaa",
    startedAt: "2026-12-02T09:46:00Z",
    status: "ok",
    tail: [],
    what: "apply",
    ...over,
  }) satisfies Run;

/** T3 Code at `version`, as a machine reports it. */
export const t3 = (version: string) => ({
  environmentId: "env-1",
  label: "T3 Code",
  latencyMs: 40,
  link: null,
  url: null,
  version,
});

/** A part of a run's log with no line in it, changed by `over`. */
export const chunk = (over: Partial<LogChunk> = {}) =>
  ({
    code: null,
    endedAt: null,
    from: 0,
    lines: [],
    live: null,
    more: false,
    next: 0,
    status: "running",
    ...over,
  }) satisfies LogChunk;
