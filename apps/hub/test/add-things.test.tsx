import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { useState } from "react";
import type { Root } from "react-dom/client";

import { AddThings } from "@/components/add-things";
import type { AddPlace } from "@/components/add-things";
import { lend } from "@/components/has-hub";
import { HUB_PARTS } from "@/components/hub-parts";
import { skillThing } from "@/lib/add-fleet";
import type { Machine } from "@/lib/machines";
import { SEARCH_PAUSE_MS } from "@/lib/skill-search";
import type { SkillsAnswer } from "@/lib/skills-list";
import { getHubState } from "@/lib/store";

import { thing } from "../../../packages/cli/test/support/setups";
import type { Thing } from "../../../packages/machine/src/setup";
import { button } from "./support/buttons";
import { machine } from "./support/machine";
import { listOf, refOf, told } from "./support/skills";
import { settle, step } from "./support/step";
import { toolOf } from "./support/tools";
import { typeIn } from "./support/type-in";

interface Answer {
  readonly body: string;
  readonly status: number;
}

interface Search {
  readonly skills: readonly { installs: number; ref: string }[];
}

const answered = (body: Partial<Search & SkillsAnswer>, status = 200) =>
  ({ body: JSON.stringify(body), status }) satisfies Answer;

const FOUND = {
  grill: [{ installs: 3120, ref: "acme-tools/agent-skills@grill-me" }],
  turbo: [
    { installs: 96_303, ref: "vercel/turborepo@turborepo" },
    { installs: 1, ref: "acme-tools/turbo-kit" },
  ],
};

const LISTS = {
  list: listOf([told("here", { source: "marlowe/kit" })]),
  others: [
    {
      list: listOf([
        told("knots", { source: "marlowe/kit" }),
        told("here", { source: "marlowe/kit" }),
        told("shoot-names"),
      ]),
      machine: "laptop",
      state: "current",
    },
  ],
  state: "current",
} satisfies SkillsAnswer;

let asked: string[] = [];
let answers = new Map<string, Promise<Answer>>();
let lists: Promise<Answer> = Promise.resolve(answered(LISTS));
let root: Root | null = null;
let sent: readonly string[] | null = null;
let submitted = 0;
let closed = 0;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const url = new URL(request.url);
          const query = url.searchParams.get("q");

          asked.push(`${url.pathname}${url.search}`);

          const { body, status } = await (query === null
            ? lists
            : (answers.get(query) ?? answered({ skills: [] })));

          return new window.Response(body, { status });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

lend(HUB_PARTS);

const { createRoot } = await import("react-dom/client");

beforeEach(() => {
  jest.useFakeTimers();
});

const leave = async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
};

