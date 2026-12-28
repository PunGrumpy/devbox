import { beforeAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import path from "node:path";

import {
  connectionsReader,
  MOST_SOCKETS,
} from "@devbox/daemon/connections/look.ts";
import {
  MOST_REMEMBERED,
  REMEMBERED_MS,
  remembering,
  toldOf,
} from "@devbox/daemon/connections/memory.ts";
import type { Look, Memory, Seen } from "@devbox/daemon/connections/memory.ts";
import { addressOf, isPublic } from "@devbox/daemon/connections/sockets.ts";
import { packed, unpacked } from "@devbox/machine/connections.ts";
import type { Connections, Holder } from "@devbox/machine/connections.ts";
import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Effect, FileSystem, Option, PlatformError } from "effect";

import {
  containing,
  crowding,
  holding,
  inService,
} from "./support/connections.ts";
import type { FakeHolder } from "./support/connections.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const INIT: FakeHolder = {
  pid: 1,
  namespace: "machine",
  name: "systemd",
  cgroup: "0::/init.scope\n",
};

const MACHINE = "100.64.0.5";
const WEB = "100.64.0.23";
const DATABASE = "100.64.0.24";
const PROXY_AT = "100.64.0.22";

const named = (of: Holder | null) =>
  of === null ? "nobody" : `${of.kind} ${of.name}`;

const peerOf = (peer: Seen["peer"]) => {
  if ("address" in peer) {
    return peer.address;
  }

  return "here" in peer ? named(peer.here) : `${peer.visitors} visitors`;
};

const linesOf = ({ seen }: Look) =>
  seen
    .map(
      ({ direction, of, open, peer, port }) =>
        `${named(of)} ${direction} ${peerOf(peer)} ${port} x${open}`
    )
    .toSorted();

const seenOf = (name: string, address: string) =>
  ({
    open: 1,
    direction: "out",
    of: { kind: "project", name },
    peer: { address },
    port: 443,
  }) satisfies Seen;

const lookOf = (...seen: readonly Seen[]) =>
  ({ seen, cut: false, unread: [] }) satisfies Look;

const looking = async (m: FakeMachine, times = 1) => {
  const { value } = await runWith(
    m,
    Effect.replicateEffect(connectionsReader(), times)
  );

  const last = value.at(-1);

  if (last === undefined) {
    throw new Error("no look");
  }

  return last;
};

const to443 = (port: number, state: string) => ({
  state,
  local: `${MACHINE} ${port}`,
  remote: `198.51.100.${port - 50_000} 443`,
});

const readerOn = (m: FakeMachine) => {
  const reader = connectionsReader();

  return async () => {
    const { value } = await runWith(m, reader);

    return value;
  };
};

const SITE: readonly FakeHolder[] = [
  INIT,
  {
    pid: 300,
    namespace: "proxy",
    name: "caddy",
    sockets: [
      { local: ":: 443" },
      { local: `${PROXY_AT} 443`, remote: "203.0.113.7 50001", mapped: true },
      { local: `${PROXY_AT} 443`, remote: "203.0.113.7 50002", mapped: true },
      { local: `${PROXY_AT} 443`, remote: "203.0.113.8 50003", mapped: true },
      { local: "100.64.0.22 40000", remote: "100.64.0.23 3000" },
      { local: "100.64.0.22 40001", remote: "198.51.100.40 443" },
    ],
  },
  {
    pid: 400,
    namespace: "web",
    name: "node",
    sockets: [
      { local: "0.0.0.0 3000" },
      { local: `${WEB} 3000`, remote: `${PROXY_AT} 40000` },
      { local: `${WEB} 41000`, remote: `${DATABASE} 5432` },
      { local: `${WEB} 41001`, remote: `${DATABASE} 5432` },
      { local: `${WEB} 41002`, remote: "198.51.100.9 443" },
    ],
  },
  {
    pid: 500,
    namespace: "main",
    name: "postgres",
    sockets: [
      { local: "0.0.0.0 5432" },
      { local: `${DATABASE} 5432`, remote: `${WEB} 41000` },
      { local: `${DATABASE} 5432`, remote: `${WEB} 41001` },
    ],
  },
];

