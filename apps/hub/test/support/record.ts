import type { Change } from "@/lib/record";

/** A change `made-up-user` asked edge-7 for, changed by `over`. */
export const change = (id: number, over: Partial<Change> = {}) =>
  ({
    id,
    about: {},
    action: "update",
    at: "2026-12-02T09:00:00.000Z",
    by: { id: "4242", kind: "person", login: "made-up-user" },
    machine: "edge-7",
    outcome: "done",
    ...over,
  }) satisfies Change;
