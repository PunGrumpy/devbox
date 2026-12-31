import { jest } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { lend } from "@/components/has-hub";
import { HUB_PARTS } from "@/components/hub-parts";
import { AGENTS, APPS, NOTHING, TOOLS } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
import { reportOf, setupStart } from "@/lib/setup";
import { SEARCH_PAUSE_MS } from "@/lib/skill-search";
import type { SkillsAnswer } from "@/lib/skills-list";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { machine } from "../support/machine";
import { listOf, refOf, told } from "../support/skills";
import { settledStep } from "../support/step";
import { typeIn } from "../support/type-in";

const DESK = "desk";
const LISTS_PATH = /^\/api\/machines\/[a-z-]+\/skills$/u;
const SLOW_MS = 5000;

const OTHERS = ["laptop", "mini", "shed"] as const;

const PARTS = [
  "agents/claude",
  "agents/codex",
  "tools/node",
  "tools/deno",
  "tools/go",
  "tools/rust",
  "tools/zig",
  "tools/uv",
] as const;

const SKILLS = [
  "marlowe/kit@knots",
  "marlowe/kit@nets",
  "fennel/craft@knots",
  "fennel/craft@tides",
  "?@shoot-names",
  "?@knots",
] as const;

const WORDS = [
  "",
  "k",
  "kn",
  "knots",
  "node",
  "marlowe",
  "marlowe/kit",
  "marlowe/kit@nets",
  "web",
  "zzz",
] as const;

type Has = (typeof PARTS)[number] | (typeof SKILLS)[number];

type Other = (typeof OTHERS)[number];

/** What a person or the hub does next. */
export type AddStep =
  | { readonly do: "place"; readonly isNew: boolean }
  | { readonly do: "open" }
  | { readonly do: "close" }
  | { readonly do: "type"; readonly text: string }
  | { readonly do: "tick"; readonly at: number }
  | { readonly do: "out"; readonly at: number }
  | { readonly do: "more" }
  | { readonly do: "every" }
  | { readonly do: "again" }
  | { readonly do: "add" }
  | { readonly do: "flip"; readonly on: Other | "desk"; readonly has: Has }
  | { readonly do: "gone"; readonly on: Other }
  | { readonly do: "lists"; readonly works: boolean }
  | { readonly do: "answer"; readonly at: number; readonly works: boolean }
  | { readonly do: "wait"; readonly ms: number };

const oneStep = (random: Random) =>
  random.pick<() => AddStep>([
    () => ({ do: "open" }),
    () => ({ do: random.chance(0.3) ? "close" : "open" }),
    () => ({ do: "type", text: random.pick(WORDS) }),
    () => ({ do: "type", text: random.pick(WORDS) }),
    () => ({ at: random.int(12), do: "tick" }),
    () => ({ at: random.int(12), do: "tick" }),
    () => ({ at: random.int(12), do: "tick" }),
    () => ({ at: random.int(4), do: "out" }),
    () => ({ do: "more" }),
    () => ({ do: "every" }),
    () => ({ do: "again" }),
    () => ({ do: "add" }),
    () => ({
      do: "flip",
      has: random.pick<Has>([...PARTS, ...SKILLS]),
      on: random.pick([DESK, ...OTHERS]),
    }),
    () => ({
      do: "flip",
      has: random.pick(SKILLS),
      on: random.pick([DESK, ...OTHERS]),
    }),
    () => ({ do: "gone", on: random.pick(OTHERS) }),
    () => ({ do: "lists", works: random.chance(0.8) }),
    () => ({ do: "lists", works: true }),
    () => ({ at: random.int(3), do: "answer", works: random.chance(0.8) }),
    () => ({ do: "wait", ms: random.pick([SEARCH_PAUSE_MS, SLOW_MS]) }),
    () => ({ do: "wait", ms: SEARCH_PAUSE_MS }),
  ])();

interface Answer {
  readonly body: string;
  readonly status: number;
}

