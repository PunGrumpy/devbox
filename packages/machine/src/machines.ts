import { DateTime, Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { portFlag, t3EnvHere } from "./config.ts";
import { Host } from "./host.ts";
import { Http } from "./http.ts";
import { Locations } from "./locations.ts";
import { Output } from "./output.ts";
import type { Column } from "./output.ts";
import { rexAt } from "./rex-client.ts";
import { BARE_METAL, merge, T3Link } from "./snapshot.ts";
import type { Machine, Seen, Snapshot } from "./snapshot.ts";
import { Storage } from "./storage.ts";
import { LINUX_T3_SERVER } from "./t3-process.ts";
import { SPOKE_PORT, SpokeFields } from "./vitals.ts";

const TailscaleNode = Schema.Struct({
  HostName: Schema.String,
  DNSName: Schema.String,
  TailscaleIPs: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  OS: Schema.String,
  Online: Schema.optional(Schema.Boolean),
  LastSeen: Schema.optional(Schema.String),
});

type TailscaleNode = typeof TailscaleNode.Type;

const TailscaleStatus = Schema.fromJsonString(
  Schema.Struct({
    Self: TailscaleNode,
    Peer: Schema.optional(
      Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown))
    ),
  })
);

const Descriptor = Schema.fromJsonString(
  Schema.Struct({
    environmentId: Schema.String,
    label: Schema.String,
    serverVersion: Schema.optional(Schema.String),
    platform: Schema.optional(
      Schema.Struct({ os: Schema.optional(Schema.String) })
    ),
  })
);

const T3Links = Schema.fromJsonString(Schema.Array(T3Link));

const CANNOT_RUN_T3 = new Set(["iOS", "android", "tvOS"]);
const UNKNOWN_TIME = "0001-01-01T00:00:00Z";

const tailnetOf = (node: TailscaleNode, here: boolean) => {
  const ips = node.TailscaleIPs ?? [];
  const seenOnline = here || node.Online === true;

  const seen: Seen = {
    here,
    name: node.HostName,
    latencyMs: null,
    t3: null,
    platform: null,
    spoke: null,
    rex: null,
    tailscale: {
      ip: ips.find((ip) => ip.includes(".")) ?? ips[0] ?? "",
      dns: node.DNSName.replace(/\.$/u, ""),
      os: node.OS,
      online: seenOnline,
      lastSeen:
        seenOnline ||
        node.LastSeen === undefined ||
        node.LastSeen === UNKNOWN_TIME
          ? null
          : node.LastSeen,
    },
  };

  return seen;
};

const WINDOWS_CLIENT_ON_WSL_PATH = "tailscale.exe";

const tailscaleBinary = Effect.gen(function* () {
  const host = yield* Host;

  if (yield* host.which("tailscale")) {
    return Option.some("tailscale");
  }

  if (yield* host.which(WINDOWS_CLIENT_ON_WSL_PATH)) {
    return Option.some(WINDOWS_CLIENT_ON_WSL_PATH);
  }

  return Option.none<string>();
});

/** This machine and its peers as Tailscale lists them, or none when Tailscale is not here. */
export const tailnet = Effect.gen(function* () {
  const host = yield* Host;
  const bin = yield* tailscaleBinary;

  if (Option.isNone(bin)) {
    return Option.none<readonly Seen[]>();
  }

  const ran = yield* host.run([bin.value, "status", "--json"], {
    timeoutMs: 5000,
  });

  if (ran.code !== 0) {
    return Option.none<readonly Seen[]>();
  }

  return Schema.decodeUnknownOption(TailscaleStatus)(ran.stdout).pipe(
    Option.map((status) =>
      [
        { node: status.Self, here: true },
        ...Object.values(status.Peer ?? {}).flatMap((peer) =>
          Option.match(Schema.decodeUnknownOption(TailscaleNode)(peer), {
            onNone: () => [],
            onSome: (node) => [{ node, here: false }],
          })
        ),
      ].flatMap(({ node, here }) =>
        CANNOT_RUN_T3.has(node.OS) ? [] : [tailnetOf(node, here)]
      )
    )
  );
});

export const origin = (address: string, port: number) => {
  const host = address.includes(":") ? `[${address}]` : address;

  return `http://${host}:${port}`;
};

const LOOPBACK = "127.0.0.1";

/**
 * Where a machine's spoke may listen, in the order to ask. This machine's may listen on loopback
 * only, which no other machine can reach.
 */