afterEach(async () => {
  await leave();
  jest.useRealTimers();
  asked = [];
  answers = new Map();
  lists = Promise.resolve(answered(LISTS));
  sent = null;
  submitted = 0;
  closed = 0;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const LAPTOP = machine("laptop", {
  installed: {
    agents: ["codex"],
    tools: ["deno", "go", "java", "node", "uv", "zig"],
  },
  chosen: { agents: [], apps: [], skills: [], tools: [] },
});

const DESK = {
  kinds: ["agent", "app", "tool", "skill"],
  machine: "desk",
  name: "desk",
  others: { behind: null, chosen: [] },
  things: [thing("tool", "go", "Go")],
} satisfies AddPlace;

interface HarnessProps {
  machines: readonly Machine[];
  place: AddPlace;
}

const footFor = (kept: readonly Thing[]) => (
  <button
    onClick={() => {
      sent = kept.map(({ id }) => id);
    }}
    type="button"
  >
    {`Add ${kept.length}`}
  </button>
);

const doNothing = () => {
  closed += 1;
};

const Harness = ({ machines, place }: HarnessProps) => {
  const [picked, setPicked] = useState<readonly Thing[]>([]);

  return (
    <form
      action={() => {
        submitted += 1;
      }}
    >
      <AddThings
        foot={footFor}
        label="On your other machines"
        machines={machines}
        onClose={doNothing}
        onPick={setPicked}
        picked={picked}
        place={place}
        title="Add to desk"
      />
    </form>
  );
};

const show = async (
  machines: readonly Machine[] = [LAPTOP],
  place: AddPlace = DESK
) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  await step(() => {
    root?.render(<Harness machines={machines} place={place} />);
  });
  await settle();
};

const field = () => document.querySelector<HTMLInputElement>("dialog input");

const type = async (text: string) => {
  await step(() => {
    field()?.focus();
    typeIn(field(), text);
  });
};

const pause = async (ms = SEARCH_PAUSE_MS) => {
  await step(() => {
    jest.advanceTimersByTime(ms);
  });
  await settle();
};

const find = async (text: string) => {
  await type(text);
  await pause();
};

const boxes = () => [
  ...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
];

const wordsOf = (box: HTMLElement) =>
  box.closest("label")?.textContent.replaceAll(/\s+/gu, " ").trim() ?? "";

const rows = () => boxes().map(wordsOf);

const under = (label: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      `section[aria-label="${label}"] input`
    ),
  ].map(wordsOf);

const SKILLS = "Skills on skills.sh";
const THEIRS = "On your other machines";
const FROM_MISE = "Tools from mise";

const box = (text: string) => {
  const found = boxes().find((each) => wordsOf(each).startsWith(text));

  if (found === undefined) {
    throw new Error(`no row ${text} among ${rows().join(" | ")}`);
  }

  return found;
};

const tick = async (text: string) => {
  await step(() => {
    box(text).focus();
    box(text).click();
  });
};

const press = async (name: string) => {
  await step(() => {
    button(name)?.focus();
    button(name)?.click();
  });
};

const key = async (name: string) => {
  await step(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: name,
      })
    );
  });
};

const said = () => document.querySelector("dialog")?.textContent ?? "";

const chips = () =>
  [...document.querySelectorAll('ul[aria-label="Picked"] li')].map(
    ({ textContent }) => textContent.trim()
  );

const atKeys = () =>
  document.activeElement instanceof HTMLElement
    ? (document.activeElement.dataset.stop ??
      document.activeElement.getAttribute("aria-label") ??
      document.activeElement.tagName)
    : null;