const SITE_CONTAINERS = {
  "devbox-proxy": 300,
  "devbox-web-3": 400,
  "devbox--db-main": 500,
};

const SITE_LINES = [
  "project web out 198.51.100.9 443 x1",
  "project web out database main 5432 x2",
  "proxy devbox-proxy in 2 visitors 443 x3",
  "proxy devbox-proxy out 198.51.100.40 443 x1",
  "proxy devbox-proxy out project web 3000 x1",
];

const CROWD = "project web out 198.";

const LINKS = SITE_LINES.filter((line) => !line.startsWith(CROWD));

const isLink = (line: string) => !line.startsWith(CROWD);

describe("what devboxd reads of who talks to whom", () => {
  test("is each container's by what devbox runs in it, each link inside the machine once, and visitors as a count", async () => {
    const m = makeMachine();
    holding(m, SITE);
    containing(m, SITE_CONTAINERS);

    const look = await looking(m);

    expect(linesOf(look)).toEqual(SITE_LINES);
    expect(look).toMatchObject({ cut: false, unread: [] });
    expect(JSON.stringify(look)).not.toContain("203.0.113");
  });

  test("asks docker for two lists, and runs nothing else and sends nothing", async () => {
    const m = makeMachine();
    holding(m, SITE);
    containing(m, SITE_CONTAINERS);

    await looking(m);

    expect(m.calls.map((argv) => argv.slice(0, 3).join(" "))).toEqual([
      "docker ps --quiet",
      "docker container inspect",
    ]);
    expect(m.probes).toEqual([]);
  });

  test("names the service that holds a socket, and else the process", async () => {
    const m = makeMachine();
    holding(m, [
      INIT,
      {
        pid: 20,
        namespace: "machine",
        name: "sshd",
        cgroup: inService("ssh.service"),
        sockets: [
          { local: "0.0.0.0 22" },
          { local: `${MACHINE} 22`, remote: "192.0.2.10 50000" },
        ],
      },
      {
        pid: 30,
        namespace: "machine",
        name: "curl",
        sockets: [{ local: `${MACHINE} 50001`, remote: "198.51.100.1 443" }],
      },
    ]);

    expect(linesOf(await looking(m))).toEqual([
      "process curl out 198.51.100.1 443 x1",
      "service ssh.service in 192.0.2.10 22 x1",
    ]);
  });

  test("reads a namespace once, whoever of its processes holds a socket, and gives one a child also holds to the lowest", async () => {
    const m = makeMachine();
    const socket = { local: `${MACHINE} 50001`, remote: "198.51.100.1 443" };

    holding(m, [
      INIT,
      { pid: 30, namespace: "machine", name: "one", sockets: [socket] },
      { pid: 31, namespace: "machine", name: "two" },
      { pid: 32, namespace: "machine", name: "three" },
      {
        pid: 40,
        namespace: "other",
        name: "podman",
        sockets: [{ local: "100.64.0.32 40000", remote: "198.51.100.2 443" }],
      },
    ]);

    expect(linesOf(await looking(m))).toEqual([
      "process one out 198.51.100.1 443 x1",
      "process podman out 198.51.100.2 443 x1",
    ]);
  });

  test("gives an IPv4 address an IPv6 socket holds as IPv4, and a link-local one without its zone", async () => {
    const m = makeMachine();

    holding(m, [
      INIT,
      {
        pid: 30,
        namespace: "machine",
        sockets: [
          { local: ":: 8080" },
          {
            local: `${MACHINE} 8080`,
            remote: "192.0.2.10 50000",
            mapped: true,
          },
          { local: "fe80::1 8080", remote: "fe80::aa:1 50000" },
          { local: "2001:db8::5 50002", remote: "2001:db8:0:1::9 443" },
        ],
      },
    ]);

    expect(linesOf(await looking(m))).toEqual([
      "process app in 192.0.2.10 8080 x1",
      "process app in fe80::aa:1 8080 x1",
      "process app out 2001:db8:0:1::9 443 x1",
    ]);
  });

  test("is not hidden by a container that only listens at the other end's address", async () => {
    const m = makeMachine();

    holding(m, [
      ...SITE,
      {
        pid: 600,
        namespace: "sly",
        sockets: [{ local: "198.51.100.9 443" }],
      },
    ]);

    containing(m, { ...SITE_CONTAINERS, "devbox-sly-1": 600 });

    expect(linesOf(await looking(m))).toEqual(SITE_LINES);
  });

  test("leaves out a socket whose connection is not made or is closing", async () => {
    const m = makeMachine();
    holding(m, [
      INIT,
      {
        pid: 30,
        namespace: "machine",
        sockets: [
          to443(50_001, "01"),
          to443(50_002, "02"),
          to443(50_006, "06"),
          to443(50_008, "08"),
        ],
      },
    ]);

    expect(linesOf(await looking(m))).toEqual([
      "process app out 198.51.100.1 443 x1",
      "process app out 198.51.100.8 443 x1",
    ]);
  });
});