export const spokeAddresses = (
  machine: Pick<Machine, "here" | "tailscale">
) => {
  const { tailscale } = machine;

  if (tailscale === null) {
    return [LOOPBACK];
  }

  if (!tailscale.online || tailscale.ip === "") {
    return [];
  }

  return machine.here ? [tailscale.ip, LOOPBACK] : [tailscale.ip];
};

const PROBE_MS = 2000;

const SpokeTold = Schema.fromJsonString(
  Schema.Struct({ ...SpokeFields.fields, storage: Schema.optional(Storage) })
);

const askSpoke = (seen: Seen, port: number) =>
  Effect.gen(function* () {
    const http = yield* Http;

    for (const address of spokeAddresses(seen)) {
      const fetched = yield* http.fetchText(
        `${origin(address, port)}/api/spoke`,
        PROBE_MS
      );

      const answer = Option.flatMap(fetched, ({ body, ms }) =>
        Option.map(
          Schema.decodeUnknownOption(SpokeTold)(body),
          ({ storage, ...spoke }) => ({ spoke, storage, ms })
        )
      );

      if (Option.isSome(answer)) {
        return answer.value;
      }
    }

    return null;
  });

/**
 * What T3 Code at `address` says it is, with the URL to reach it by, which names it `reachedAs`.
 * None when it does not answer.
 */
export const askT3 = (address: string, port: number, reachedAs: string) =>
  Effect.gen(function* () {
    const http = yield* Http;

    const fetched = yield* http.fetchText(
      `${origin(address, port)}/.well-known/t3/environment`,
      PROBE_MS
    );

    return Option.flatMap(fetched, ({ body, ms }) =>
      Option.map(Schema.decodeUnknownOption(Descriptor)(body), (d) => ({
        platform: d.platform?.os ?? null,
        t3: {
          environmentId: d.environmentId,
          label: d.label,
          version: d.serverVersion ?? null,
          url: origin(reachedAs, port),
          latencyMs: ms,
        },
      }))
    );
  });

const REX_DEVICE = /-rex$/iu;

const askRex = (seen: Seen) => {
  const dns = seen.tailscale?.dns ?? "";

  return REX_DEVICE.test(seen.name) && dns !== ""
    ? rexAt(dns)
    : Effect.succeed(null);
};

const probe = (seen: Seen, port: number, spokePort: number) =>
  Effect.gen(function* () {
    const { tailscale } = seen;
    const address = tailscale === null ? LOOPBACK : tailscale.ip;

    if (tailscale !== null && (!tailscale.online || address === "")) {
      return seen;
    }

    const [t3, asked, rex] = yield* Effect.all(
      [
        askT3(
          address,
          port,
          tailscale === null ? address : tailscale.dns || address
        ),
        askSpoke(seen, spokePort),
        askRex(seen),
      ],
      { concurrency: 3 }
    );

    const spoke = asked?.spoke ?? null;
    const storage = asked?.storage;
    const latencyMs = asked?.ms ?? Option.getOrNull(t3)?.t3.latencyMs ?? null;

    return Option.match(t3, {
      onNone: () =>
        ({ ...seen, spoke, storage, rex, latencyMs }) satisfies Seen,
      onSome: (said) =>
        ({ ...seen, spoke, storage, rex, latencyMs, ...said }) satisfies Seen,
    });
  });

const SERVER = new RegExp(LINUX_T3_SERVER, "u");

const t3Binary = (flag: Option.Option<string>) =>
  Effect.gen(function* () {
    if (Option.isSome(flag)) {
      return flag;
    }

    const host = yield* Host;

    if (yield* host.which("t3")) {
      return Option.some("t3");
    }

    const running = (yield* host.processes).find((p) =>
      SERVER.test(p.argv.join(" "))
    );

    return Option.fromUndefinedOr(running?.argv[0]);
  });

// WARNING: npm's `t3` first downloads a T3 Code it does not find, and a timeout that stops it leaves the unfinished copy on the disk.
const NO_DOWNLOADS = { T3CODE_RELEASE_BASE_URL: "http://127.0.0.1:9" };

/** The links T3 Code lists here, through the `t3` in `flag` or the one found on this machine. */
export const linksOf = (flag: Option.Option<string>, home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const bin = yield* t3Binary(flag);

    if (Option.isNone(bin)) {
      return [];
    }

    const ran = yield* host.run([bin.value, "environment", "list", "--json"], {
      env: { ...(yield* t3EnvHere(home)), ...NO_DOWNLOADS },
      timeoutMs: 10_000,
    });

    if (ran.code !== 0) {
      return [];
    }

    const links: readonly T3Link[] = Option.getOrElse(
      Schema.decodeUnknownOption(T3Links)(ran.stdout),
      () => []
    );

    return links;
  });

