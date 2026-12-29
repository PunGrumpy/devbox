import { describe, expect, setDefaultTimeout, test } from "bun:test";

import { z } from "zod";

import type { Machine } from "@/lib/machines";
import { setupsStore } from "@/lib/setups-store";
import { calledOf, viewOf } from "@/lib/setups-view";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import {
  isSameThing,
  missingOn,
  standingsOf,
  THING_KINDS,
} from "../../../packages/machine/src/setup";
import type {
  Setup,
  Stand,
  Thing,
  ThingId,
} from "../../../packages/machine/src/setup";
import { question } from "./support/buttons";
import { fleetFor, taken, thingsFor } from "./support/setups-fleet";
import { setupsPage } from "./support/setups-page";
import { offline } from "./support/setups-pair";
import { settle, step } from "./support/step";

const DRAWS_MS = 30_000;

setDefaultTimeout(DRAWS_MS);

const page = setupsPage();
const SEEDS = Array.from({ length: 8 }, (_, seed) => seed);

interface Said {
  readonly ends: readonly string[];
  readonly gets: readonly string[];
  readonly isLoose?: boolean;
  readonly holds: (machine: string, things: readonly ThingId[]) => boolean;
}

interface Fleet {
  readonly machines: readonly Machine[];
  readonly setup: Setup | null;
}

interface Pressing {
  readonly press: () => Promise<void>;
  readonly said: (fleet: Fleet) => Said;
}

type Way = (random: Random, fleet: Fleet) => Promise<Pressing | null>;

const NOBODY = { ends: [], gets: [], holds: () => false } satisfies Said;

const pickOf = <Item>(random: Random, all: readonly Item[]) =>
  all[random.int(all.length)];

const click = async (target: Element | null | undefined) => {
  await step(() => {
    if (target instanceof HTMLElement) {
      target.focus();
      target.click();
    }
  });
  await settle();
};

const nameOf = (each: Element) =>
  (each.getAttribute("aria-label") ?? each.textContent).trim();

const thatSay = (says: RegExp) =>
  [...document.querySelectorAll("button, [role=menuitem]")].filter((each) =>
    says.test(nameOf(each))
  );

const lastButton = (inside: Element | null) =>
  [...(inside?.querySelectorAll("button") ?? [])].at(-1);

const textOf = (selector: string) =>
  document.querySelector(selector)?.textContent ?? "";

const namesIn = (words: string | undefined) =>
  words?.split(/, | and /u).filter((name) => name !== "") ?? [];

const between = (text: string, before: string, after: string) => {
  const [, rest] = text.split(before);

  return rest?.split(after)[0];
};

const endsIn = (text: string) =>
  namesIn(between(text, "restarts T3 Code on ", ", which ends"));

const getsIn = (text: string) =>
  text
    .split(/(?<=\.) /u)
    .flatMap((sentence) =>
      namesIn(
        /^(?<names>.+?) gets? (?:it|them) now\.$/u.exec(sentence)?.groups?.names
      )
    );

const within = (all: readonly ThingId[]) => (things: readonly ThingId[]) =>
  things.every((thing) => all.some((each) => isSameThing(each, thing)));

const COUNTS =
  /\b(?<count>\d{1,3}) (?<kind>account|agent|app|skill|tool)s?\b/gu;

const countedIn = (words: string) => {
  const counts = new Map(
    [...words.matchAll(COUNTS)].map(({ groups }) => [
      groups?.kind,
      Number(groups?.count),
    ])
  );

  return (things: readonly ThingId[]) =>
    THING_KINDS.every(
      (kind) =>
        things.filter((thing) => thing.kind === kind).length <=
        (counts.get(kind) ?? 0)
    );
};

const lackingIn = ({ machines, setup }: Fleet) => {
  const lacks = new Map(
    (setup === null ? [] : standingsOf(setup, machines)).map((each) => [
      each.machine,
      missingOn(each),
    ])
  );

  return (machine: string, things: readonly ThingId[]) =>
    within(lacks.get(machine) ?? [])(things);
};

