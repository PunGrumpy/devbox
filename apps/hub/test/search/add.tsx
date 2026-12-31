import { jest } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { lend } from "@/components/has-hub";
import { HUB_PARTS } from "@/components/hub-parts";
import { createPart } from "@/lib/part";
import { AGENTS, APPS, isListedTool, NOTHING, TOOLS } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
import { reportOf, setupStart } from "@/lib/setup";
import { SEARCH_PAUSE_MS } from "@/lib/skill-search";
import type { SkillsAnswer } from "@/lib/skills-list";
import registry from "@/registry/tools.json";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { machine } from "../support/machine";
import { listOf, refOf, told } from "../support/skills";
import { settledStep } from "../support/step";
import { toolOf } from "../support/tools";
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

const FROM_MISE = [
  "tools/ripgrep",
  "tools/rg",
  "tools/jq",
  "tools/no-such-tool",
] as const;

const SECOND = new Map([["tool/rg", "tool/ripgrep"]]);

const IN_MISE = new Set(registry.tools.map(({ id }) => `tool/${id}`));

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
  "rg",
  "jq",
  "ripgrep",
  "neovim",
] as const;

type Has =
  | (typeof FROM_MISE)[number]
  | (typeof PARTS)[number]
  | (typeof SKILLS)[number];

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
  | { readonly do: "mise"; readonly works: boolean }
  | { readonly do: "reload" }
  | { readonly do: "takes"; readonly any: boolean }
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
      has: random.pick<Has>([...PARTS, ...FROM_MISE, ...SKILLS]),
      on: random.pick([DESK, ...OTHERS]),
    }),
    () => ({
      do: "flip",
      has: random.pick(SKILLS),
      on: random.pick([DESK, ...OTHERS]),
    }),
    () => ({
      do: "flip",
      has: random.pick(FROM_MISE),
      on: random.pick([DESK, ...OTHERS]),
    }),
    () => ({ do: "mise", works: random.chance(0.8) }),
    () => ({ do: "mise", works: true }),
    () => ({ do: "reload" }),
    () => ({ any: random.chance(0.7), do: "takes" }),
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

interface Late {
  asks: PromiseWithResolvers<null>[];
  anew: (() => void)[];
}

const late: Late = { anew: [], asks: [] };

const createLate = <Part,>(load: () => Promise<Part>) => {
  const make = () =>
    createPart(async () => {
      const ask = Promise.withResolvers<null>();

      late.asks.push(ask);
      await ask.promise;

      return await load();
    });

  let part = make();

  late.anew.push(() => {
    part = make();
  });

  return {
    again: async () => {
      await part.again();
    },
    ask: async () => {
      await part.ask();
    },
    follow: (listener: () => void) => part.follow(listener),
    getServerState: () => part.getServerState(),
    getState: () => part.getState(),
    subscribe: (listener: () => void) => part.subscribe(listener),
  } satisfies ReturnType<typeof createPart<Part>>;
};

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
    lend({ ...HUB_PARTS, createPart: createLate });
  }

  const { createRoot } = await import("react-dom/client");
  const parts = await import("@/components/has-add");

  return { createRoot, ...parts };
};

const isPart = (has: string) => !has.includes("@");

const partKey = (has: string) => has.replace("s/", "/");

const skillKey = (ref: string) => `skill/${ref}`;

const byMise = (key: string) => SECOND.get(key) ?? key;

const keyOf = (has: string) =>
  isPart(has) ? byMise(partKey(has)) : skillKey(has);

const isOther = (key: string) =>
  key.startsWith("tool/") && !isListedTool(key.slice("tool/".length));

const isKnown = (has: string) => !has.startsWith("?");

const covers = (keys: ReadonlySet<string>, key: string) =>
  keys.has(key) || keys.has(key.split("@")[0] ?? key);