type Give = (answer: Answer) => void;

type Ask = (url: URL) => Promise<Answer>;

const NO_ANSWER: Answer = { body: "", status: 503 };

interface Hub {
  ask: Ask;
}

const hub: Hub = { ask: async () => await Promise.resolve(NO_ANSWER) };

const readyPage = async () => {
  if (!GlobalRegistrator.isRegistered) {
    GlobalRegistrator.register({
      settings: {
        fetch: {
          interceptor: {
            beforeAsyncRequest: async ({ request, window }) => {
              const { body, status } = await hub.ask(new URL(request.url));

              return new window.Response(body, { status });
            },
          },
        },
      },
      url: "https://hub.example.com/",
    });
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    lend(HUB_PARTS);
  }

  const { createRoot } = await import("react-dom/client");
  const parts = await import("@/components/has-add");

  return { createRoot, ...parts };
};

const isPart = (has: string) => !has.includes("@");

const partKey = (has: string) => has.replace("s/", "/");

const skillKey = (ref: string) => `skill/${ref}`;

const keyOf = (has: string) => (isPart(has) ? partKey(has) : skillKey(has));

const isKnown = (has: string) => !has.startsWith("?");

const covers = (keys: ReadonlySet<string>, key: string) =>
  keys.has(key) || keys.has(key.split("@")[0] ?? key);

const machineOf = (name: string, has: ReadonlySet<string>) =>
  machine(name, {
    chosen: { agents: [], apps: [], skills: [], tools: [] },
    installed: {
      agents: AGENTS.flatMap(({ id }) => (has.has(`agents/${id}`) ? [id] : [])),
      tools: TOOLS.flatMap(({ id }) => (has.has(`tools/${id}`) ? [id] : [])),
    },
  });

const toldOf = (has: ReadonlySet<string>) =>
  listOf(
    [...has].flatMap((each) => {
      const [repo = "", name = ""] = each.split("@");

      return isPart(each)
        ? []
        : [told(name, { source: isKnown(each) ? repo : null })];
    })
  );

const tickKey = ({ id, kind }: Tick) =>
  kind === "skills" ? skillKey(id) : `${kind.slice(0, -1)}/${id}`;

const NAMES = new Map<string, string>([
  ...AGENTS.map(({ id, name }) => [`agent/${id}`, name] as const),
  ...APPS.map(({ id, name }) => [`app/${id}`, name] as const),
  ...TOOLS.map(({ id, name }) => [`tool/${id}`, name] as const),
]);

const keyInRow = (row: HTMLElement) => row.dataset.row ?? "";

const FOUND = ["web/kit", "marlowe/kit"] as const;

const foundFor = (query: string) =>
  FOUND.map((repo) => ({
    installs: 7,
    ref: `${repo}@q-${query.replaceAll(/[^a-z]/gu, "-")}`,
  }));

interface Asked {
  readonly give: Give;
  readonly query: string;
}