const addedSchema = z.object({
  add: z.array(z.object({ id: z.string(), kind: z.enum(THING_KINDS) })),
});

const holdsAdded = (_: string, things: readonly ThingId[]) => {
  const added = addedSchema.safeParse(page.saves().at(-1)?.sent);

  return added.success && within(added.data.add)(things);
};

const byQuestion = ({ gets, holds, isLoose }: Partial<Said>) =>
  ({
    press: async () => {
      await click(lastButton(question()));
    },
    said: () => {
      const text = textOf("[role=dialog] p");

      return {
        ends: endsIn(text),
        gets: gets ?? getsIn(text),
        holds: holds ?? holdsAdded,
        isLoose,
      };
    },
  }) satisfies Pressing;

const addToAll: Way = async (random) => {
  const all = thatSay(/^Add .+ to all$/u);

  if (all.length === 0) {
    return null;
  }

  await click(pickOf(random, all));

  return byQuestion({});
};

const checks = (inside: string) => [
  ...document.querySelectorAll(
    `${inside} [type=checkbox]:not([aria-disabled=true])`
  ),
];

const times = async (count: number, act: () => Promise<void>) => {
  if (count > 0) {
    await act();
    await times(count - 1, act);
  }
};

const flipSome = async (random: Random, inside: string, most: number) => {
  await times(1 + random.int(most), async () => {
    await click(pickOf(random, checks(inside)));
  });
};

const addDialog: Way = async (random) => {
  const adds = thatSay(/^Add(?: to (?:Accounts|Agents|Apps|Skills|Tools))?$/u);

  if (adds.length === 0) {
    return null;
  }

  await click(pickOf(random, adds));
  await flipSome(random, "dialog[open]", 3);

  const [first] = thatSay(/All at once$/u);

  if (first !== undefined && random.int(2) === 0) {
    await click(first);
    await click(
      pickOf(random, [...document.querySelectorAll("[role=menuitemradio]")])
    );
  }

  return {
    press: async () => {
      await click(lastButton(document.querySelector("dialog[open]")));
    },
    said: () => {
      const text = textOf("dialog[open] [aria-live=polite] p");

      return { ends: endsIn(text), gets: getsIn(text), holds: holdsAdded };
    },
  };
};

const placesInMenu = () =>
  [...document.querySelectorAll("[role=menuitem][aria-disabled=true]")].flatMap(
    ({ children: [, name, word] }) =>
      /^(?:left out|missing)/u.test(word?.textContent ?? "")
        ? [name?.textContent ?? ""]
        : []
  );

const byLabel = (
  find: () => Element | undefined,
  says: RegExp,
  holds: (fleet: Fleet) => Said["holds"],
  isLoose = false
) =>
  ({
    press: async () => {
      await click(find());
    },
    said: (fleet) => {
      const button = find();

      if (button === undefined) {
        return NOBODY;
      }

      const names = says.exec(nameOf(button))?.groups?.names ?? "";
      const isCount = /^\d+ machines$/u.test(names);

      return {
        ends: [],
        gets: isCount ? placesInMenu() : namesIn(names),
        holds: holds(fleet),
        isLoose: isLoose || isCount,
      };
    },
  }) satisfies Pressing;

const isCalled = (thing: Thing) => (_: string, things: readonly ThingId[]) =>
  things.every(
    ({ id, kind }) =>
      kind === thing.kind && calledOf({ ...thing, id }) === calledOf(thing)
  );

const inMenu = (answer: NonNullable<Stand>["answer"], says: RegExp) =>
  (async (random, { machines, setup }) => {
    const rows = (setup === null ? [] : viewOf(setup, machines).rows).filter(
      ({ places }) => places.some(({ stand }) => stand?.answer === answer)
    );

    const agents = rows.filter(({ thing: { kind } }) => kind === "agent");

    const row =
      pickOf(random, random.int(3) > 0 ? agents : rows) ?? pickOf(random, rows);

    if (row === undefined) {
      return null;
    }

    const { thing } = row;

    await page.press(`Where ${calledOf(thing)} is`);

    return byLabel(
      () => thatSay(says)[0],
      says,
      () => isCalled(thing),
      answer === "not-here"
    );
  }) satisfies Way;

