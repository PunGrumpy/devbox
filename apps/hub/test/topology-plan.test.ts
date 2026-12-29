import { describe, expect, test } from "bun:test";

import type { Fleet } from "@/lib/topology";
import { machineIdOf } from "@/lib/topology-links";
import { unseenIn } from "@/lib/topology-lit";
import { keyOf } from "@/lib/topology-plan";
import type { Plan } from "@/lib/topology-plan";
import { placeFor, roomFor } from "@/lib/topology-room";
import { allWires } from "@/lib/topology-scene";
import { guessed } from "@/lib/topology-text";

import {
  foundBy,
  seeded,
  seedsFrom,
} from "../../../packages/cli/test/search/search";
import { shaken, topology } from "./search/topology";
import { project } from "./support/projects";
import { faultsOf } from "./support/topology-faults";
import { mapOf, pickedOn } from "./support/topology-maps";
import { wideFleetIn } from "./support/wide-fleet";
import {
  LAPTOP_TO_SSH,
  server,
  service,
  socket,
  SSH,
  YOURS,
} from "./support/yours";

const withTile = (
  plan: Plan,
  id: string,
  over: Partial<{ centre: number; top: number }>
) => {
  const tile = plan.layout.tiles.get(id);

  return tile === undefined
    ? plan
    : {
        ...plan,
        layout: {
          ...plan.layout,
          tiles: new Map([
            ...plan.layout.tiles,
            [id, { ...tile, ...over }] as const,
          ]),
        },
      };
};

const placesOf = ({ layout: { boxes, tiles } }: Plan) => ({
  boxes: boxes.map(({ height, id, width, x, y }) => [id, x, y, width, height]),
  tiles: [...tiles.values()].map(({ centre, id, top }) => [id, centre, top]),
});

describe("the map of any fleet", () => {
  test.each([...seedsFrom(12), 97, 265, 640])(
    "keeps its rules, whatever a person does with it and whatever the hub says next (seed %i)",
    async (seed) => {
      expect(await foundBy(topology, [seed])).toEqual([]);
    }
  );

  test("is the same for a poll that only moved a number", () => {
    const moved = {
      ...YOURS,
      machines: YOURS.machines.map((each) => ({ ...each, latencyMs: 41 })),
    };

    expect(keyOf(mapOf(moved).ask)).toBe(mapOf(YOURS).plan.key);
  });
});

const faults = (broken: Plan) => faultsOf(broken, guessed).join("\n");

const columnsBut = ({ layout }: Plan, gone: string) =>
  layout.boxes.flatMap(({ id, kind, x }) =>
    kind === "block" && id !== gone ? [{ id, x }] : []
  );

describe("what tells a broken map", () => {
  const { plan } = mapOf(YOURS);
  const [first = "", second = ""] = [...plan.layout.tiles.keys()].slice(-2);
  const [route] = plan.routes.values();

  test("finds nothing on a whole one", () => {
    expect(faults(plan)).toBe("");
  });

  test("sees a name that lies on another", () => {
    const at = plan.layout.tiles.get(second);

    expect(
      faults(withTile(plan, first, { centre: at?.centre, top: at?.top }))
    ).toContain(`the words of ${first} lies on the words of ${second}`);
  });

  test("sees a thing out of its box", () => {
    expect(faults(withTile(plan, first, { top: 0 }))).toContain(
      `${first} stands out of`
    );
  });

  test("sees a line through an icon, one that is slanted and one that nobody told of", () => {
    if (route === undefined) {
      throw new Error("the map has a line");
    }

    const tile = plan.layout.tiles.get(first);
    const [from = [0, 0], to = [0, 0]] = [route.points[0], route.points.at(-1)];
    const y = (tile?.top ?? 0) + 10;

    const through = {
      ...route,
      points: [from, [from[0], y], [to[0], y], to] as const,
    };

    const withRoute = (points: typeof route.points) =>
      faults({
        ...plan,
        routes: new Map([...plan.routes, [route.id, { ...route, points }]]),
      });

    expect(withRoute(through.points)).toContain(
      `line ${route.id} runs through the icon`
    );
    expect(withRoute([from, [to[0] + 40, y]])).toContain(
      `line ${route.id} is not at right angles`
    );
    expect(faults({ ...plan, routes: new Map() })).toContain(
      `line ${route.id} is not drawn and nothing says so`
    );
  });

  test("sees two lines on each other", () => {
    if (route === undefined) {
      throw new Error("the map has a line");
    }

    const other = { ...route, from: "elsewhere", id: "other", to: "nowhere" };

    expect(
      faults({ ...plan, routes: new Map([...plan.routes, ["other", other]]) })
    ).toContain("lie on each other");
  });
});

const EDGE = {
  machines: [
    server("edge-7", {
      ports: [
        socket("caddy", 443),
        socket("sshd", 22),
        socket("redis", 6379, "127.0.0.1"),
        socket("web", 8080),
      ],
      services: [SSH, service("web.service", [8080])],
    }),
    ...YOURS.machines,
  ],
  projects: [project("shop"), project("blog"), project("wiki")],
} satisfies Fleet;