describe("the dialog as it opens", () => {
  test("shows what the others have before anything is typed, asks for their lists once and ticks nothing", async () => {
    await show();

    expect(asked).toEqual(["/api/machines/desk/skills"]);
    expect(rows()).toEqual([
      "Codex OpenAI's coding agent. on laptop",
      "Node.js JavaScript, with npm. on laptop",
      "uv Python packages and projects, fast. on laptop",
      "Deno A JavaScript and TypeScript runtime. on laptop",
      "knots marlowe/kit on laptop",
    ]);
    expect(said()).toContain("1 agent, 5 tools and 2 skills");
    expect(said()).not.toContain("have nothing more");
    expect(said()).toContain(
      "shoot-names It stays on laptop, since no repo is known for it."
    );
    expect(boxes().some(({ checked }) => checked)).toBe(false);
    expect(document.activeElement).toBe(field());
    expect(said()).toContain("Only the words you type here leave the hub.");
  });

  test("puts the rest of a kind in place, and the keyboard on the first of it", async () => {
    await show();
    await press("Show all 5 tools");

    expect(rows()).toHaveLength(1 + 5 + 1);
    expect(atKeys()).toBe("tool/java");
  });

  test("shows the first of a kind again once other words were typed", async () => {
    await show();
    await press("Show all 5 tools");
    await type("k");
    await type("");

    expect(button("Show all 5 tools")).toBeDefined();
  });

  test("shows all that devbox installs once a person asks", async () => {
    await show();

    expect(said()).not.toContain("Grok Build");

    await press("Show everything on devbox's own list");

    expect(rows().length).toBeGreaterThan(20);
    expect(rows().join(" ")).toContain("Grok Build");
    expect(rows().filter((row) => row.startsWith("Codex "))).toHaveLength(1);
  });

  test("says first that the others have nothing more, then shows all there is", async () => {
    lists = Promise.resolve(answered({ ...LISTS, others: [] }));
    await show([{ ...LAPTOP, installed: { agents: [], tools: ["go"] } }]);

    const list = document.querySelector("dialog[open] section")?.parentElement;

    expect(list?.firstElementChild?.textContent).toBe(
      "Your other machines have nothing more."
    );
    expect(rows().join(" ")).toContain("Grok Build");

    await type("grok");

    expect(said()).not.toContain("have nothing more");
  });

  test("says that it reads the lists, and moves nothing that stood there when they come", async () => {
    const late = Promise.withResolvers<Answer>();

    lists = late.promise;
    await show([
      {
        ...LAPTOP,
        chosen: {
          agents: [],
          apps: [],
          skills: [refOf("marlowe/kit@knots")],
          tools: [],
        },
      },
    ]);

    const before = rows();

    expect(said()).toContain("Reading which skills your machines have…");
    expect(before).toHaveLength(4);

    await step(() => {
      late.resolve(answered(LISTS));
    });
    await settle();

    expect(rows().slice(0, 4)).toEqual(before);
    expect(rows()).toHaveLength(5);
    expect(said()).not.toContain("Reading which");
  });

  test("says when the hub gave no lists, still offers the rest, and asks again by a press", async () => {
    lists = Promise.resolve(answered({}, 503));

    await show([
      machine("laptop", {
        chosen: {
          agents: [],
          apps: [],
          skills: [refOf("marlowe/kit@chosen")],
          tools: [],
        },
        installed: { agents: ["codex"], tools: [] },
      }),
    ]);

    expect(said()).toContain(
      "The hub did not say which skills your machines have"
    );
    expect(said()).toContain("desk did not say which skills are on it");
    expect(rows().map((row) => row.split(" ")[0])).toEqual(["Codex", "chosen"]);

    lists = Promise.resolve(answered(LISTS));
    await press("Try again");
    await settle();

    expect(rows().map((row) => row.split(" ")[0])).toEqual(["Codex", "knots"]);
    expect(said()).not.toContain("The hub did not say");
  });

  test("asks nobody for lists where the place takes no skill, or there is no other machine", async () => {
    await show([LAPTOP], { ...DESK, kinds: ["agent", "app", "tool"] });

    expect(said()).not.toContain("skills.sh");

    await leave();
    await show([]);

    expect(asked).toEqual([]);
    expect(rows()).toHaveLength(6 + 7 + 10);
  });
});

