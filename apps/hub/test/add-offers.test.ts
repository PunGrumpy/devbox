import { describe, expect, test } from "bun:test";

import { fleetOf, holdsOf, listsIn, skillThing } from "@/lib/add-fleet";
import type { ToldSkills } from "@/lib/add-fleet";
import { offersOf } from "@/lib/add-offers";
import type { OfferGroup, Place } from "@/lib/add-offers";
import {
  fromWords,
  pickedWith,
  stillPicked,
  thingsOf,
  ticksIn,
} from "@/lib/add-picks";
import type { Machine } from "@/lib/machines";
import type { AgentId, ToolId } from "@/lib/recipe";
import { thingKey } from "@/lib/setups-view";

import { thing } from "../../../packages/cli/test/support/setups";
import type { Thing } from "../../../packages/machine/src/setup";
import { machine } from "./support/machine";
import { listOf, refOf, told } from "./support/skills";

const KINDS = ["agent", "app", "tool", "skill"] as const;

const skill = (text: string) => skillThing(refOf(text));

const has = (
  name: string,
  {
    skills = [],
    ...installed
  }: {
    readonly agents?: readonly AgentId[];
    readonly skills?: readonly string[];
    readonly tools?: readonly ToolId[];
  } = {}
) =>
  machine(name, {
    chosen: { agents: [], apps: [], skills: skills.map(refOf), tools: [] },
    installed: {
      agents: [...(installed.agents ?? [])],
      tools: [...(installed.tools ?? [])],
    },
  });

const NO_LISTS = new Map<string, ToldSkills | null>();

const placeOf = (
  things: readonly Thing[] = [],
  list: ToldSkills | null = null
) =>
  ({
    holds: holdsOf(things, list),
    kinds: KINDS,
    name: "desk",
    others: { behind: null, chosen: things },
  }) satisfies Place;

const from = (
  machines: readonly Machine[],
  lists: ReadonlyMap<string, ToldSkills | null> = NO_LISTS,
  over: Partial<Parameters<typeof offersOf>[0]> = {}
) =>
  offersOf({
    fleet: fleetOf(machines, lists),
    found: [],
    isAll: false,
    mise: null,
    opened: new Set(),
    picked: [],
    place: placeOf(),
    query: "",
    ...over,
  });

const said = ({ groups }: { readonly groups: readonly OfferGroup[] }) =>
  groups.flatMap(({ key, rows }) =>
    rows.map((row) => {
      if (row.kind === "more") {
        return `${key}: ${row.words}`;
      }

      return row.kind === "stays"
        ? `${key}: ${row.name}. ${row.about}`
        : `${key}: ${[row.thing.id, row.end, row.clash].filter((each) => each !== null).join(", ")}`;
    })
  );

const many = (count: number, over: Parameters<typeof told>[1] = {}) =>
  Array.from({ length: count }, (_, at) =>
    told(`skill-${String(at).padStart(3, "0")}`, over)
  );