export interface SnapshotOptions {
  /** The home directory whose machine.json says where T3 Code keeps its data here. */
  readonly home: string;
  readonly t3: Option.Option<string>;
  readonly t3Port: number;
  readonly spokePort: number;
  /** The fingerprint of the hub's key, which tells which spokes trust this hub. */
  readonly hubKey?: string;
}

export const takeSnapshot = ({
  home,
  t3,
  t3Port,
  spokePort,
  hubKey,
}: SnapshotOptions) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const nodes = yield* tailnet;

    const listed: readonly Seen[] = Option.getOrElse(nodes, () => [
      {
        name: host.hostname,
        here: true,
        tailscale: null,
        latencyMs: null,
        t3: null,
        platform: null,
        spoke: null,
        rex: null,
      },
    ]);

    const [seen, links, virt] = yield* Effect.all(
      [
        Effect.forEach(listed, (node) => probe(node, t3Port, spokePort), {
          concurrency: "unbounded",
        }),
        linksOf(t3, home),
        Effect.map(
          host.run(["systemd-detect-virt"], { timeoutMs: 3000 }),
          (ran) =>
            ran.code === 0 ? ran.stdout.trim() || BARE_METAL : BARE_METAL
        ),
      ],
      { concurrency: 3 }
    );

    const snapshot: Snapshot = {
      generatedAt: DateTime.formatIso(yield* DateTime.now),
      tailscale: Option.isSome(nodes),
      machines: merge(seen, links, virt, hubKey),
    };

    return snapshot;
  });

export const snapshotFlags = {
  t3: Flag.String("t3").pipe(
    Flag.withDescription(
      "t3 binary that lists this computer's links (default t3 on PATH, then the running T3 server)"
    ),
    Flag.optional
  ),
  t3Port: portFlag("t3-port", "port T3 Code answers on (default 3773)").pipe(
    Flag.withDefault(3773)
  ),
  spokePort: portFlag(
    "spoke-port",
    `port each machine's devbox spoke answers on (default ${SPOKE_PORT})`
  ).pipe(Flag.withDefault(SPOKE_PORT)),
};

const NONE = { text: "-", tone: "dim" } as const;

const COLUMNS: readonly Column<Machine>[] = [
  {
    header: "machine",
    cell: (m) => (m.here ? [m.name, { text: " (here)", tone: "dim" }] : m.name),
  },
  { header: "kind", cell: (m) => m.kind },
  {
    header: "state",
    cell: (m) =>
      m.state === "offline"
        ? { text: "offline", tone: "gray" }
        : { text: "online", tone: "green" },
  },
  {
    header: "where",
    cell: (m) => {
      if (m.tailscale !== null) {
        return [
          m.tailscale.dns || m.tailscale.ip,
          { text: ` ${m.tailscale.ip}`, tone: "dim" },
        ];
      }

      return m.t3?.link?.urls[0] ?? NONE;
    },
  },
  {
    header: "T3 Code",
    cell: (m) =>
      m.t3 === null || m.t3.latencyMs === null
        ? NONE
        : [m.t3.version ?? "?", { text: ` ${m.t3.latencyMs}ms`, tone: "dim" }],
  },
  {
    header: "agent link",
    cell: (m) =>
      m.t3?.link ? `${m.t3.link.status}, ${m.t3.link.access}` : NONE,
  },
];

export const machines = Command.make(
  "machines",
  {
    json: Flag.Boolean("json").pipe(
      Flag.withDescription("print the snapshot as JSON on stdout"),
      Flag.withDefault(false)
    ),
    ...snapshotFlags,
  },
  ({ json, t3, t3Port, spokePort }) =>
    Effect.gen(function* () {
      const out = yield* Output;
      const { home } = yield* Locations;
      const snapshot = yield* takeSnapshot({ home, t3, t3Port, spokePort });

      if (json) {
        return yield* out.json(snapshot);
      }

      if (!snapshot.tailscale) {
        yield* out.note(
          "Tailscale did not answer, so this lists only this machine and its links"
        );
      }

      yield* out.table(COLUMNS, snapshot.machines);
    })
).pipe(
  Command.withDescription(
    "List your machines: where each is on Tailscale, whether it runs T3 Code, and how agents here reach it"
  )
);