const createWorld = ({
  AddToMachine,
  AddToNew,
  createRoot,
}: Awaited<ReturnType<typeof readyPage>>) => {
  const host = document.createElement("div");
  const root = createRoot(host);

  let isNew = false;
  let isOpen = false;
  let text = "";

  let desk: ReadonlySet<string> = new Set(["tools/go", "marlowe/kit@nets"]);

  let others = new Map<string, ReadonlySet<string>>([
    ["laptop", new Set(["agents/codex", "tools/zig", "marlowe/kit@knots"])],
  ]);

  let spec: Spec = NOTHING;

  let picks: readonly string[] = [];
  let known: ReadonlyMap<string, ReadonlySet<string>> | null = null;

  let sent: readonly string[] | null = null;
  let listAsks: Give[] = [];
  let searches: Asked[] = [];
  let typed = new Set<string>();
  let asks = 0;
  let mayAsk = 0;
  let odd: string | null = null;

  document.body.append(host);

  jest.useFakeTimers();

  hub.ask = async ({ pathname, search: asked, searchParams }) => {
    const query = searchParams.get("q");
    const { promise, resolve } = Promise.withResolvers<Answer>();

    if (query === null && LISTS_PATH.test(pathname) && asked === "") {
      asks += 1;
      listAsks = [...listAsks, resolve];
    } else if (query !== null && typed.has(query)) {
      searches = [...searches, { query, give: resolve }];
    } else {
      odd = "the page sent what nobody typed";
    }

    return await promise;
  };

  const fleet = () =>
    [
      ...(isNew ? [] : [[DESK, desk] as const]),
      ...others,
    ] satisfies readonly (readonly [string, ReadonlySet<string>])[];

  const drawn = () => {
    const machines = fleet().map(([name, has]) => machineOf(name, has));
    const own = machines.find(({ name }) => name === DESK);

    const shared = {
      machines,
      onAdd: (ticks: readonly Tick[]) => {
        sent = ticks.map(tickKey);
      },
      onClose: () => {
        isOpen = false;
      },
    };

    if (!isOpen) {
      return null;
    }

    return own === undefined ? (
      <AddToNew spec={spec} {...shared} />
    ) : (
      <AddToMachine
        machine={own}
        state={setupStart(reportOf(own))}
        {...shared}
      />
    );
  };

  const show = async (run: () => void = () => null) => {
    await settledStep(run);
    await settledStep(() => {
      root.render(drawn());
    });
  };

  const holds = () =>
    new Set(
      isNew
        ? spec.skills.map(skillKey)
        : [
            ...[...desk].flatMap((has) => (isPart(has) ? [partKey(has)] : [])),
            ...[...(known?.get(DESK) ?? [])].flatMap((has) =>
              !isPart(has) && isKnown(has) ? [skillKey(has)] : []
            ),
          ]
    );

  const kept = () => {
    const there = holds();

    return picks.filter((key) => !covers(there, key));
  };

  return {
    holds,
    kept,
    show,
    dialog: () => document.querySelector<HTMLElement>("dialog[open]"),
    at: () => ({ asks, isNew, isOpen, known, mayAsk, odd, sent, text }),
    whereIs: (key: string) =>
      others
        .entries()
        .filter(([name, has]) =>
          [...(isPart(key) ? has : (known?.get(name) ?? []))].some(
            (each) => isKnown(each) && keyOf(each) === key
          )
        )
        .map(([name]) => name)
        .toArray(),
    close: () => {
      isOpen = false;
    },
    flip: (on: string, has: string) => {
      const was = on === DESK ? desk : (others.get(on) ?? new Set<string>());

      const next = was.has(has)
        ? new Set([...was].filter((each) => each !== has))
        : new Set([...was, has]);

      if (on === DESK) {
        desk = next;
      } else {
        others = new Map([...others, [on, next]]);
      }
    },
    gone: (on: string) => {
      others = new Map([...others].filter(([name]) => name !== on));
    },
    leave: async () => {
      await settledStep(() => {
        root.unmount();
      });
      host.remove();
      jest.useRealTimers();
    },
    lists: (works: boolean) => {
      const [give] = listAsks;

      if (give === undefined) {
        return;
      }

      listAsks = listAsks.slice(1);

      if (!works) {
        give(NO_ANSWER);

        return;
      }

      const all = fleet();

      const lists = all.map(
        ([name, has]) => [name, name === "shed" ? null : toldOf(has)] as const
      );

      const [first] = lists;

      known = new Map(
        all.map(([name, has]) => [name, name === "shed" ? new Set() : has])
      );

      give({
        body: JSON.stringify({
          list: first?.[1] ?? null,
          others: lists
            .slice(1)
            .map(([name, list]) => ({ list, machine: name, state: "current" })),
          state: "current",
        } satisfies SkillsAnswer),
        status: 200,
      });
    },
    open: () => {
      if (!isOpen) {
        isOpen = true;
        text = "";
        picks = [];
        known = null;
        listAsks = [];
        searches = [];
        asks = 0;
        mayAsk = 1;
        sent = null;
        typed = new Set();
      }
    },
    allowAsk: () => {
      mayAsk += 1;
    },
    pick: (key: string) => {
      const now = kept();

      if (now.includes(key)) {
        picks = now.filter((each) => each !== key);
      } else if (!covers(new Set(now), key)) {
        picks = [...now.filter((each) => !covers(new Set([key]), each)), key];
      }
    },
    place: (next: boolean) => {
      if (!isOpen) {
        isNew = next;
      }
    },
    search: (at: number, works: boolean) => {
      const one = searches[at];

      if (one !== undefined) {
        searches = searches.toSpliced(at, 1);
        one.give(
          works
            ? {
                body: JSON.stringify({ skills: foundFor(one.query) }),
                status: 200,
              }
            : NO_ANSWER
        );
      }
    },
    take: () => {
      const got = sent ?? [];

      sent = null;

      if (isNew) {
        spec = {
          ...spec,
          skills: [
            ...spec.skills,
            ...got.flatMap((key) =>
              key.startsWith("skill/") ? [refOf(key.slice(6))] : []
            ),
          ],
        };
      }
    },
    type: (next: string) => {
      text = next;
      typed.add(next.trim());
    },
  };
};