const machineOf = (name: string, has: ReadonlySet<string>, anyTool: boolean) =>
  machine(name, {
    chosen: { anyTool, agents: [], apps: [], skills: [], tools: [] },
    installed: {
      agents: AGENTS.flatMap(({ id }) => (has.has(`agents/${id}`) ? [id] : [])),
      tools: [...has].flatMap((each) =>
        each.startsWith("tools/") ? [toolOf(each.slice("tools/".length))] : []
      ),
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
  let takesAny = true;
  let hasMise = false;

  let picks: readonly string[] = [];
  let known: ReadonlyMap<string, ReadonlySet<string>> | null = null;

  let sent: readonly string[] | null = null;
  let listAsks: { readonly give: Give; readonly name: string }[] = [];
  let searches: Asked[] = [];
  let typed = new Set<string>();
  let asks = 0;
  let mayAsk = 0;
  let odd: string | null = null;

  document.body.append(host);
  late.asks = [];

  for (const anew of late.anew) {
    anew();
  }

  jest.useFakeTimers();

  hub.ask = async ({ pathname, search: asked, searchParams }) => {
    const query = searchParams.get("q");
    const { promise, resolve } = Promise.withResolvers<Answer>();

    if (query === null && LISTS_PATH.test(pathname) && asked === "") {
      asks += 1;
      listAsks = [
        ...listAsks,
        { give: resolve, name: pathname.split("/").at(-2) ?? "" },
      ];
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
    const machines = fleet().map(([name, has]) =>
      machineOf(name, has, takesAny)
    );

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
      <AddToNew behind={takesAny ? null : "laptop"} spec={spec} {...shared} />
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

  const isRefused = (key: string) => !takesAny && isOther(key);

  const holds = () =>
    new Set(
      isNew
        ? [
            ...spec.skills.map(skillKey),
            ...spec.tools.map((id) => `tool/${id}`),
          ]
        : [
            ...[...desk].flatMap((has) => (isPart(has) ? [keyOf(has)] : [])),
            ...[...(known?.get(DESK) ?? [])].flatMap((has) =>
              !isPart(has) && isKnown(has) ? [skillKey(has)] : []
            ),
          ]
    );

  const kept = () => {
    const there = holds();

    return picks.filter((key) => !covers(there, key) && !isRefused(key));
  };

  return {
    holds,
    isRefused,
    kept,
    show,
    dialog: () => document.querySelector<HTMLElement>("dialog[open]"),
    at: () => ({
      asks,
      hasMise,
      isNew,
      isOpen,
      known,
      mayAsk,
      odd,
      sent,
      text,
    }),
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
    mise: (works: boolean) => {
      const ask = late.asks.shift();

      if (ask !== undefined && works) {
        hasMise = true;
        ask.resolve(null);
      } else {
        ask?.reject(new Error("no such file"));
      }
    },
    takes: (any: boolean) => {
      takesAny = any;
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
      const [ask] = listAsks;

      if (ask === undefined) {
        return;
      }

      const { give, name: asked } = ask;

      listAsks = listAsks.slice(1);

      if (!works) {
        give(NO_ANSWER);

        return;
      }

      const all = fleet();

      const lists = all.map(
        ([name, has]) => [name, name === "shed" ? null : toldOf(has)] as const
      );

      known = new Map(
        all.map(([name, has]) => [name, name === "shed" ? new Set() : has])
      );

      give({
        body: JSON.stringify({
          list: lists.find(([name]) => name === asked)?.[1] ?? null,
          others: lists
            .filter(([name]) => name !== asked)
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

      if (isRefused(key)) {
        return;
      }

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
          tools: [
            ...spec.tools,
            ...got.flatMap((key) =>
              key.startsWith("tool/") ? [toolOf(key.slice(5))] : []
            ),
          ],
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
  const name =
    NAMES.get(key) ?? (isOther(key) ? key.slice("tool/".length) : undefined);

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

const CHANGES = [
  "answer",
  "flip",
  "gone",
  "lists",
  "mise",
  "takes",
] as const satisfies readonly AddStep["do"][];

type Change = Extract<AddStep, { readonly do: (typeof CHANGES)[number] }>;

const isChange = (one: AddStep): one is Change =>
  CHANGES.some((each) => each === one.do);

const changeWorld = (world: World, one: Change) => {
  switch (one.do) {
    case "mise": {
      world.mise(one.works);
      break;
    }

    case "takes": {
      world.takes(one.any);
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

    default: {
      one satisfies never;
    }
  }
};

const press = async (world: World, one: Exclude<AddStep, Change>) => {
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
      await world.show(pressIt(buttonOf(world, /^Show (?:all|50 of) /u)));
      break;
    }

    case "every": {
      await world.show(pressIt(buttonOf(world, /^Show everything /u)));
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

    case "reload": {
      await world.show(pressIt(buttonOf(world, /^Load it again$/u)));
      break;
    }

    case "add": {
      await world.show(pressIt(buttonOf(world, /^Add/u)));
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
};

const play = async (world: World, one: AddStep) => {
  if (isChange(one)) {
    changeWorld(world, one);
  } else {
    await press(world, one);
  }

  await world.show();
};

const wrongPress = (world: World, before: readonly string[]) => {
  const { sent } = world.at();

  if (sent === null) {
    return null;
  }

  world.take();

  if (sent.some(world.isRefused)) {
    return "it sent a tool that the machine would refuse";
  }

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

const isGreyed = (box: HTMLInputElement) =>
  box.closest("label")?.textContent.includes("needs a newer devbox") === true &&
  box.getAttribute("aria-disabled") === "true";

const wrongOffer = (world: World) => {
  const holds = world.holds();
  const { hasMise, text } = world.at();
  const rows = offers(world);
  const keys = rows.map(({ key }) => key);

  if (keys.some((key) => covers(holds, key))) {
    return "it offers what is there already";
  }

  if (rows.some(({ box, key }) => world.isRefused(key) !== isGreyed(box))) {
    return "a row takes a tick that the machine would refuse, or none that it takes";
  }

  if (keys.some((key) => isOther(key) && !(hasMise && IN_MISE.has(key)))) {
    return "it offers a tool that is not in mise's list";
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
  ["out", "tick", "more", "every", "again", "reload", "type"].includes(
    one.do
  ) && world.dialog()?.contains(document.activeElement) === false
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
 * change what they have and get a newer or an older devbox, and the tools mise knows load late or not
 * at all. After each step: nothing is offered that the place has, or twice, or as on a machine that
 * lacks it, a tool of mise's takes a tick only where the machine takes it, nothing it refuses is sent, no answer to other words shows, what was picked is what shows as picked,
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
