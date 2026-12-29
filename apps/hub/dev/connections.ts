import type { Connection, Connections, Holder } from "@/lib/connections";

import type { Dataset } from "./datasets";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY = 429;
const HTTP_SERVER_ERROR = 500;
const HTTP_BAD_GATEWAY = 502;
const HTTP_UNAVAILABLE = 503;
const HTTP_GATEWAY_TIMEOUT = 504;

const service = (name: string) =>
  ({ kind: "service", name: `${name}.service` }) satisfies Holder;

const project = (name: string) => ({ kind: "project", name }) satisfies Holder;

const process = (name: string) => ({ kind: "process", name }) satisfies Holder;

const PROXY = { kind: "proxy", name: "devbox-proxy" } satisfies Holder;

const v4 = (...parts: readonly number[]) => parts.join(".");

const documented = (last: number) => v4(203, 0, 113, last);

const inside = (last: number) => v4(10, 20, 0, last);

const onTailnet = (name: string) => `tailscale-ip-${name}`;

interface Row {
  readonly ago?: number;
  readonly of: Holder | null;
  readonly open?: number;
  readonly port: number;
}

const row = (
  direction: Connection["direction"],
  peer: Connection["peer"],
  { ago = 0, of, open = ago === 0 ? 1 : 0, port }: Row
) =>
  ({
    lastSeen: new Date(Date.now() - ago).toISOString(),
    direction,
    of,
    open,
    peer,
    port,
  }) satisfies Connection;

const to = (address: string, over: Row) => row("out", { address }, over);

const from = (address: string, over: Row) => row("in", { address }, over);

const within = (here: Holder, over: Row) => row("out", { here }, over);

const visitors = (count: number, over: Row) =>
  row("in", { visitors: count }, over);

const onEdge = () => [
  visitors(12, { of: service("caddy"), open: 9, port: 443 }),
  visitors(3, { ago: 4 * MINUTE, of: service("caddy"), port: 80 }),
  from(onTailnet("9"), { of: service("ssh"), port: 22 }),
  from(onTailnet("node-9"), {
    of: service("prometheus-node-exporter"),
    port: 9100,
  }),
  from(inside(14), { ago: 3 * HOUR, of: service("minio"), port: 9000 }),
  to(onTailnet("node-9"), { of: service("prometheus"), port: 9100 }),
  to(onTailnet("2"), { ago: 50 * MINUTE, of: process("ssh"), port: 22 }),
  to(inside(20), { ago: 6 * HOUR, of: service("backup"), port: 8000 }),
  to(documented(10), { of: service("devboxd"), port: 443 }),
  ...Array.from({ length: 14 }, (_, at) =>
    to(documented(40 + at), {
      ago: at < 3 ? 0 : at * 25 * MINUTE,
      of: at % 5 === 4 ? process("git") : service("t3code"),
      port: at % 5 === 4 ? 22 : 443,
    })
  ),
  within(service("prometheus"), {
    of: service("grafana-server"),
    open: 2,
    port: 9090,
  }),
];

const ofProjects = () => [
  within(project("shop"), { of: PROXY, open: 2, port: 3000 }),
  within(
    { kind: "database", name: "shop-db" },
    { of: project("shop"), open: 4, port: 5432 }
  ),
  to(onTailnet("node-10"), { of: project("api"), open: 6, port: 5432 }),
  to(onTailnet("8"), { ago: 2 * HOUR, of: project("api"), port: 6379 }),
  to(documented(200), { of: project("shop"), port: 443 }),
];

const onServer = () => [
  from(onTailnet("laptop"), { of: service("ssh"), port: 22 }),
  to(documented(10), { of: service("devboxd"), port: 443 }),
];

const HOSTILE = [
  "<img src=x>",
  "../../etc/shado",
  "__proto__",
  "%E0%A4%A",
  "مرحبا",
  "😀😀😀",
  " ",
  "a,b;c|d&e",
  "machine edge-7",
  "\uFFFD\uFFFD",
];

const MOST = 300;

const onBusy = () => {
  const own = [
    from(onTailnet("1"), {
      of: service("postgresql@16-main"),
      open: 6,
      port: 5432,
    }),
    from(onTailnet("node-9"), { ago: 5 * HOUR, of: null, port: 22 }),
  ];

  return [
    ...own,
    ...Array.from({ length: MOST - own.length }, (_, at) => {
      const over = {
        ago: at < 60 ? 0 : at * 4 * MINUTE,
        of: process(HOSTILE[at % HOSTILE.length] ?? ""),
        port: 1000 + (at % 7) * 1111,
      };

      const last = 1 + (at % 250);

      return at % 3 === 0
        ? from(inside(last), over)
        : to(documented(last), over);
    }),
  ];
};

const told = (
  connections: readonly Connection[],
  over: Partial<Connections> = {}
) => {
  const now = Date.now();

  return Response.json({
    at: new Date(now).toISOString(),
    connections: connections.toSorted(
      (a, b) => b.open - a.open || b.lastSeen.localeCompare(a.lastSeen)
    ),
    cut: false,
    since: new Date(now - DAY).toISOString(),
    unread: [],
    ...over,
  } satisfies Connections);
};

const REFUSALS = [
  [
    HTTP_UNAVAILABLE,
    " has not looked at its connections yet. Try again in a minute.",
  ],
  [
    HTTP_UNAVAILABLE,
    " is busy with as many requests as it takes at once, so it did nothing. Try again in a moment.",
  ],
  [
    HTTP_TOO_MANY,
    " was asked for more in a minute than it takes, so it did nothing. Try again in a minute.",
  ],
  [
    HTTP_BAD_GATEWAY,
    "'s clock and this hub's are more than a minute apart. Set the one that is wrong, then try again.",
  ],
  [HTTP_SERVER_ERROR, " could not write its action log, so it ran nothing."],
  [HTTP_GATEWAY_TIMEOUT, " did not answer in time."],
  [
    HTTP_NOT_FOUND,
    " runs a devboxd too old for telling what it talks to, so nothing was done. Root there updates it with the install command, which docs/daemon.md has in full. Then try again.",
  ],
  [
    HTTP_FORBIDDEN,
    " does not trust this hub's key, so nothing was done. Its page on the hub says how to trust it.",
  ],
] as const;

let refused = 0;

const refuse = (name: string) => {
  const [status, why] = REFUSALS[refused % REFUSALS.length] ?? REFUSALS[0];

  refused += 1;

  return Response.json({ error: `${name}${why}` }, { status });
};

/**
 * What a made-up machine talks to. node-10 tells the most one answer holds, of processes named to
 * break a page, and could not read all. node-11 refuses each time for another reason. A server of
 * `yours` has the laptop on its ssh.
 */
export const connectionsOf = (name: string, dataset: Dataset) => {
  if (dataset === "yours") {
    return told(onServer());
  }

  switch (name) {
    case "edge-7": {
      return told([...onEdge(), ...(dataset === "few" ? [] : ofProjects())]);
    }

    case "node-10": {
      return told(onBusy(), {
        cut: true,
        since: new Date(Date.now() - 20 * HOUR).toISOString(),
        unread: ["containers", "docker"],
      });
    }

    case "node-11": {
      return refuse(name);
    }

    default: {
      return told([]);
    }
  }
};