const byPress = (says: RegExp) =>
  (async (random) => {
    const button = await Promise.resolve(pickOf(random, thatSay(says)));

    if (button === undefined) {
      return null;
    }

    const label = nameOf(button);

    return byLabel(
      () => thatSay(says).find((each) => nameOf(each) === label),
      says,
      lackingIn
    );
  }) satisfies Way;

const formSays = (rows: string, says: RegExp, text: string) => {
  const what = new Map(
    [...document.querySelectorAll(rows)].flatMap(
      ({ children: [name, words] }) =>
        name !== undefined && says.test(words?.textContent ?? "")
          ? [
              [
                name.textContent,
                words?.textContent.split(", and has ")[0] ?? "",
              ] as const,
            ]
          : []
    )
  );

  return {
    ends: endsIn(text),
    gets: [...what.keys()],
    holds: (machine, things) => countedIn(what.get(machine) ?? "")(things),
  } satisfies Said;
};

const linkForm: Way = async (random) => {
  const form = document.querySelector<HTMLFormElement>("main form");

  if (form === null) {
    return null;
  }

  await flipSome(random, "main", 4);

  return {
    press: async () => {
      await step(() => {
        form.requestSubmit();
      });
      await settle();
    },
    said: () => formSays("main form li", /^Gets \d/u, form.textContent),
  };
};

const NOW = /would get \d(?!.*It takes nothing now)/u;

const joinForm: Way = async (random, { setup }) => {
  await page.open(`#/setups/${setup?.id}/join`);
  await flipSome(random, "dialog[open]", 3);

  return {
    press: async () => {
      await click(lastButton(document.querySelector("dialog[open]")));
    },
    said: () =>
      formSays(
        "dialog[open] label > span:last-child",
        NOW,
        textOf("dialog[open]")
      ),
  };
};

const FROM = {
  everybody: "every machine shares it",
  nobody: "no machine shares it",
  none: "the hub keeps no setup",
  some: "some machines share it",
} as const;

const WAYS = [
  ["Add to all", "some", addToAll],
  ["the Add dialog", "some", addDialog],
  [
    "Put it on it too",
    "some",
    inMenu("not-here", /^Put it on (?<names>.+) too$/u),
  ],
  [
    "Give it now",
    "everybody",
    inMenu("missing", /^Give it to (?<names>.+) now$/u),
  ],
  [
    "Update",
    "everybody",
    byPress(/^(?:Go on|Try again|Update) (?<names>[\w-]+)$/u),
  ],
  ["Update all", "everybody", byPress(/^Update (?<names>.+ and .+)$/u)],
  ["the linking form", "none", linkForm],
  ["the linking form of a setup that has a list", "nobody", linkForm],
  ["the joining form", "some", joinForm],
] as const satisfies readonly (readonly [string, keyof typeof FROM, Way])[];

const waiting = {
  endedAt: "2026-12-02T09:16:00Z",
  id: "20261202-091500-0a1b",
  startedAt: "2026-12-02T09:15:00Z",
  status: "failed",
  tail: ["Error: there is no terminal to ask on, so T3 Code runs on as it was"],
  what: "copy",
} satisfies NonNullable<Machine["runs"]>[number];

let nth = 0;

const freshFleet = (random: Random) => {
  nth += 1;

  return fleetFor(random).map((machine) => {
    const isWaiting = machine.t3 !== null && machine.runs !== null;

    return {
      ...machine,
      name: `${machine.name}-${nth}`,
      runs: isWaiting && random.int(3) === 0 ? [waiting] : machine.runs,
      spoke: random.int(9) === 0 ? "untrusted" : machine.spoke,
    } satisfies Machine;
  });
};

