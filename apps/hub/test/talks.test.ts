import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import { TELLS_SINCE, untoldOf } from "@/lib/connections";
import type { Connections, Holder } from "@/lib/connections";
import {
  gapsOf,
  groupsOf,
  noneText,
  portsOf,
  rowsOf,
  seenText,
} from "@/lib/talk-words";
import { tailnetText, talksOf, whereIs } from "@/lib/talks";
import type { Talk } from "@/lib/talks";

import { seeded } from "../../../packages/cli/test/search/search";
import {
  connection,
  holder,
  teller,
  telling,
  v4,
  v6,
} from "./support/connections";
import { shuffled } from "./support/fleet";

const SEEDS = Array.from({ length: 200 }, (_, seed) => seed);
const HOUR = 60 * 60 * 1000;

const NAMES = ["edge-7", "edge-8", "lab 1", "__proto__"] as const;
const PORTS = [22, 443, 5432] as const;

const HOLDERS = [
  holder("project", "shop"),
  holder("database", "shop-db"),
  holder("proxy", "devbox-proxy"),
  holder("service", "ssh.service"),
  holder("process", "a b"),
  holder("process", "constructor"),
] as const;

const ipOf = (name: (typeof NAMES)[number]) =>
  v4(100, 64, 0, 1 + NAMES.indexOf(name));

const TAILNET = tailnetText(NAMES.map((name) => teller(name, ipOf(name))));

type Random = ReturnType<typeof seeded>;

interface Link {
  readonly from: (typeof NAMES)[number];
  readonly port: number;
  readonly to: (typeof NAMES)[number];
  readonly who: Holder;
  readonly whom: Holder;
}

type Json = z.infer<ReturnType<typeof z.json>>;

const keyOf = (value: Json) => JSON.stringify(value);

const unique = <T>(values: readonly T[], key: (value: T) => string) => [
  ...new Map(values.map((value) => [key(value), value])).values(),
];

const worldIn = (random: Random) => {
  const links = unique(
    Array.from(
      { length: random.int(30) },
      () =>
        ({
          from: random.pick(NAMES),
          port: random.pick(PORTS),
          to: random.pick(NAMES),
          who: random.pick(HOLDERS),
          whom: random.pick(HOLDERS),
        }) satisfies Link
    ).filter(({ from, to }) => from !== to),
    keyOf
  );

  const told = new Map(
    NAMES.flatMap((name) => {
      if (random.chance(0.3)) {
        return [];
      }

      const outs = links
        .filter(({ from }) => from === name)
        .map(({ port, to, who }) =>
          connection("out", who, { address: ipOf(to) }, port)
        );

      const ins = links
        .filter(({ to }) => to === name)
        .map(({ from, port, whom }) =>
          connection("in", whom, { address: ipOf(from) }, port)
        );

      const lines = unique([...outs, ...ins], ({ direction, of, peer, port }) =>
        keyOf([direction, of, peer, port])
      );

      return [[name, telling(shuffled(random, lines))] as const];
    })
  );

  return { links, told };
};

const machinesIn = ({ from, to }: Talk) =>
  [from, to].map((end) => (end.kind === "machine" ? end.machine : null));

const outsOf = (by: ReadonlyMap<string, Connections>) =>
  rowsOf(talksOf(by, TAILNET), "edge-7", null).flatMap(({ id, way }) =>
    way === "out" ? [id] : []
  );

const byId = (talks: readonly Talk[]) =>
  talks.toSorted((a, b) => (a.id < b.id ? -1 : 1));