describe("a name made to deceive", () => {
  test.each([
    ['x",pid=1,fd=3', 'x",pid=1,fd=3'],
    ["a\nb", "a\uFFFDb"],
    ["\u202Egnp.sh", "\uFFFDgnp.sh"],
    ["\u001B[31mred", "\uFFFD[31mred"],
    ["ssh.service", "ssh.service"],
  ])("%j is a process's, and only ever a process's", async (name, told) => {
    const m = makeMachine();
    holding(m, [
      INIT,
      {
        name,
        pid: 30,
        namespace: "machine",
        sockets: [{ local: `${MACHINE} 50001`, remote: "198.51.100.1 443" }],
      },
    ]);

    const { seen } = await looking(m);

    expect(seen.map(({ of }) => of)).toEqual([{ kind: "process", name: told }]);
  });

  test("a process in a project's container calling itself sshd is still the project's", async () => {
    const m = makeMachine();
    holding(m, [
      INIT,
      {
        pid: 400,
        namespace: "web",
        name: "sshd",
        cgroup: inService("ssh.service"),
        sockets: [{ local: `${WEB} 41002`, remote: "198.51.100.9 443" }],
      },
    ]);
    containing(m, { "devbox-web-3": 400 });

    expect(linesOf(await looking(m))).toEqual([
      "project web out 198.51.100.9 443 x1",
    ]);
  });

  test("a container whose name only holds one of devbox's is not devbox's", async () => {
    const m = makeMachine();
    holding(m, [
      INIT,
      {
        pid: 400,
        namespace: "other",
        name: "node",
        sockets: [{ local: "100.64.0.33 41002", remote: "198.51.100.9 443" }],
      },
    ]);
    containing(m, { "my-devbox-web-3": 400 });

    expect(linesOf(await looking(m))).toEqual([
      "process node out 198.51.100.9 443 x1",
    ]);
  });
});