type World = ReturnType<typeof createWorld>;

const all = (world: World, selector: string) => [
  ...(world.dialog()?.querySelectorAll<HTMLElement>(selector) ?? []),
];

const offers = (world: World) =>
  all(world, "li[data-row]").flatMap((row) => {
    const box = row.querySelector("input");

    return box === null
      ? []
      : [{ box, key: keyInRow(row), words: row.textContent }];
  });

const outs = (world: World) => all(world, "[data-out]");

const outWords = (key: string) => {
  const name = NAMES.get(key);
  const [repo = "", only] = key.replace("skill/", "").split("@");
  const skill = `${only ?? "every skill"} from ${repo}`;

  return `Take ${name ?? skill} out`;
};

const pressIt = (button: HTMLElement | undefined) => () => {
  button?.focus();
  button?.click();
};

const buttonOf = (world: World, words: RegExp) =>
  all(world, "button").find(({ textContent }) => words.test(textContent));

const play = async (world: World, one: AddStep) => {
  switch (one.do) {
    case "place": {
      world.place(one.isNew);
      break;
    }

    case "open": {
      world.open();
      break;
    }

    case "close": {
      world.close();
      break;
    }

    case "type": {
      const [field] = all(world, "input[type=text]");

      if (field !== undefined) {
        world.type(one.text);
        await world.show(() => {
          field.focus();
          typeIn(field, one.text);
        });
      }

      break;
    }

    case "tick": {
      const row = offers(world)[one.at];

      if (row !== undefined) {
        world.pick(row.key);
        await world.show(pressIt(row.box));
      }

      break;
    }

    case "out": {
      const key = world.kept()[one.at];

      if (key !== undefined) {
        world.pick(key);
        await world.show(pressIt(outs(world)[one.at]));
      }

      break;
    }

    case "more": {
      await world.show(pressIt(buttonOf(world, /^Show all /u)));
      break;
    }

    case "every": {
      await world.show(pressIt(buttonOf(world, /^Show every /u)));
      break;
    }

    case "again": {
      const again = buttonOf(world, /^Try again$/u);

      if (again !== undefined) {
        world.allowAsk();
        await world.show(pressIt(again));
      }

      break;
    }

    case "add": {
      await world.show(pressIt(buttonOf(world, /^Add/u)));
      break;
    }

    case "flip": {
      world.flip(one.on, one.has);
      break;
    }

    case "gone": {
      world.gone(one.on);
      break;
    }

    case "lists": {
      world.lists(one.works);
      break;
    }

    case "answer": {
      world.search(one.at, one.works);
      break;
    }

    case "wait": {
      await world.show(() => {
        jest.advanceTimersByTime(one.ms);
      });
      break;
    }

    default: {
      one satisfies never;
    }
  }

  await world.show();
};