describe("what comes and goes", () => {
  test("a talk adds a line, and moves nothing", () => {
    const [before, after] = [
      mapOf(YOURS),
      mapOf(YOURS, { talks: [LAPTOP_TO_SSH] }),
    ];

    expect(placesOf(after.plan)).toEqual(placesOf(before.plan));
    expect(after.plan.routes.size).toBe(before.plan.routes.size + 1);
  });

  test("a project that leaves takes no other thing with it, and has its place back when it returns", () => {
    const before = mapOf(EDGE);

    const gone = mapOf(
      {
        ...EDGE,
        projects: EDGE.projects.filter(({ name }) => name !== "blog"),
      },
      { before: before.plan }
    );

    const back = mapOf(EDGE, { before: gone.plan });
    const left = "project/edge-7/blog";
    const stood = placesOf(before.plan).tiles.filter(([id]) => id !== left);

    expect(gone.plan.layout.tiles.has(left)).toBe(false);
    expect(
      placesOf(gone.plan).tiles.filter(([id]) =>
        stood.some((each) => each[0] === id)
      )
    ).toEqual(stood);
    expect(placesOf(back.plan)).toEqual(placesOf(before.plan));
  });

  test("a machine that leaves lets the others keep their columns", () => {
    const names = ["a", "b", "c", "d", "e", "f"];

    const fleet = (without = "") =>
      ({
        machines: names.flatMap((name) =>
          name === without
            ? []
            : [
                server(`${name}-1`, {
                  ports: [socket("sshd", 22), socket("node", 3000)],
                  services: [SSH],
                }),
              ]
        ),
        projects: [],
      }) satisfies Fleet;

    const chosen = names.map((name) => machineIdOf(`${name}-1`));
    const before = mapOf(fleet(), { chosen, width: 1000 });

    const after = mapOf(fleet("a"), {
      chosen,
      before: before.plan,
      width: 1000,
    });

    const gone = machineIdOf("a-1");

    expect(columnsBut(after.plan, gone)).toEqual(columnsBut(before.plan, gone));
  });

  test("other states move nothing, also where everything is placed again", () => {
    for (const seed of seedsFrom(20)) {
      const random = seeded(seed);
      const { fleet, talks } = wideFleetIn(random);
      const before = mapOf(fleet, { talks });

      const after = mapOf(shaken(random, fleet), {
        talks,
        before: before.plan,
        chosen: before.whole,
        heard: before.heard,
      });

      expect({ seed, ...placesOf(after.plan) }).toEqual({
        seed,
        ...placesOf(before.plan),
      });
    }
  });
});

describe("where there are more lines than lanes", () => {
  const names = Array.from({ length: 12 }, (_, at) => `m-${at + 1}`);

  const CROWD = {
    machines: names.map((name) =>
      server(name, { ports: [socket("sshd", 22)], services: [SSH] })
    ),
    projects: [],
  } satisfies Fleet;

  const talks = names.flatMap((from) =>
    names.flatMap((to) =>
      from === to
        ? []
        : [
            {
              agoMs: 0,
              from: { holders: [], kind: "machine" as const, machine: from },
              id: `${from} ${to}`,
              open: 1,
              port: 22,
              to: { holders: [], kind: "machine" as const, machine: to },
            },
          ]
    )
  );

  const map = mapOf(CROWD, {
    talks,
    chosen: names.slice(0, 6).map(machineIdOf),
    width: 360,
  });

  test("the box says how many it has no room for", () => {
    const { dropped, lines, routes } = map.plan;
    const { scene } = map.ask;
    const unseen = unseenIn(map.plan, allWires(scene));
    const lost = lines.size - routes.size + scene.more.length;

    expect(scene.more.length).toBeGreaterThan(0);
    expect([...dropped.values()].flat()).toHaveLength(lost);
    expect(unseen.values().reduce((sum, count) => sum + count, 0)).toBe(lost);
    expect(faultsOf(map.plan, guessed)).toEqual([]);
  });

  test("a pick has all of its own, or says how many it has not", () => {
    for (const name of names) {
      const picked = pickedOn(map, machineIdOf(name));

      expect(picked.faults).toEqual([]);
      expect(picked.bright.lines.length + picked.bright.unseen).toBeGreaterThan(
        names.length
      );
    }
  });
});

describe("the form of the map", () => {
  test("follows its width, and is wide before that is known", () => {
    expect([0, 366, 639, 640, 999, 1000].map(placeFor)).toEqual([
      "wide",
      "phone",
      "phone",
      "narrow",
      "narrow",
      "wide",
    ]);
  });

  test("changes its room only with a width that is worth another layout", () => {
    expect(roomFor({ height: 700, width: 1201 })).toEqual(
      roomFor({ height: 700, width: 1206 })
    );
    expect(roomFor({ height: 700, width: 1201 })).not.toEqual(
      roomFor({ height: 700, width: 1300 })
    );
  });

  test("is no wider on a phone than the phone", () => {
    for (const width of [304, 358, 398, 500]) {
      expect(mapOf(EDGE, { width }).plan.layout.width).toBeLessThanOrEqual(
        width
      );
    }
  });
});

const noteAt = (width: number) =>
  mapOf(YOURS, { width }).plan.layout.boxes.find(({ kind }) => kind === "net")
    ?.note?.text ?? null;

test("Tailscale says what it does where no line from above comes down", () => {
  expect(noteAt(1144)).toBe(
    "Each of these can reach the others while both are online."
  );
  expect(noteAt(840)).toBe("These reach each other while online.");
  expect(noteAt(304)).toBeNull();
});