describe("before anything is typed", () => {
  test("shows what the others have and this one lacks, of every kind, and where it is", () => {
    const machines = [
      has("laptop", { agents: ["claude", "codex"], tools: ["go"] }),
      has("studio", { agents: ["codex"], tools: ["go", "zig"] }),
      has("mini", { agents: ["codex"] }),
    ];

    const lists = new Map([
      [
        "laptop",
        listOf([
          told("knots", { source: "marlowe/kit" }),
          told("seams", { source: "fennel/craft" }),
        ]),
      ],
      ["studio", listOf([told("knots", { source: "marlowe/kit" })])],
    ]);

    const place = placeOf([
      thing("agent", "claude"),
      skill("fennel/craft@seams"),
    ]);

    const offers = from(machines, lists, { place });

    expect(said(offers)).toEqual([
      "fleet: codex, on laptop and 2 more",
      "fleet: go, on laptop and studio",
      "fleet: zig, on studio",
      "fleet: marlowe/kit@knots, on laptop and studio",
    ]);
    expect(offers.groups[0]?.count).toBe("1 agent, 2 tools and 1 skill");
  });

  test("still shows agents and tools beside 160 skills, and a button for the rest of each", () => {
    const lists = new Map([
      ["laptop", listOf(many(160, { source: "marlowe/kit" }))],
    ]);

    const machines = [
      has("laptop", {
        agents: ["codex"],
        tools: ["deno", "go", "node", "uv", "zig"],
      }),
    ];

    const rows = said(from(machines, lists));

    expect(rows).toHaveLength(1 + 3 + 1 + 8 + 1);
    expect(rows[0]).toBe("fleet: codex, on laptop");
    expect(rows[4]).toBe("fleet: Show all 5 tools");
    expect(rows.at(-1)).toBe("fleet: Show all 160 skills");
    expect(
      said(from(machines, lists, { opened: new Set(["skill"]) }))
    ).toHaveLength(1 + 3 + 1 + 160);
  });

  test("goes by the repo and not by the name, and says when the name is taken", () => {
    const lists = new Map([
      ["laptop", listOf([told("knots", { source: "marlowe/kit" })])],
    ]);

    const own = listOf([told("knots", { source: "acme/skills" })]);

    expect(
      said(from([has("laptop")], lists, { place: placeOf([], own) }))
    ).toEqual([
      "fleet: marlowe/kit@knots, on laptop, desk has another knots, from acme/skills. Only one of them can be there.",
    ]);
    expect(
      said(
        from([has("laptop")], lists, {
          place: placeOf([], listOf([told("knots")])),
        })
      )[0]
    ).toContain("desk has a knots already, and no repo is known for it.");
    expect(
      said(
        from([has("laptop")], lists, { picked: [skill("acme/skills@knots")] })
      )[0]
    ).toContain("You picked another knots, from acme/skills.");
  });

  test("says why a skill with no source stays, and gives one line where they are many", () => {
    const few = new Map([
      [
        "laptop",
        listOf([
          told("shoot-names"),
          told("runbook", { source: "https://git.example.com/a/b" }),
          told("gone", { broken: "gone" }),
        ]),
      ],
    ]);

    expect(said(from([has("laptop")], few))).toEqual([
      "fleet: shoot-names. It stays on laptop, since no repo is known for it.",
      "fleet: runbook. It stays on laptop, since devbox cannot add it from its source.",
    ]);

    const lists = new Map([
      [
        "laptop",
        listOf([...many(130), told("knots", { source: "marlowe/kit" })]),
      ],
    ]);

    expect(said(from([has("laptop")], lists))).toEqual([
      "fleet: marlowe/kit@knots, on laptop",
      "fleet: 130 more skills. They stay on laptop, since devbox knows no repo to add them from.",
    ]);
  });

  test("leaves out a skill with no source whose name is here, or that another machine can give", () => {
    const lists = new Map([
      ["laptop", listOf([told("knots"), told("seams")])],
      ["studio", listOf([told("seams", { source: "fennel/craft" })])],
    ]);

    expect(
      said(
        from([has("laptop"), has("studio")], lists, {
          place: placeOf([], listOf([told("knots")])),
        })
      )
    ).toEqual(["fleet: fennel/craft@seams, on studio"]);
  });

  test("takes what was chosen for a machine that sent no list, or cannot say where its skills are from", () => {
    const old = has("laptop", { skills: ["marlowe/kit@knots", "acme/skills"] });

    expect(said(from([old]))).toEqual([
      "fleet: marlowe/kit@knots, on laptop",
      "fleet: acme/skills, on laptop",
    ]);
    expect(
      said(
        from(
          [old],
          new Map([
            [
              "laptop",
              listOf([told("knots"), told("other")], { knowsSources: false }),
            ],
          ])
        )
      )
    ).toEqual([
      "fleet: marlowe/kit@knots, on laptop",
      "fleet: acme/skills, on laptop",
      "fleet: other. It stays on laptop, since no repo is known for it.",
    ]);
  });

  test("shows what devbox installs only once a person asks for it", () => {
    const { groups } = from([], NO_LISTS, { isAll: true });

    expect(groups.map(({ key, rows }) => [key, rows.length])).toEqual([
      ["agent", 6],
      ["app", 7],
      ["tool", 11],
    ]);
    expect(from([]).groups).toEqual([]);
  });
});