const askedFor = (
  random: Random,
  from: keyof typeof FROM,
  machines: readonly Machine[]
) => {
  const names = machines.map(({ name }) => name);
  const count = 1 + random.int(names.length);

  const shares = {
    everybody: names,
    nobody: [],
    none: [],
    some: names.slice(0, count),
  }[from];

  const things = thingsFor(random);

  return {
    keeps: shares.flatMap((machine) =>
      things.flatMap(({ id, kind }) =>
        random.int(5) === 0 ? [{ id, kind, machine, want: "not" as const }] : []
      )
    ),
    machines: shares,
    name: "Everyday",
    things,
  };
};

interface World {
  readonly id: string | null;
  machines: readonly Machine[];
  readonly whole: ReadonlyMap<string, Machine>;
}

const oneOf = (random: Random, first: readonly Machine[], world: World) =>
  pickOf(random, first.length > 0 && random.int(3) > 0 ? first : world.machines)
    ?.name ?? "";

const changeMachine = (random: Random, world: World) => {
  const off = world.machines.filter(({ state }) => state === "offline");
  const name = oneOf(random, off, world);
  const whole = world.whole.get(name);

  world.machines = world.machines.map((machine) => {
    if (machine.name !== name || whole === undefined) {
      return machine;
    }

    if (machine.state === "offline") {
      return whole;
    }

    return random.int(2) === 0
      ? offline(machine)
      : taken(machine, thingsFor(random));
  });
};

const changeSetup = async (random: Random, world: World) => {
  const { id, machines } = world;
  const name = oneOf(random, [], world);
  const things = thingsFor(random).slice(0, 2);

  if (id === null) {
    await page.make({ keeps: [], machines: [name], name: "Theirs", things });

    return;
  }

  const [setup] = await page.kept();

  const isOutside = (machine: Machine) =>
    setup?.machines.every((each) => each.name !== machine.name) === true;

  const joins = { join: [oneOf(random, machines.filter(isOutside), world)] };

  await page.elsewhere(
    id,
    random.pick([
      joins,
      joins,
      joins,
      { leave: [name] },
      { add: things },
      { drop: things.map((each) => ({ id: each.id, kind: each.kind })) },
      {
        keep: things.map((each) => ({
          id: each.id,
          kind: each.kind,
          machine: name,
          want: random.pick(["not", null] as const),
        })),
      },
    ])
  );
};

const changeSome = async (random: Random, world: World) => {
  const count = 1 + random.int(3);

  await times(count, async () => {
    if (random.int(2) === 0) {
      changeMachine(random, world);
    } else {
      await changeSetup(random, world).catch(() => null);
    }
  });
};

const ableTo = (machine: Machine) =>
  ({
    ...machine,
    accounts: machine.accounts ?? [],
    installed: {
      agents: machine.chosen?.agents ?? [],
      tools: machine.chosen?.tools ?? [],
    },
    runs: machine.runs ?? [],
    spoke: "trusted",
    state: "online",
  }) satisfies Machine;

type Copy = ReturnType<typeof page.copies>[number];

const thingsIn = ({ accounts, agents, apps, skills, tools }: Copy) =>
  [
    ...accounts.map(({ driver, id }) => ({
      id: `${driver}:${id}`,
      kind: "account" as const,
    })),
    ...agents.map((id) => ({ id, kind: "agent" as const })),
    ...apps.map((id) => ({ id, kind: "app" as const })),
    ...skills.map((id) => ({ id, kind: "skill" as const })),
    ...tools.map((id) => ({ id, kind: "tool" as const })),
  ] satisfies readonly ThingId[];

const isFor = (
  setup: Setup | null,
  machine: string,
  things: readonly ThingId[]
) =>
  setup?.machines.some(({ name }) => name === machine) === true &&
  within(setup.things.filter(({ state }) => state === "in"))(things) &&
  !setup.keeps.some(
    (keep) => keep.machine === machine && within(things)([keep])
  );