describe("what a person types", () => {
  test("takes the answer to the words before it out of the list at once", async () => {
    answers.set("turbo", Promise.resolve(answered({ skills: FOUND.turbo })));
    await show();
    await type("turbo");
    await pause();

    expect(under(SKILLS)).toHaveLength(2);

    await type("turb");

    expect(under(SKILLS)).toEqual([]);
    expect(said()).toContain("Searching skills.sh…");
  });

  test("goes to skills.sh once typing pauses, and nothing else does", async () => {
    answers.set("turbo", Promise.resolve(answered({ skills: FOUND.turbo })));
    await show();
    await type("t");
    await pause();
    await type("turbo");

    expect(asked).toEqual(["/api/machines/desk/skills"]);

    await pause();
    await tick("turborepo");
    await tick("turbo-kit");

    expect(asked).toEqual(["/api/machines/desk/skills", "/api/skills?q=turbo"]);
    expect(under(SKILLS)).toEqual([
      "turborepo vercel/turborepo 96k installs",
      "turbo-kit acme-tools/turbo-kit, every skill 1 install",
    ]);
    expect(document.querySelectorAll("img")).toHaveLength(0);
    expect(location.href).toBe("https://hub.example.com/");
    expect(localStorage).toHaveLength(0);
  });

  test("leaves what stood there in its place when skills.sh answers", async () => {
    const turbo = Promise.withResolvers<Answer>();

    answers.set("kn", turbo.promise);
    await show();
    await find("kn");

    expect(under(THEIRS)).toEqual(["knots marlowe/kit on laptop"]);
    expect(said()).toContain("Searching skills.sh…");

    const before = rows();

    await step(() => {
      turbo.resolve(
        answered({
          skills: [
            { installs: 9, ref: "marlowe/kit@knots" },
            { installs: 3, ref: "marlowe/kit@here" },
            { installs: 2, ref: "fennel/craft@knit" },
          ],
        })
      );
    });
    await settle();

    expect(rows()).toEqual([...before, "knit fennel/craft 2 installs"]);
    expect(said()).toContain("desk has here from marlowe/kit already.");
    expect(said()).not.toContain("Searching");
  });

  test("a late answer never replaces a newer one", async () => {
    const turbo = Promise.withResolvers<Answer>();

    answers.set("turbo", turbo.promise);
    answers.set("grill", Promise.resolve(answered({ skills: FOUND.grill })));
    await show();
    await find("turbo");
    await find("grill");
    await step(() => {
      turbo.resolve(answered({ skills: FOUND.turbo }));
    });
    await settle();

    expect(rows()).toEqual(["grill-me acme-tools/agent-skills 3.1k installs"]);
  });

  test("offers a skill named in full while skills.sh is down, and says so in its own words", async () => {
    answers.set("acme/kit@lint", Promise.resolve(answered({}, 502)));
    await show();
    await type("acme/kit@lint");

    expect(rows()).toEqual(["lint acme/kit"]);

    await pause();

    expect(rows()).toEqual(["lint acme/kit"]);
    expect(said()).toContain("skills.sh is not answering.");
  });

  test("says when skills.sh is slow, and when it has nothing", async () => {
    const { promise } = Promise.withResolvers<Answer>();

    answers.set("turbo", promise);
    await show();
    await find("turbo");
    await pause(4000);

    expect(said()).toContain("skills.sh is slow to answer.");

    await find("zzz");

    expect(said()).toContain(
      "Nothing matches “zzz”. Name a skill as owner/repo or owner/repo@skill."
    );
    expect(said()).not.toContain("slow");

    await find("codex");

    expect(under(THEIRS)).toHaveLength(1);
    expect(said()).toContain("skills.sh has nothing more for “codex”.");
  });

  test("an ended session signs the page out, and the dialog says why there is no answer", async () => {
    answers.set("turbo", Promise.resolve(answered({}, 401)));
    await show();
    await find("turbo");

    expect(getHubState().status).toBe("signed-out");
    expect(said()).toContain("You are signed out of this hub");
  });

  test("names what is there already before the answer comes", async () => {
    await show();
    await type("go");

    expect(said()).toContain("desk has Go already.");
    expect(rows().some((row) => row.startsWith("Go "))).toBe(false);
  });

  test("names once what the place both has and was asked to get", async () => {
    await show([LAPTOP], { ...DESK, things: [...DESK.things, ...DESK.things] });
    await type("go");

    expect(said()).toContain("desk has Go already.");
  });
});