describe("what machines tell of each other", () => {
  test("has each link once, whoever of the two told of it", () => {
    for (const seed of SEEDS) {
      const { links, told } = worldIn(seeded(seed));
      const talks = talksOf(told, TAILNET);

      const pairs = new Set(
        links
          .filter(({ from, to }) => told.has(from) || told.has(to))
          .map(({ from, port, to }) => keyOf([from, to, port]))
      );

      expect(
        new Set(talks.map((each) => keyOf([...machinesIn(each), each.port])))
      ).toEqual(pairs);

      for (const pair of pairs) {
        const within = links.filter(
          ({ from, port, to }) => keyOf([from, to, port]) === pair
        );

        const [first] = within;
        const callers = new Set(within.map(({ who }) => keyOf(who))).size;
        const takers = new Set(within.map(({ whom }) => keyOf(whom))).size;

        expect(
          talks.filter(
            (each) => keyOf([...machinesIn(each), each.port]) === pair
          )
        ).toHaveLength(
          first !== undefined && told.has(first.from) ? callers : takers
        );
      }
    }
  });

  test("is the same in whatever order they told it", () => {
    for (const seed of SEEDS) {
      const random = seeded(seed);
      const { told } = worldIn(random);

      const other = new Map(
        shuffled(random, [...told]).map(([name, said]) => [
          name,
          { ...said, connections: shuffled(random, said.connections) },
        ])
      );

      expect(byId(talksOf(other, TAILNET))).toEqual(
        byId(talksOf(told, TAILNET))
      );
    }
  });

  test("stays where it is when the machine at the other end tells of it too", () => {
    const tellings = SEEDS.flatMap((seed) => {
      const { told } = worldIn(seeded(seed));
      const said = told.get("edge-7");

      return said === undefined ? [] : [{ said, told }];
    });

    expect(tellings.length).toBeGreaterThan(100);

    for (const { said, told } of tellings) {
      expect(outsOf(told)).toEqual(outsOf(new Map([["edge-7", said]])));
    }
  });

  test("reads the same from the one end as from the other", () => {
    for (const seed of SEEDS) {
      const talks = talksOf(worldIn(seeded(seed)).told, TAILNET);

      for (const a of NAMES) {
        for (const b of NAMES.filter((name) => name !== a)) {
          const idsOf = (own: string, other: string) =>
            rowsOf(talks, own, null)
              .filter(
                ({ other: end }) =>
                  end.kind === "machine" && end.machine === other
              )
              .map(({ id }) => id)
              .toSorted();

          expect(idsOf(a, b)).toEqual(idsOf(b, a));
        }
      }
    }
  });

  test("takes who connected from the one and who took it from the other", () => {
    const told = new Map([
      [
        "edge-7",
        telling([
          connection("out", HOLDERS[0], { address: ipOf("edge-8") }, 5432, {
            agoMs: HOUR,
          }),
        ]),
      ],
      [
        "edge-8",
        telling([
          connection("in", HOLDERS[1], { address: ipOf("edge-7") }, 5432, {
            open: 3,
          }),
        ]),
      ],
    ]);

    expect(talksOf(told, TAILNET)).toMatchObject([
      {
        agoMs: 0,
        from: { holders: [HOLDERS[0]], machine: "edge-7" },
        open: 3,
        port: 5432,
        to: { holders: [HOLDERS[1]], machine: "edge-8" },
      },
    ]);
  });

  test("leaves an address no machine has as the address, and visitors as a number", () => {
    const talks = talksOf(
      new Map([
        [
          "edge-7",
          telling([
            connection("in", HOLDERS[2], { visitors: 12 }, 443),
            connection("in", HOLDERS[3], { address: v4(10, 20, 0, 4) }, 22),
            connection("out", null, { address: v4(203, 0, 113, 9) }, 443),
          ]),
        ],
      ]),
      TAILNET
    );

    expect(talks.map(({ from }) => from)).toEqual([
      { count: 12, kind: "visitors" },
      { address: v4(10, 20, 0, 4), kind: "address", where: "private" },
      { holders: [], kind: "machine", machine: "edge-7" },
    ]);
    expect(talks.at(-1)?.to).toEqual({
      address: v4(203, 0, 113, 9),
      kind: "address",
      where: "internet",
    });
  });
});

const wideIn = (random: Random) =>
  Array.from({ length: random.int(40) }, () =>
    connection(
      random.chance(0.5) ? "in" : "out",
      random.chance(0.1) ? null : random.pick(HOLDERS),
      random.pick([
        { address: ipOf(random.pick(NAMES)) },
        { address: v4(10, 0, 0, random.int(5)) },
        { address: v4(203, 0, 113, random.int(5)) },
        { here: random.pick(HOLDERS) },
        { visitors: random.int(5) },
      ]),
      random.pick(PORTS),
      { agoMs: random.chance(0.5) ? 0 : HOUR }
    )
  );

describe("the talks of one machine", () => {
  test("each stand under one end, and none is lost", () => {
    for (const seed of SEEDS) {
      const said = telling(wideIn(seeded(seed)));
      const talks = talksOf(new Map([["edge-7", said]]), TAILNET);
      const rows = rowsOf(talks, "edge-7", null);
      const groups = groupsOf("edge-7", rows);

      expect(rows).toHaveLength(talks.length);
      expect(
        groups
          .flatMap((group) => group.rows)
          .map(({ id }) => id)
          .toSorted()
      ).toEqual(rows.map(({ id }) => id).toSorted());
      expect(new Set(groups.map(({ key }) => key)).size).toBe(groups.length);

      for (const { addresses, isOpen, rows: own } of groups) {
        expect(own.length).toBeGreaterThan(0);
        expect(isOpen).toBe(own.some(({ open }) => open > 0));
        expect(addresses ?? 0).toBeLessThanOrEqual(own.length);
        expect(
          new Set([...portsOf(own, true), ...portsOf(own, false)])
        ).toEqual(new Set(own.map(({ port }) => port)));
      }
    }
  });

  test("count many addresses of one kind as one, and tell the kinds apart", () => {
    const talks = talksOf(
      new Map([
        [
          "edge-7",
          telling([
            ...[1, 2, 3].map((last) =>
              connection("out", null, { address: v4(203, 0, 113, last) }, 443)
            ),
            connection("out", null, { address: v4(203, 0, 113, 1) }, 22),
            connection("in", null, { address: v4(10, 0, 0, 1) }, 22),
            connection("in", null, { address: ipOf("edge-8") }, 22),
            connection("out", HOLDERS[0], { here: HOLDERS[1] }, 5432),
            connection("in", HOLDERS[2], { visitors: 1 }, 443),
          ]),
        ],
      ]),
      TAILNET
    );

    expect(
      groupsOf("edge-7", rowsOf(talks, "edge-7", null)).map(
        ({ addresses, label }) => [label, addresses]
      )
    ).toEqual([
      ["edge-8", null],
      ["Itself", null],
      ["Private network", 1],
      ["Internet", 3],
      ["1 visitor", null],
    ]);
  });
});