const wrongPress = (world: World, before: readonly string[]) => {
  const { sent } = world.at();

  if (sent === null) {
    return null;
  }

  world.take();

  return sent.toSorted().join("\n") === before.toSorted().join("\n")
    ? null
    : "the press sent something else than what showed as picked";
};

const wrongPicked = (world: World) => {
  const kept = world.kept();
  const shown = outs(world).map((out) => out.getAttribute("aria-label"));
  const wanted = kept.map(outWords);
  const keys = new Set(kept);

  if (shown.join("\n") !== wanted.join("\n")) {
    return "what shows as picked is not what was picked";
  }

  return offers(world).some(({ box, key }) => box.checked !== covers(keys, key))
    ? "a row and what shows as picked do not agree"
    : null;
};

const isLate = (key: string, text: string) =>
  key.includes("@q-") &&
  !foundFor(text.trim()).some(({ ref }) => key === skillKey(ref));

const wrongOffer = (world: World) => {
  const holds = world.holds();
  const { text } = world.at();
  const rows = offers(world);
  const keys = rows.map(({ key }) => key);

  if (keys.some((key) => covers(holds, key))) {
    return "it offers what is there already";
  }

  if (new Set(keys).size < keys.length) {
    return "it offers one thing twice";
  }

  if (keys.some((key) => isLate(key, text))) {
    return "it shows what skills.sh said of other words";
  }

  const isWrong = rows.some(({ key, words }) => {
    const on = /on (?<first>desk|laptop|mini|shed)\b/u.exec(words)?.groups
      ?.first;

    return on !== undefined && !world.whereIs(key).includes(on);
  });

  return isWrong ? "it says a machine has what it does not have" : null;
};

const wrongAsk = (world: World) => {
  const { asks, mayAsk, odd } = world.at();

  return (
    odd ?? (asks > mayAsk ? "it asked for the lists more than once" : null)
  );
};

const wrongFocus = (world: World, one: AddStep) =>
  ["out", "tick", "more", "every", "again", "type"].includes(one.do) &&
  world.dialog()?.contains(document.activeElement) === false
    ? `the keyboard has no place after ${one.do}`
    : null;

const wrongDialog = (world: World, one: AddStep) =>
  [
    wrongPicked(world),
    wrongOffer(world),
    wrongAsk(world),
    wrongFocus(world, one),
  ].find((why) => why !== null) ?? null;

let turn: Promise<null> = Promise.resolve(null);

/**
 * The dialog that adds, on a machine and on New machine, with a person who types, ticks, takes out,
 * opens and closes it while the hub and skills.sh answer late and in any order, and machines come, go
 * and change what they have. After each step: nothing is offered that the place has, or twice, or as
 * on a machine that lacks it, no answer to other words shows, what was picked is what shows as picked,
 * a press sends exactly that, nothing leaves the page that nobody typed, the lists are asked for once,
 * and the keyboard keeps a place. There is one page to play on, so sequences wait for each other.
 */
export const add: Search<AddStep> = {
  steps: (random) => [
    { do: "place", isNew: random.chance(0.4) },
    { do: "open" },
    ...Array.from({ length: 8 + random.int(24) }, () => oneStep(random)),
  ],
  broken: async (steps) => {
    const { promise: next, resolve: leave } = Promise.withResolvers<null>();
    const mine = turn;

    turn = next;
    await mine;

    const world = createWorld(await readyPage());

    try {
      return await firstBroken(steps, async (one) => {
        const picked = world.kept();

        await play(world, one);

        return world.at().isOpen
          ? wrongDialog(world, one)
          : wrongPress(world, picked);
      });
    } finally {
      await world.leave();
      leave(null);
    }
  },
};