describe("the tools mise knows", () => {
  const TAKES = {
    ...LAPTOP,
    chosen: { agents: [], anyTool: true, apps: [], skills: [], tools: [] },
    installed: {
      agents: [],
      tools: ["go", "jq", "rg", "not-in-mise"].map(toolOf),
    },
  } satisfies Machine;

  const BEHIND = { ...DESK, others: { behind: "desk", chosen: [] } };

  test("are found by a command, best first, and no word of it goes anywhere but to skills.sh", async () => {
    await show();
    await type("rg");

    expect(under(FROM_MISE)[0]).toMatch(/^ripgrep ripgrep recursively/u);
    expect(asked).toEqual(["/api/machines/desk/skills"]);
  });

  test("are none of them there before a person types", async () => {
    await show();
    await press("Show everything on devbox's own list");

    expect(under(FROM_MISE)).toEqual([]);
  });

  test("show eight, then fifty, and say how many more there are", async () => {
    await show();
    await type("a");

    expect(under(FROM_MISE)).toHaveLength(8);

    const more = [...document.querySelectorAll("button")].find(
      ({ textContent }) => /^Show 50 of \d+ tools$/u.test(textContent)
    );

    await step(() => {
      more?.focus();
      more?.click();
    });

    expect(under(FROM_MISE)).toHaveLength(50);
    expect(said()).toMatch(/ more tools Type more of a name/u);
    expect(document.activeElement).toBe(
      document.querySelectorAll(
        `section[aria-label="${FROM_MISE}"] input`
      )[8] ?? null
    );
  });

  test("say why a tool that only a plugin installs is not among them", async () => {
    await show();
    await type("lua");

    expect(said()).toContain(
      "lua mise installs it only with a plugin, and devbox runs none."
    );
  });

  test("have a tool that a plugin installs first, since mise has another way", async () => {
    await show();
    await type("neovim");

    expect(said()).toContain("neovim");
    expect(said()).not.toContain("with a plugin");
  });

  test("that another machine has are offered with it, also by hand and by a second name", async () => {
    await show([TAKES]);

    const [jq, ripgrep, ...others] = under(THEIRS);

    expect(jq).toMatch(/^jq .* on laptop$/u);
    expect(ripgrep).toMatch(/^ripgrep .* on laptop$/u);
    expect(others).toEqual(["knots marlowe/kit on laptop"]);

    await type("rg");

    expect(under(THEIRS)[0]).toMatch(/^ripgrep /u);
    expect(rows().filter((row) => row.startsWith("ripgrep "))).toHaveLength(1);
  });

  test("are not offered where the place has them by a second name", async () => {
    await show([TAKES], {
      ...DESK,
      things: [...DESK.things, thing("tool", "rg", "rg")],
    });
    await type("rg");

    expect(said()).toContain("desk has ripgrep already.");
    expect(rows().some((row) => row.startsWith("ripgrep "))).toBe(false);
  });

  test("take no tick where the devbox is too old, which one sentence says with the way out", async () => {
    await show([TAKES], BEHIND);
    await type("rg");
    await tick("ripgrep");

    expect(chips()).toEqual([]);
    expect(box("ripgrep").getAttribute("aria-disabled")).toBe("true");
    expect(wordsOf(box("ripgrep"))).toEndWith("older devbox");

    const why = box("ripgrep").getAttribute("aria-describedby") ?? "";

    expect(document.querySelector(`[id="${why}"]`)?.textContent).toBe(
      "desk runs an older devbox, which takes only the tools on devbox's own list. Run devbox update on desk first."
    );

    await press("Add 0");

    expect(sent).toEqual([]);
  });

  test("can be picked once the machine has a newer devbox, and one picked goes when it has an older one", async () => {
    await show([], BEHIND);
    await type("rg");
    await show([]);
    await tick("ripgrep");

    expect(chips()).toEqual(["ripgrep"]);
    expect(said()).toContain(
      "A tool runs as you. mise gets ripgrep from where its makers publish it, and what it checks of the download depends on the tool."
    );

    await show([], BEHIND);
    await press("Add 0");

    expect(sent).toEqual([]);
  });

  test("have no room beside a list that is full", async () => {
    const chosen = Array.from({ length: 16 }, (_, at) =>
      thing("tool", `${"x".repeat(60)}${at + 10}`)
    );

    await show([], { ...DESK, others: { behind: null, chosen } });
    await type("ripgrep");
    await tick("ripgrep");
    await type("prettier");
    await tick("prettier");

    expect(chips()).toEqual(["ripgrep"]);
    expect(said()).toContain(
      "has as many tools from mise as one machine takes"
    );
    expect(wordsOf(box("prettier"))).toEndWith("no room");
  });
});