describe("a visitor's address", () => {
  const RELAY: FakeHolder = {
    pid: 60,
    namespace: "machine",
    name: "docker-proxy",
    cgroup: inService("docker.service"),
    sockets: [{ local: "2001:db8::5 443", remote: "2001:db8::77 50000" }],
  };

  test("that comes in through docker's relay is counted for the proxy", async () => {
    const m = makeMachine();
    holding(m, [
      INIT,
      RELAY,
      {
        pid: 300,
        namespace: "proxy",
        name: "caddy",
        sockets: [{ local: ":: 443" }],
      },
    ]);
    containing(m, { "devbox-proxy": 300 });

    expect(linesOf(await looking(m))).toEqual([
      "proxy devbox-proxy in 1 visitors 443 x1",
    ]);
  });

  test("is not told while docker does not answer, though nobody knows yet which namespace is the proxy's", async () => {
    const m = makeMachine();
    holding(m, [...SITE, RELAY]);
    containing(m, SITE_CONTAINERS).answers = false;

    const look = await looking(m, 2);

    expect(look.unread.toSorted()).toEqual(["containers", "docker"]);
    expect(JSON.stringify(look)).not.toMatch(/203\.0\.113|2001:db8::77/u);
  });

  test("is not told while the proxy starts and docker does not say which process it is", async () => {
    const m = makeMachine();
    holding(m, SITE);
    containing(m, { ...SITE_CONTAINERS, "devbox-proxy": 0 });

    expect(linesOf(await looking(m))).toContain(
      "process caddy in 2 visitors 443 x3"
    );
  });

  test("is not told at a site the machine's own nginx serves, nor is a private one there", async () => {
    const m = makeMachine();

    holding(m, [
      INIT,
      {
        pid: 70,
        namespace: "machine",
        name: "nginx",
        cgroup: inService("nginx.service"),
        sockets: [
          { local: "0.0.0.0 80" },
          { local: "0.0.0.0 443" },
          { local: `${MACHINE} 80`, remote: "203.0.113.7 50000" },
          { local: `${MACHINE} 443`, remote: "203.0.113.7 50001" },
          { local: `${MACHINE} 443`, remote: "2001:db8::77 50002" },
          { local: `${MACHINE} 443`, remote: "100.64.0.40 50003" },
        ],
      },
    ]);

    expect(linesOf(await looking(m))).toEqual([
      "service nginx.service in 1 visitors 80 x1",
      "service nginx.service in 3 visitors 443 x3",
    ]);
  });

  test("is not told at a stranger's container whose port docker moved, and a private one there is", async () => {
    const m = makeMachine();

    holding(m, [
      INIT,
      {
        pid: 700,
        namespace: "stranger",
        name: "caddy",
        sockets: [
          { local: ":: 8080" },
          {
            local: "100.64.0.33 8080",
            remote: "203.0.113.7 50000",
            mapped: true,
          },
          { local: "2001:db8::33 8080", remote: "2001:db8::77 50001" },
          { local: "100.64.0.33 8080", remote: "100.64.0.40 50002" },
          { local: "100.64.0.33 41000", remote: "198.51.100.9 443" },
        ],
      },
    ]);

    containing(m, { stranger: 700 });

    expect(linesOf(await looking(m))).toEqual([
      "process caddy in 100.64.0.40 8080 x1",
      "process caddy in 2 visitors 8080 x2",
      "process caddy out 198.51.100.9 443 x1",
    ]);
  });

  test("is not told by docker's relay to a container at another port", async () => {
    const m = makeMachine();

    holding(m, [
      INIT,
      {
        ...RELAY,
        sockets: [
          { local: ":: 8443" },
          { local: "2001:db8::5 8443", remote: "2001:db8::77 50000" },
        ],
      },
    ]);

    expect(linesOf(await looking(m))).toEqual([
      "service docker.service in 1 visitors 8443 x1",
    ]);
  });

  test("is not told as where a container connects to, once it stopped listening to end what is open", async () => {
    const m = makeMachine();

    holding(m, [
      INIT,
      {
        pid: 400,
        namespace: "web",
        sockets: [{ local: `${WEB} 3000`, remote: "203.0.113.7 50000" }],
      },
    ]);

    containing(m, { "devbox-web-3": 400 });

    expect(linesOf(await looking(m))).toEqual([
      "project web in 1 visitors 3000 x1",
    ]);
  });

  test("is told at any other port of the machine, as ssh's is", async () => {
    const m = makeMachine();

    holding(m, [
      INIT,
      {
        pid: 20,
        namespace: "machine",
        name: "sshd",
        cgroup: inService("ssh.service"),
        sockets: [
          { local: ":: 22" },
          { local: `${MACHINE} 22`, remote: "203.0.113.7 50000", mapped: true },
          { local: "2001:db8::5 22", remote: "2001:db8::77 50001" },
        ],
      },
    ]);

    expect(linesOf(await looking(m))).toEqual([
      "service ssh.service in 2001:db8::77 22 x1",
      "service ssh.service in 203.0.113.7 22 x1",
    ]);
  });
});

