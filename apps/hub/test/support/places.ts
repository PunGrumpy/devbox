import type { NoticePlace } from "@/lib/notice-places";

/** A place on Slack whose last notice arrived, unless `over` says otherwise. */
export const placeOf = (id: string, over: Partial<NoticePlace> = {}) =>
  ({
    id,
    addedAt: "2026-12-01T09:00:00.000Z",
    addedBy: "octocat",
    host: "hooks.slack.com",
    kinds: ["machines", "projects"],
    last: { at: "2026-12-02T09:00:00.000Z", trouble: null },
    name: "Team chat",
    newerKinds: [],
    service: "slack",
    ...over,
  }) satisfies NoticePlace;

/** The same place, which its last notice did not reach for `trouble`. */
export const brokenPlace = (
  id: string,
  trouble: string,
  over: Partial<NoticePlace> = {}
) =>
  placeOf(id, { last: { at: "2026-12-02T10:00:00.000Z", trouble }, ...over });