const SAID = { at: "2026-12-02T10:00:00Z", cut: false, unread: [] };
const DAY_BEFORE = "2026-12-01T10:00:00Z";
const HOUR_BEFORE = "2026-12-02T09:00:00Z";

describe("what a machine could not tell", () => {
  test.each([
    [{ ...SAID, since: DAY_BEFORE }, null],
    [
      { ...SAID, since: HOUR_BEFORE },
      "edge-7 began to look 1h ago and knows of none before.",
    ],
    [
      {
        ...SAID,
        cut: true,
        since: HOUR_BEFORE,
        unread: ["containers", "docker"],
      },
      "edge-7 began to look 1h ago and knows of none before, left some out for the space they take and could not read the connections of some containers and which container is whose.",
    ],
    [
      { ...SAID, since: DAY_BEFORE, unread: ["one", "two"] },
      "edge-7 could not read all of them.",
    ],
  ])("is in words", (said, words) => {
    expect(gapsOf("edge-7", said)).toBe(words);
  });

  test("is not taken for a machine that talks to nothing", () => {
    expect(noneText("edge-7", { ...SAID, since: DAY_BEFORE })).toBe(
      "edge-7 has seen none in the last day."
    );
    expect(noneText("edge-7", { ...SAID, since: HOUR_BEFORE })).toBe(
      "edge-7 has seen none since it began to look 1h ago."
    );
    expect(
      noneText("edge-7", { ...SAID, since: DAY_BEFORE, unread: ["machine"] })
    ).toBe("It could not read its connections.");
  });

  test("a talk is open, or was seen some time ago", () => {
    expect(seenText({ agoMs: 0, open: 1204 })).toBe("1,204 open");
    expect(seenText({ agoMs: 3 * HOUR, open: 0 })).toBe("3h ago");
  });
});

describe("a machine the hub does not ask", () => {
  test.each([
    ["0.2.0", [], "too-old"],
    ["0.2.0", ["journal"], "too-old"],
    [TELLS_SINCE, [], "not-allowed"],
    ["1.0.0", ["journal"], "not-allowed"],
    ["dev", [], "not-allowed"],
    ["0.2.0", ["connections"], null],
    [TELLS_SINCE, ["connections"], null],
  ] as const)("runs devboxd %s and allows %j: %p", (version, ops, why) => {
    expect(
      untoldOf(teller("edge-7", ipOf("edge-7"), { ops, version }))?.why ?? null
    ).toBe(why);
  });
});

const EDGES = [
  ...[0, 9, 10, 11, 99, 100, 101, 126, 127, 128, 169, 172, 192, 203].flatMap(
    (one) =>
      [0, 15, 16, 31, 32, 63, 64, 127, 128, 167, 168, 169, 253, 254, 255].map(
        (two) => v4(one, two, 0, 1)
      )
  ),
  "::1",
  "::",
  v6("", "2"),
  v6("1", "1"),
  v6("fc00", "1"),
  v6("fd7a:115c:a1e0", "1"),
  v6("fdff", ""),
  v6("fe00", "1"),
  v6("fe7f", "1"),
  v6("fe80", "1"),
  v6("febf", "1"),
  v6("fec0", "1"),
  v6("2001:db8", "1"),
  v6("fc", "1"),
  v6("fd", "1"),
];

let publics: readonly boolean[] = [];

beforeAll(async () => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "hub-side", "where.ts")],
    { stdin: Response.json(EDGES) }
  );

  publics = z.array(z.boolean()).parse(await new Response(ran.stdout).json());
});

describe("where an address stands", () => {
  test("is what devboxd holds it for", () => {
    expect(publics).toHaveLength(EDGES.length);
    expect(
      EDGES.filter(
        (address, at) => (whereIs(address) === "internet") !== publics[at]
      )
    ).toEqual([]);
  });
});