describe("an address on the internet", () => {
  test.each([
    [9, 255, true],
    [10, 0, false],
    [10, 255, false],
    [11, 0, true],
    [100, 63, true],
    [100, 64, false],
    [100, 127, false],
    [100, 128, true],
    [127, 1, false],
    [169, 253, true],
    [169, 254, false],
    [172, 15, true],
    [172, 16, false],
    [172, 31, false],
    [172, 32, true],
    [192, 167, true],
    [192, 168, false],
    [203, 0, true],
  ])("%d.%d is one: %p, written as IPv4 or as IPv6", (one, two, told) => {
    const hex = [7, 0, two, one]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();

    const written = [hex, `0000000000000000FFFF0000${hex}`].map(addressOf);

    expect(written.map((address) => isPublic(address ?? ""))).toEqual([
      told,
      told,
    ]);
  });

  test.each([
    ["::1", false],
    ["::2", true],
    ["fbff::1", true],
    ["fc00::1", false],
    ["fdff::1", false],
    ["fe7f::1", true],
    ["fe80::1", false],
    ["febf::1", false],
    ["fec0::1", true],
    ["2001:db8::1", true],
    ["fc::1", true],
  ])("%s is one: %p", (address, told) => {
    expect(isPublic(address)).toBe(told);
  });
});

const refused = (method: string, file: string) =>
  Effect.fail(
    PlatformError.systemError({
      method,
      _tag: "PermissionDenied",
      module: "FileSystem",
      pathOrDescriptor: file,
    })
  );

const OTHERS = /\/proc\/(?:1|50)\/(?:fd|ns)/u;

const notRoot = () =>
  Effect.provideServiceEffect(
    connectionsReader(),
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      readLink: (file: string) =>
        OTHERS.test(file) ? refused("readLink", file) : fs.readLink(file),
      readDirectory: (file: string) =>
        OTHERS.test(file)
          ? refused("readDirectory", file)
          : fs.readDirectory(file),
    }))
  );

const goingAt = (m: FakeMachine, file: string, go: () => void) =>
  Effect.provideServiceEffect(
    connectionsReader(),
    FileSystem.FileSystem,
    Effect.map(FileSystem.FileSystem, (fs) => ({
      ...fs,
      open: (...asked: Parameters<typeof fs.open>) =>
        Effect.tap(fs.open(...asked), () =>
          Effect.sync(() => {
            if (asked[0] === path.join(m.base, file)) {
              go();
            }
          })
        ),
    }))
  );

describe("a machine that tells less", () => {
  test("without docker and without ss tells its own connections, and says nothing is missing", async () => {
    const m = makeMachine();
    holding(m, [
      INIT,
      {
        pid: 30,
        namespace: "machine",
        sockets: [{ local: `${MACHINE} 50001`, remote: "198.51.100.1 443" }],
      },
    ]);

    const look = await looking(m);

    expect(linesOf(look)).toEqual(["process app out 198.51.100.1 443 x1"]);
    expect(look.unread).toEqual([]);
    expect(m.calls).toEqual([]);
  });

  test("without /proc says it could not read the machine", async () => {
    const m = makeMachine();
    rmSync(path.join(m.base, "proc"), { force: true, recursive: true });

    expect(await looking(m)).toEqual({
      cut: false,
      seen: [],
      unread: ["machine"],
    });
  });

  test("not as root tells whose sockets it may see, and one it may not with no holder from the second look", async () => {
    const m = makeMachine();
    holding(m, [
      INIT,
      {
        pid: m.pid,
        namespace: "machine",
        name: "mine",
        sockets: [{ local: `${MACHINE} 50001`, remote: "198.51.100.1 443" }],
      },
      {
        pid: 50,
        namespace: "machine",
        name: "theirs",
        sockets: [{ local: `${MACHINE} 50002`, remote: "198.51.100.2 443" }],
      },
    ]);

    const first = await runWith(m, notRoot());

    expect(linesOf(first.value)).toEqual([
      "process mine out 198.51.100.1 443 x1",
    ]);

    const reader = notRoot();
    const { value } = await runWith(m, Effect.andThen(reader, reader));

    expect(linesOf(value)).toEqual([
      "nobody out 198.51.100.2 443 x1",
      "process mine out 198.51.100.1 443 x1",
    ]);
    expect(value.unread).toEqual(["containers"]);
  });

  test("while docker does not answer keeps the names it knew, and leaves out a container it never placed", async () => {
    const m = makeMachine();
    holding(m, SITE);
    const docker = containing(m, SITE_CONTAINERS);
    const look = readerOn(m);
    expect(linesOf(await look())).toEqual(SITE_LINES);

    docker.answers = false;
    holding(m, [
      ...SITE,
      {
        pid: 600,
        namespace: "new",
        name: "node",
        sockets: [{ local: "100.64.0.29 41000", remote: "198.51.100.77 443" }],
      },
    ]);

    const without = await look();

    expect(linesOf(without)).toEqual(SITE_LINES);
    expect(without.unread.toSorted()).toEqual(["containers", "docker"]);
  });
});