describe("what a person types", () => {
  const machines = [has("laptop", { tools: ["zig"] })];

  const lists = new Map([
    ["laptop", listOf([told("zigzag", { source: "marlowe/kit" })])],
  ]);

  const found = [
    { installs: 96_100, ref: refOf("acme/skills@zig-style") },
    { installs: 3, ref: refOf("marlowe/kit@zigzag") },
    { installs: 1, ref: refOf("fennel/craft@seams") },
  ];

  test("narrows what the others have and what devbox installs, in any order of its words", () => {
    expect(said(from(machines, lists, { query: "zig" }))).toEqual([
      "fleet: zig, on laptop",
      "fleet: marlowe/kit@zigzag, on laptop",
    ]);
    expect(said(from(machines, lists, { query: "kit zigz" }))).toEqual([
      "fleet: marlowe/kit@zigzag, on laptop",
    ]);
    expect(said(from([], NO_LISTS, { query: "compiler ZIG" }))).toEqual([
      "tool: zig",
    ]);
  });

  test("puts what skills.sh has under all that stood there, each once", () => {
    const before = said(from(machines, lists, { query: "zig" }));
    const after = said(from(machines, lists, { found, query: "zig" }));

    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.slice(before.length)).toEqual([
      "skill: acme/skills@zig-style, 96k installs",
      "skill: fennel/craft@seams, 1 install",
    ]);
  });

  test("offers a skill that is named in full with no answer", () => {
    expect(said(from([], NO_LISTS, { query: " Fennel/craft@seams " }))).toEqual(
      ["skill: Fennel/craft@seams"]
    );
  });

  test("names what is there already, and offers none of it", () => {
    const place = placeOf([
      thing("tool", "zig"),
      skill("acme/skills"),
      skill("fennel/craft@seams"),
    ]);

    const offers = from(machines, lists, { found, place, query: "zig" });

    expect(offers.already.map(thingKey)).toEqual(["tool/zig"]);
    expect(offers.alreadyFound.map(thingKey)).toEqual([
      "skill/acme/skills@zig-style",
      "skill/fennel/craft@seams",
    ]);
    expect(said(offers)).toEqual(["fleet: marlowe/kit@zigzag, on laptop"]);
  });

  test("offers no skill for a place that takes none", () => {
    const place = { ...placeOf(), kinds: ["agent", "app", "tool"] as const };

    expect(said(from(machines, lists, { found, place, query: "zig" }))).toEqual(
      ["fleet: zig, on laptop"]
    );
  });
});

describe("the lists in the hub's answer", () => {
  test("are those of the machine asked for and of the others", () => {
    const list = listOf([told("knots")]);

    const lists = listsIn("desk", {
      list,
      others: [
        { list: null, machine: "mini", state: "untold" },
        { list, machine: "laptop", state: "current" },
      ],
    });

    expect([...lists.keys()]).toEqual(["desk", "mini", "laptop"]);
    expect(lists.get("mini")).toBeNull();
    expect(lists.get("laptop")?.skills[0]?.name).toBe("knots");
  });
});

describe("what was picked", () => {
  const knots = skill("marlowe/kit@knots");
  const kit = skill("Marlowe/kit");
  const go = thing("tool", "go", "Go");

  test("goes in and out, and a whole repo takes the place of its single skills", () => {
    expect(pickedWith([go], knots)).toEqual([go, knots]);
    expect(pickedWith([go, knots], knots)).toEqual([go]);
    expect(pickedWith([knots, go], kit)).toEqual([go, kit]);
    expect(pickedWith([go, kit], knots)).toEqual([go, kit]);
  });

  test("loses what the place got in the meantime", () => {
    expect(stillPicked([go, knots], holdsOf([kit]))).toEqual([go]);
  });

  test("says whose skills they are", () => {
    expect(fromWords([go])).toBeNull();
    expect(fromWords([go, knots])).toBe(
      "Your agents do what a skill says. This one is from marlowe/kit."
    );
    expect(fromWords([knots, skill("acme/skills")])).toBe(
      "Your agents do what a skill says. These are from marlowe/kit and acme/skills."
    );
  });

  test("is asked for as ticks, and a spec reads back as the same things", () => {
    const spec = {
      agents: ["codex"],
      apps: ["t3"],
      skills: [refOf("marlowe/kit@knots")],
      tools: ["go"],
    } as const;

    expect(thingsOf(spec).map(thingKey)).toEqual([
      "agent/codex",
      "app/t3",
      "tool/go",
      "skill/marlowe/kit@knots",
    ]);
    expect(ticksIn(thingsOf(spec))).toEqual([
      { id: "codex", kind: "agents" },
      { id: "t3", kind: "apps" },
      { id: "go", kind: "tools" },
      { id: refOf("marlowe/kit@knots"), kind: "skills" },
    ]);
  });
});

describe("an account", () => {
  const work = {
    about: "#2563eb",
    id: "claudeAgent:claudeAgent_2",
    kind: "account",
    name: "Work",
  } satisfies Thing;

  const rows = (query: string) =>
    offersOf({
      fleet: fleetOf([], NO_LISTS, [{ machine: "laptop", thing: work }]),
      found: [],
      isAll: false,
      mise: null,
      opened: new Set(),
      picked: [],
      place: { ...placeOf(), kinds: ["account"] },
      query,
    }).groups.flatMap((group) => group.rows);

  test("says whose it is and not its colour, and is found by that", () => {
    expect(rows("")).toMatchObject([
      { about: "Claude Code account", end: "on laptop" },
    ]);
    expect(rows("claude")).toHaveLength(1);
    expect(rows("2563")).toEqual([]);
  });
});
