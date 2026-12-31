import type { Change, Outcome } from "@/lib/record";

import type { Dataset } from "./datasets";
import { worstNameOf } from "./datasets";
import { LONG_PROJECT } from "./projects";

const MINUTE = 60 * 1000;
const PAGE = 100;

const HTTP_BAD_REQUEST = 400;
const HTTP_METHOD_NOT_ALLOWED = 405;

type Asked = readonly [
  action: string,
  machine: string | null,
  outcome: Outcome,
  about?: Change["about"],
];

const ASKED: readonly Asked[] = [
  ["deploy", "edge-7", "started", { project: "shop" }],
  ["restart-unit", "edge-7", "done", { unit: "caddy.service" }],
  ["deploy", "edge-7", "under-way", { project: "docs" }],
  ["reboot", "build-2", "unknown"],
  [
    "add-agent-token",
    null,
    "done",
    {
      agent: "Codex",
      days: "90",
      deploys: "edge-7/shop,edge-7/docs",
      machines: "edge-7",
    },
  ],
  [
    "change-agent-token",
    null,
    "done",
    { agent: "Codex", deploys: "none", machines: "all" },
  ],
  ["replace-agent-token", null, "done", { agent: "Codex", days: "none" }],
  ["remove-agent-token", null, "done", { agent: "Codex" }],
  ["remove-project", "edge-7", "refused", { project: "shop" }],
  ["updates", "core-4", "failed"],
  [
    "add-notice-place",
    null,
    "done",
    { kinds: "machines,projects", place: "Team chat" },
  ],
  ["test-notice-place", null, "done", { place: "Team chat" }],
  ["save-dotfiles", null, "done", { dotfiles: "Everyday", version: "12" }],
  ["code-for-dotfiles", null, "done", { dotfiles: "Everyday", version: "12" }],
  [
    "take-dotfiles",
    null,
    "done",
    { dotfiles: "Everyday", on: "edge-7", version: "12" },
  ],
  ["add-person", null, "done", { person: "example-dev", role: "member" }],
  ["change-role", null, "done", { person: "example-dev", role: "owner" }],
  ["remove-person", null, "done", { person: "example-guest" }],
  [
    "project-secret",
    "edge-7",
    "done",
    { act: "write", name: "STRIPE_KEY", project: "shop" },
  ],
  [
    "project-secret",
    "edge-7",
    "done",
    { act: "remove", name: "OLD_KEY", project: "shop" },
  ],
  ["deploy", "edge-7", "started", { project: "shop", release: "4" }],
  ["backup-project", "edge-7", "started", { project: "shop" }],
  ["project", "edge-7", "started", { project: "docs" }],
  ["database", "edge-7", "started", { act: "make", database: "shop-db" }],
  [
    "database",
    "edge-7",
    "done",
    { act: "connect", database: "shop-db", project: "shop" },
  ],
  [
    "database",
    "edge-7",
    "done",
    { act: "disconnect", database: "shop-db", project: "docs" },
  ],
  ["database", "edge-7", "failed", { act: "update", database: "shop-db" }],
  [
    "backup-database",
    "edge-7",
    "started",
    { act: "dump", database: "shop-db" },
  ],
  [
    "backup-database",
    "edge-7",
    "started",
    {
      act: "restore",
      database: "shop-copy",
      dump: "4f1c2d3e5a6b",
      from: "shop-db",
    },
  ],
  ["remove-database", "edge-7", "done", { database: "shop-copy" }],
  [
    "clean",
    "edge-7",
    "done",
    {
      back: "19300000000",
      run: "20261202T080000000Z-c1ea40",
      stayed: "1",
      went: "worktrees:62,go:1,bun:1,npm:1",
    },
  ],
  ["update", "lab-3", "started"],
  [
    "apply",
    "edge-7",
    "started",
    {
      agents: "claude,codex",
      apps: "none",
      skills: "vercel-labs/agent-skills@react-best-practices",
      tools: "none",
    },
  ],
  ["install", "edge-7", "started", { name: "node-8" }],
  ["pair", "edge-7", "done"],
  ["tunnel", "edge-7", "started"],
  ["untunnel", "edge-7", "started"],
  ["leave", "gone-1", "done"],
  ["enroll", "node-8", "done"],
  ["forget", "gone-1", "done"],
  ["connect-cloudflare", null, "failed"],
  ["disconnect-cloudflare", null, "done"],
  ["take-down", "gone-1", "done"],
  ["defragment", "edge-7", "done"],
];