describe("a namespace that goes away while it is read", () => {
  test("is left out, and the others are told", async () => {
    const m = makeMachine();
    holding(m, SITE);
    containing(m, SITE_CONTAINERS);

    const { value } = await runWith(
      m,
      goingAt(m, "proc/400/net/tcp", () => {
        rmSync(path.join(m.base, "proc/400"), { recursive: true });
      })
    );

    expect(linesOf(value)).toEqual([
      "database main in 100.64.0.23 5432 x2",
      "proxy devbox-proxy in 2 visitors 443 x3",
      "proxy devbox-proxy out 100.64.0.23 3000 x1",
      "proxy devbox-proxy out 198.51.100.40 443 x1",
    ]);
  });

  test("and whose process number another container took is not told as the first one's", async () => {
    const m = makeMachine();
    holding(m, SITE);
    containing(m, SITE_CONTAINERS);

    const { value } = await runWith(
      m,
      goingAt(m, "proc/400/net/tcp", () => {
        holding(
          m,
          SITE.map((each) =>
            each.pid === 400 ? { ...each, namespace: "later" } : each
          )
        );
      })
    );

    expect(linesOf(value).join("\n")).not.toContain("project web");
  });

  test("is read through another of its processes where one is still there", async () => {
    const m = makeMachine();
    holding(m, [...SITE, { pid: 401, namespace: "web", name: "worker" }]);
    containing(m, SITE_CONTAINERS);

    const { value } = await runWith(
      m,
      goingAt(m, "proc/400/net/tcp", () => {
        rmSync(path.join(m.base, "proc/400"), { recursive: true });
      })
    );

    expect(linesOf(value)).toEqual(SITE_LINES);
  });
});

describe("a container that opens 100,000 sockets", () => {
  const m = makeMachine();
  let look: Look = lookOf();

  beforeAll(() => {
    holding(m, SITE);
    containing(m, SITE_CONTAINERS);
    crowding(m, "proc/400/net/tcp", 100_000);
  });

  beforeAll(async () => {
    look = await looking(m);
  });

  test("is read for half of the most a look reads, and hides nobody else's", () => {
    expect(look.cut).toBe(true);
    expect(look.seen.length - LINKS.length).toBeGreaterThan(
      MOST_SOCKETS * 0.45
    );
    expect(look.seen.length - LINKS.length).toBeLessThanOrEqual(
      MOST_SOCKETS / 2
    );
    expect(linesOf(look).filter(isLink)).toEqual(LINKS);
  });

  test("leaves room for the others in memory and in the answer, which fits a frame and says it is cut", () => {
    const memory = remembering(null, { ...look, cut: false }, 0);
    const told = toldOf(memory, { steady: 0, wall: Date.now() });
    const body = JSON.stringify(packed(told));

    expect(memory.entries).toHaveLength(MOST_REMEMBERED);
    expect(told.cut).toBe(true);

    expect(linesOf({ ...look, seen: told.connections }).filter(isLink)).toEqual(
      LINKS
    );

    expect(
      JSON.stringify({ id: "d-1", status: 200, body }).length
    ).toBeLessThanOrEqual(MAX_FRAME_BYTES);
  });
});

describe("an address of /proc/net/tcp6", () => {
  test.each([
    ["00000000000000000000000000000000", "::"],
    ["00000000000000000000000001000000", "::1"],
    ["0000000000000000FFFF00000A0200C0", "192.0.2.10"],
    ["B80D0120000000000000000001000000", "2001:db8::1"],
    ["B80D0120010000000000000001000000", "2001:db8:0:1::1"],
    ["B80D0120000001000100000001000000", "2001:db8:1::1:0:1"],
    ["B80D0120010000000100000001000000", "2001:db8:0:1:0:1:0:1"],
    ["000080FE000000000000000001000000", "fe80::1"],
    ["0A0200C0", "192.0.2.10"],
    ["0A0200", null],
  ])("%s is %s", (hex, address) => {
    expect(addressOf(hex)).toBe(address);
  });
});