describe("what is picked", () => {
  test("stays and shows while something else is typed, and a press sends exactly that", async () => {
    answers.set("grill", Promise.resolve(answered({ skills: FOUND.grill })));
    await show();
    await tick("knots");
    await tick("uv");
    await find("grill");
    await tick("grill-me");

    expect(chips()).toEqual(["knots", "uv", "grill-me"]);
    expect(said()).toContain(
      "Your agents do what a skill says. These are from marlowe/kit and acme-tools/agent-skills."
    );

    await press("Add 3");

    expect(sent).toEqual([
      "marlowe/kit@knots",
      "uv",
      "acme-tools/agent-skills@grill-me",
    ]);
  });

  test("comes out again by one press, which leaves the keyboard on the next one", async () => {
    await show();
    await tick("knots");
    await tick("uv");
    await press("Take knots from marlowe/kit out");

    expect(chips()).toEqual(["uv"]);
    expect(box("knots").checked).toBe(false);
    expect(atKeys()).toBe("Take uv out");

    await press("Take uv out");

    expect(document.activeElement).toBe(field());
  });

  test("shows a skill that comes with its whole repo as ticked, and lets no one take it alone", async () => {
    await show();
    await tick("knots");
    await type("marlowe/kit");
    await tick("kit marlowe/kit, every skill");

    expect(chips()).toEqual(["kit marlowe/kit, every skill"]);
    expect(button("Take every skill from marlowe/kit out")).toBeDefined();

    await type("");

    expect(box("knots").checked).toBe(true);
    expect(wordsOf(box("knots"))).toContain("with its whole repo");

    await tick("knots");
    await press("Add 1");

    expect(sent).toEqual(["marlowe/kit"]);
  });

  test("says of two skills with one name whose they are, before and after a press", async () => {
    await show();
    await type("fennel/craft@knots");
    await tick("knots fennel/craft");
    await type("");

    expect(wordsOf(box("knots"))).toContain(
      "You picked another knots, from fennel/craft."
    );

    await tick("knots");

    expect(chips()).toEqual(["knots fennel/craft", "knots marlowe/kit"]);
  });

  test("loses what the place got in the meantime, with its row", async () => {
    await show();
    await tick("knots");
    await tick("uv");
    await show([LAPTOP], {
      ...DESK,
      things: [...DESK.things, skillThing(refOf("marlowe/kit@knots"))],
    });

    expect(chips()).toEqual(["uv"]);
    expect(rows().some((row) => row.startsWith("knots"))).toBe(false);

    await press("Add 1");

    expect(sent).toEqual(["uv"]);
  });

  test("keeps what came from a machine that is gone", async () => {
    await show();
    await tick("knots");
    await show([]);

    expect(chips()).toEqual(["knots"]);
    expect(rows().some((row) => row.startsWith("knots"))).toBe(false);
  });
});

describe("the keyboard", () => {
  test("goes down into the list, back up from its first row, and Enter in the field sends nothing", async () => {
    await show();
    await key("ArrowDown");

    expect(atKeys()).toBe("agent/codex");

    await key("ArrowUp");

    expect(document.activeElement).toBe(field());

    await key("Enter");

    expect(submitted).toBe(0);
    expect(closed).toBe(0);
  });

  test("is not lost with the row it stood on", async () => {
    await show();
    await step(() => {
      box("knots").focus();
    });
    await show([LAPTOP], {
      ...DESK,
      things: [...DESK.things, skillThing(refOf("marlowe/kit@knots"))],
    });

    expect(atKeys()).toBe("agent/codex");
  });
});