const PEOPLE = [
  { id: "4242", kind: "person", login: "made-up-user" },
  { id: "1", kind: "agent", name: "Codex" },
  { kind: "agent" },
  { id: "5151", kind: "person", login: "example-dev" },
  { id: "4242", kind: "person", login: "made-up-user" },
  { id: "6262", kind: "person", login: "" },
] as const satisfies readonly Change["by"][];

const started = Math.floor(performance.timeOrigin);

// WARNING: these are the starts of the runs in `fake-hub.ts`, so that a run and its change show as one row.
const SETUPS = [
  { by: PEOPLE[0], machine: "build-2", minutes: 42 },
  { by: PEOPLE[1], machine: "edge-7", minutes: 3 * 60 },
  { by: PEOPLE[3], machine: "build-2", minutes: 26 * 60 },
] as const;

const SECOND = 1000;

const setups = SETUPS.map(
  ({ by, machine, minutes }) =>
    ({
      by,
      machine,
      about: { agents: "claude", apps: "t3", tools: "node,python,uv,go,rust" },
      action: "apply",
      at: new Date(started - minutes * MINUTE - SECOND).toISOString(),
      id: 0,
      outcome: "started",
    }) satisfies Change
);

const withSetups = (changes: readonly Change[]) =>
  [...changes, ...setups]
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .map((each, index, all) => ({ ...each, id: all.length - index }));

const changesOf = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const [action, machine, outcome, about = {}] = ASKED[
      index % ASKED.length
    ] ?? ["update", "edge-7", "done"];

    return {
      about,
      action,
      machine,
      outcome,
      at: new Date(
        started - (index * 37 + index * index) * MINUTE
      ).toISOString(),
      by: PEOPLE[index % PEOPLE.length] ?? PEOPLE[0],
      id: count - index,
    } satisfies Change;
  });

const LONG_VALUES = new Map([
  ["shop", LONG_PROJECT],
  ["shop-db", "customer-onboarding-eu-west-1-db"],
  [
    "STRIPE_KEY",
    "CUSTOMER_ONBOARDING_PRIMARY_READ_WRITE_DATABASE_CONNECTION_URL_1",
  ],
  [
    "caddy.service",
    "systemd-networkd-wait-online@enp0s31f6-uplink-bond0.vlan1284.service",
  ],
  ["example-dev", "aleksandra-wisniewska-kowalczyk-dev-ops"],
  [
    "vercel-labs/agent-skills@react-best-practices",
    Array.from(
      { length: 12 },
      (_, index) => `example-org/agent-skills-for-monorepos@skill-${index}`
    ).join(","),
  ],
]);

const worst = (change: Change) =>
  ({
    ...change,
    about: Object.fromEntries(
      Object.entries(change.about).map(([key, value]) => [
        key,
        LONG_VALUES.get(value) ?? value,
      ])
    ),
    by:
      change.by.kind === "person" && change.by.login !== ""
        ? { ...change.by, login: "aleksandra-wisniewska-kowalczyk-dev-ops" }
        : change.by,
    machine: change.machine === null ? null : worstNameOf(change.machine),
  }) satisfies Change;

const HELD = {
  alone: () => [],
  apart: () => [],
  busy: () => [],
  copies: () => [],
  crowd: () => [],
  demo: () => withSetups(changesOf(230)),
  dozen: () => [],
  folders: () => [],
  empty: () => [],
  few: () => [],
  many: () => changesOf(1000),
  odd: () => [],
  one: () => changesOf(1),
  quiet: () => [],
  together: () => [],
  worst: () => withSetups(changesOf(45)).map(worst),
  yours: () => [],
} satisfies Record<Dataset, () => readonly Change[]>;

export const recordRoute = (request: Request, url: URL, dataset: Dataset) => {
  if (request.method !== "GET") {
    return Response.json(
      { error: "Use GET." },
      { status: HTTP_METHOD_NOT_ALLOWED }
    );
  }

  const before = url.searchParams.get("before");

  if (before !== null && !/^[1-9]\d{0,14}$/u.test(before)) {
    return Response.json(
      { error: "Ask for ?before=<id>, with an id the record gave." },
      { status: HTTP_BAD_REQUEST }
    );
  }

  const last = before === null ? Number.POSITIVE_INFINITY : Number(before);

  const rows = HELD[dataset]()
    .filter(({ id }) => id < last)
    .slice(0, PAGE);

  return Response.json({
    next: rows.length < PAGE ? null : (rows.at(-1)?.id ?? null),
    rows,
  });
};