const tellAt = (memory: Memory, steady: number, wall = steady) =>
  toldOf(memory, { steady, wall });

describe("a day of memory", () => {
  test("holds a connection that closed for 24 hours, and then no more", () => {
    const opened = remembering(null, lookOf(seenOf("web", "198.51.100.1")), 0);
    const closed = remembering(opened, lookOf(), 60_000);

    expect(tellAt(closed, 60_000).connections).toMatchObject([
      { open: 0, lastSeen: new Date(0).toISOString() },
    ]);
    expect(tellAt(closed, REMEMBERED_MS).connections).toHaveLength(1);
    expect(tellAt(closed, REMEMBERED_MS + 1).connections).toEqual([]);
    expect(remembering(closed, lookOf(), REMEMBERED_MS + 1).entries).toEqual(
      []
    );
  });

  test("tells how long ago it saw each, whatever anybody set the clock to", () => {
    const wall = Date.parse("2026-12-28T10:00:00.000Z");
    const opened = remembering(null, lookOf(seenOf("web", "198.51.100.1")), 0);
    const told = tellAt(remembering(opened, lookOf(), 60_000), 60_000, wall);

    expect(told).toMatchObject({
      at: "2026-12-28T10:00:00.000Z",
      since: "2026-12-28T09:59:00.000Z",
      connections: [{ lastSeen: "2026-12-28T09:59:00.000Z" }],
    });
  });

  test("full of open ones keeps some of every holder, and says for a day that it is cut", () => {
    const crowd = Array.from({ length: 3000 }, (_, i) =>
      seenOf("web", `198.18.${Math.floor(i / 250)}.${i % 250}`)
    );

    const full = remembering(
      null,
      lookOf(...crowd, seenOf("shop", "198.51.100.1")),
      0
    );

    const later = remembering(full, lookOf(), 60_000);

    expect(full.entries).toHaveLength(MOST_REMEMBERED);
    expect(full.entries.some(({ of }) => of?.name === "shop")).toBe(true);
    expect(tellAt(later, 60_000).cut).toBe(true);
    expect(tellAt(later, REMEMBERED_MS + 1).cut).toBe(false);
  });

  test("keeps the ones open now before any that closed", () => {
    const old = Array.from({ length: MOST_REMEMBERED }, (_, i) =>
      seenOf(`p${i}`, "198.51.100.1")
    );

    const open = Array.from({ length: 10 }, (_, i) =>
      seenOf(`q${i}`, "198.51.100.2")
    );

    const memory = remembering(
      remembering(null, lookOf(...old), 0),
      lookOf(...open),
      1
    );

    expect(memory.entries.filter((each) => each.open > 0)).toHaveLength(10);
    expect(memory.entries).toHaveLength(MOST_REMEMBERED);
  });
});

describe("what goes over the wire", () => {
  const TOLD: Connections = {
    since: "2026-12-28T09:00:00.000Z",
    at: "2026-12-28T10:00:00.000Z",
    cut: false,
    unread: ["docker"],
    connections: [
      {
        direction: "out",
        of: { kind: "project", name: "web" },
        peer: { here: { kind: "database", name: "main" } },
        port: 5432,
        open: 2,
        lastSeen: "2026-12-28T10:00:00.000Z",
      },
      {
        direction: "in",
        of: { kind: "proxy", name: "devbox-proxy" },
        peer: { visitors: 12 },
        port: 443,
        open: 0,
        lastSeen: "2026-12-28T09:30:00.000Z",
      },
      {
        direction: "out",
        of: null,
        peer: { address: "2001:db8::9" },
        port: 443,
        open: 1,
        lastSeen: "2026-12-28T10:00:00.000Z",
      },
    ],
  };

  test("comes out as it went in", () => {
    expect(unpacked(packed(TOLD))).toEqual(Option.some(TOLD));
  });

  test("is nothing where it names a holder it does not hold", () => {
    expect(unpacked({ ...packed(TOLD), holders: [] })).toEqual(Option.none());
  });
});