const beyond = (
  copies: readonly Copy[],
  { ends, gets, holds }: Said,
  { machines, setup }: Fleet
) =>
  copies.flatMap((copy) => {
    const { restart, to = "" } = copy;
    const things = thingsIn(copy);

    return [
      gets.includes(to) ? null : `nobody read that ${to} gets something`,
      restart && !ends.includes(to)
        ? `nobody read of a restart on ${to}`
        : null,
      holds(to, things) ? null : `${to} gets more than it said`,
      machines.some(({ name, state }) => name === to && state === "online")
        ? null
        : `${to} is off`,
      isFor(setup, to, things) ? null : `it is not for ${to} any more`,
    ].filter((each) => each !== null);
  });

const inOrder = (names: readonly (string | undefined)[]) =>
  names
    .map((name = "") => name)
    .toSorted((a, b) => a.localeCompare(b))
    .join(", ");

const short = (
  copies: readonly Copy[],
  { ends, gets, isLoose = false }: Said
) => {
  const ended = copies.filter(({ restart }) => restart);
  const said = `${inOrder(gets)}, and a restart on ${inOrder(ends)}`;
  const sent = `${inOrder(copies.map(({ to }) => to))}, and a restart on ${inOrder(ended.map(({ to }) => to))}`;

  return isLoose || said === sent ? [] : [`it said ${said}, and sent ${sent}`];
};

const sentBy = new Set<string>();

const tried = async (
  random: Random,
  from: keyof typeof FROM,
  way: Way,
  counted: (count: number) => void
) => {
  const machines = freshFleet(random);
  let shown: readonly Machine[] = machines;
  let heard: readonly Machine[] = machines;
  let isChanged = false;

  page.has(machines);

  const id =
    from === "none" ? null : await page.make(askedFor(random, from, machines));

  const world: World = {
    id,
    machines,
    whole: new Map(machines.map((each) => [each.name, ableTo(each)])),
  };

  const inPage = () => ({
    machines: shown,
    setup:
      setupsStore.getState().rows?.find((setup) => setup.id === id) ?? null,
  });

  const pressed = async ({ press, said }: Pressing) => {
    if (random.int(3) > 0) {
      isChanged = true;
      await changeSome(random, world);

      if (random.int(3) > 0) {
        shown = world.machines;
        heard = shown;
        page.has(shown);
        await page.hears();
      }
    }

    if (random.int(3) === 0) {
      page.meanwhile(async () => {
        isChanged = true;
        await changeSome(random, world);
        heard = world.machines;
        await page.hasNow(heard);
      });
    }

    const seen = inPage();
    const words = said(seen);
    const before = page.copies().length;
    const saves = page.saves().length;

    await press();
    await settle(12);

    const copies = page.copies().slice(before);
    const kept = await page.kept();

    const setup =
      page.saves().length === saves
        ? seen.setup
        : (kept.find((each) =>
            id === null ? each.name === "Everyday" : each.id === id
          ) ?? null);

    counted(copies.length);

    return {
      words,
      broken: [
        ...beyond(copies, words, { machines: heard, setup }),
        ...(isChanged || question() !== null ? [] : short(copies, words)),
      ],
    };
  };

  await page.open(id === null ? "#/setups" : `#/setups/${id}`, {
    has: machines,
  });

  const pressing = await way(random, inPage());

  if (pressing === null) {
    return [];
  }

  const isAsked = question() !== null;
  const { broken, words } = await pressed(pressing);

  if (isAsked || question() === null) {
    return broken;
  }

  const answered = await pressed(byQuestion(words));

  return [...broken, ...answered.broken];
};

describe("what goes out is within what was said", () => {
  describe.each(WAYS)("by %s", (name, from, way) => {
    test.each(SEEDS)(`where ${FROM[from]}, with seed %d`, async (seed) => {
      const broken = await tried(seeded(seed), from, way, (count) => {
        if (count > 0) {
          sentBy.add(name);
        }
      });

      expect(broken).toEqual([]);
    });
  });

  test("and something went out by every way in", () => {
    expect(WAYS.filter(([name]) => !sentBy.has(name))).toEqual([]);
  });
});
