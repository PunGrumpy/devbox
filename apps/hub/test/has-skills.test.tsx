import { afterEach, describe, expect, jest, test } from "bun:test";

import { hasPart } from "@/components/has-part";
import type { Machine } from "@/lib/machines";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import { agree, button, press, question } from "./support/buttons";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { refOf } from "./support/skills";
import { settle, settledStep, step } from "./support/step";
import { typeIn } from "./support/type-in";

const HERE = "#/machines/edge-7/users";
const LIST = "/api/machines/edge-7/skills";

await hasPart.ask();

type Told = SkillsList["skills"][number];

const told = (name: string, over: Partial<Told> = {}) =>
  ({
    name,
    broken: null,
    description: `Helps with ${name}.`,
    hashes: ["aaaaaaaa"],
    isCut: false,
    seenBy: [0, 1],
    source: null,
    ...over,
  }) satisfies Told;

const REV = "a1b2c3d4e5f6";
const NEXT = "b1b2c3d4e5f6";

const listOf = (skills: Told[], over: Partial<SkillsList> = {}) =>
  ({
    skills,
    accounts: ["claudeAgent", "claudeAgent_2"],
    knowsSources: true,
    left: 0,
    readAt: "2026-12-28T10:00:00.000Z",
    rev: REV,
    ...over,
  }) satisfies SkillsList;

const KNOTS = [
  told("knots", { seenBy: [0], source: "marlowe/kit" }),
  told("tides", { source: "marlowe/kit" }),
  ...Array.from({ length: 12 }, (_, at) => told(`sheet-${at}`)),
  told("old", { broken: "gone", description: null, hashes: [], seenBy: [] }),
];

let answer: SkillsAnswer | null = null;
let asked: string[] = [];
let sent: string[] = [];

const { show } = livePage(1280, 900, async (path, { body, method, url }) => {
  asked.push(url);

  if (method === "POST") {
    sent.push(body);

    return await Promise.resolve({
      body: JSON.stringify({ run: "20261202T102001000Z-new000" }),
      status: 202,
    });
  }

  return path === LIST && answer !== null
    ? { body: JSON.stringify(answer), status: 200 }
    : null;
});

afterEach(() => {
  answer = null;
  asked = [];
  sent = [];
});

const SUMMARY = {
  broken: 1,
  count: 14,
  repos: 1,
  rev: REV,
  unlisted: 0,
  unread: 0,
  unseen: { claudeAgent_2: 1 },
  unsourced: 12,
} satisfies NonNullable<Machine["skills"]>;

const has = (over: Partial<Machine> = {}) =>
  machine("edge-7", {
    chosen: { agents: ["claude"], apps: [], skills: [], tools: [] },
    installed: { agents: ["claude"], tools: [] },
    skills: SUMMARY,
    ...over,
  });

const untold = (over: Partial<Machine> = {}) => {
  const { skills: _skills, ...rest } = has(over);

  return rest satisfies Machine;
};

const says = (
  list: SkillsList | null,
  state: SkillsAnswer["state"] = "current",
  others: SkillsAnswer["others"] = []
) => {
  answer = { list, others, state };
};

const asks = () => asked.filter((url) => new URL(url).pathname === LIST);

const panel = () =>
  [...document.querySelectorAll("section")].find(
    (each) => each.querySelector("h2")?.textContent === "What edge-7 has"
  );

const said = () => panel()?.textContent ?? "";

const headOf = (label: string) =>
  [
    ...(panel()?.querySelectorAll<HTMLElement>("button[aria-expanded]") ?? []),
  ].find(({ textContent }) => textContent?.includes(label));

const open = async (label = "Skills") => {
  await settledStep(() => {
    headOf(label)?.focus();
    headOf(label)?.click();
  });
  await settle();
};

const rows = (label = "Skills") =>
  [...(panel()?.querySelectorAll(`ul[aria-label="${label}"] > li`) ?? [])].map(
    (row) => row.querySelector("bdi")?.textContent ?? ""
  );

const field = () =>
  panel()?.querySelector<HTMLInputElement>("[data-tool-search]") ?? null;

const PAUSE_MS = 120;

const untilPause = async (run: () => void) => {
  jest.useFakeTimers();
  await step(run);
  await step(() => {
    jest.advanceTimersByTime(PAUSE_MS);
  });
  jest.useRealTimers();
  await settle();
};

const find = async (text: string) => {
  await untilPause(() => {
    field()?.focus();
    typeIn(field(), text);
  });
};

const filters = () =>
  [
    ...(panel()?.querySelectorAll<HTMLElement>("fieldset [data-tab]") ?? []),
  ].map(({ textContent }) => textContent);

const choose = async (label: string) => {
  await settledStep(() => {
    const tab = [
      ...(panel()?.querySelectorAll<HTMLElement>("fieldset [data-tab]") ?? []),
    ].find(({ textContent }) => textContent?.startsWith(label));

    tab?.focus();
    tab?.click();
  });
};

const choice = async (label: string) => {
  await settledStep(() => {
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find(({ textContent }) => textContent === label)
      ?.click();
  });
  await settledStep();
};

const REST_MS = 150;

const moves = (type: string) => {
  headOf("Skills")?.dispatchEvent(
    new PointerEvent(type, { bubbles: true, pointerType: "mouse" })
  );
};

const rest = async (ms: number) => {
  jest.useFakeTimers();
  await step(() => {
    moves("pointerover");
    jest.advanceTimersByTime(ms);
    moves("pointerout");
    jest.advanceTimersByTime(REST_MS);
  });
  jest.useRealTimers();
  await settle();
};

describe("the list of a machine's skills", () => {
  test("is asked for once a person opens the row, and not before", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await settle();

    expect(asks()).toEqual([]);

    await open();

    expect(asks()).toHaveLength(1);

    await open();
    await open();

    expect(asks()).toHaveLength(1);
  });

  test("is asked for when a mouse rests on the row, and not when it passes over", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await rest(REST_MS - 1);

    expect(asks()).toEqual([]);

    await rest(REST_MS);

    expect(asks()).toHaveLength(1);
  });

  test("comes in groups that open to their skills", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();

    expect(rows("marlowe/kit")).toEqual([]);

    await open("marlowe/");

    expect(rows("marlowe/kit")).toEqual(["knots", "tides"]);
    expect(said()).toContain("not seen by claudeAgent_2");
    expect(said()).toContain("Helps with tides.");
  });

  test("has no groups, no bar and no filters for a dozen or fewer", async () => {
    says(listOf(KNOTS.slice(0, 3)));
    await show(HERE, [has()]);
    await open();

    expect(rows()).toEqual(["knots", "sheet-0", "tides"]);
    expect(field()).toBeNull();
    expect(filters()).toEqual([]);
  });

  test("keeps the last letters of a name that is cut", async () => {
    says(listOf([told("tides")]));
    await show(HERE, [has()]);
    await open();

    const name = panel()?.querySelector("[data-row='skill tides'] .kept");

    expect(name?.firstChild).toBeInstanceOf(Text);
    expect(name?.textContent).toBe("tides");
  });

  test("shows what others wrote as text", async () => {
    const mean = "<img src=x onerror=alert(1)> **bold** [a](javascript:b)";

    says(listOf([told("knots", { description: mean })]));
    await show(HERE, [has()]);
    await open();

    expect(said()).toContain(mean);
    expect(
      panel()?.querySelector("img, strong, a[href^=javascript]")
    ).toBeNull();
  });
});

describe("the search over a machine's skills", () => {
  test("goes over names, repos and what they are for, and sends nothing", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();

    const before = asked.length;

    await find("marlowe");

    expect(rows()).toEqual(["knots", "tides"]);

    await find("with sheet-1");

    expect(rows()).toEqual(["sheet-1", "sheet-10", "sheet-11"]);
    expect(asked.slice(before)).toEqual([]);
    expect(location.href).not.toContain("sheet");
    expect(
      [localStorage, sessionStorage].flatMap(Object.entries).join(" ")
    ).not.toContain("sheet");
    expect(said()).not.toContain("skills.sh");
  });

  test("keeps the groups a person opened, and the focus, when it is cleared", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();
    await open("marlowe/");
    await find("nothing like it");

    expect(said()).toContain("No skill here holds “nothing like it”.");

    await untilPause(() => {
      button("Clear the search")?.click();
    });

    expect(document.activeElement).toBe(field());
    expect(rows("marlowe/kit")).toEqual(["knots", "tides"]);
    expect(headOf("marlowe/")?.getAttribute("aria-expanded")).toBe("true");
  });

  test("a filter has its count, and one with nothing is not there", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();

    expect(filters()).toEqual([
      "All 15",
      "No source 12",
      "Not seen 1",
      "Broken 1",
    ]);

    await choose("Broken");

    expect(rows()).toEqual(["old"]);
    expect(said()).toContain("It is a link to a folder that is gone.");
  });

  test("Show them sets the filter of its line, and takes it back", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();
    await press("Show it");

    expect(rows()).toEqual(["knots"]);

    await press("Show all");

    expect(rows()).toEqual([]);
    expect(headOf("marlowe/")).toBeDefined();
  });

  test("draws some of a long list, and more of it when asked, at the first new one", async () => {
    says(
      listOf(
        Array.from({ length: 200 }, (_, at) =>
          told(`word-${String(at).padStart(3, "0")}`)
        )
      )
    );
    await show(HERE, [has()]);
    await open();
    await find("word");

    expect(rows()).toHaveLength(24);

    await press("Show 96 more of 200 skills");

    expect(rows()).toHaveLength(120);
    expect(
      document.activeElement?.closest("li")?.querySelector("bdi")?.textContent
    ).toBe("word-024");

    await press("Show all 200 skills");

    expect(rows()).toHaveLength(200);
    expect(button("Show all 200 skills")).toBeUndefined();
  });
});

const change = async (skills: Told[]) => {
  says(listOf(skills, { rev: NEXT }));
  await show(HERE, [has({ skills: { ...SUMMARY, rev: NEXT } })]);
  await settle();
};

describe("a list that changes while a person reads", () => {
  test("is asked for again when the machine says that it has another", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();
    await open("marlowe/");
    await change([...KNOTS, told("charts", { source: "marlowe/kit" })]);

    expect(asks()).toHaveLength(2);
    expect(rows("marlowe/kit")).toEqual(["charts", "knots", "tides"]);
  });

  test("still draws the last one that was drawn, under the new ones", async () => {
    const many = Array.from({ length: 40 }, (_, at) =>
      told(`sheet-${at + 10}`)
    );

    says(listOf(many));
    await show(HERE, [has()]);
    await open();
    await choose("No source");

    expect(rows().at(-1)).toBe("sheet-33");

    await change([told("aa-one"), told("aa-two"), ...many]);

    expect(rows().slice(0, 2)).toEqual(["aa-one", "aa-two"]);
    expect(rows().at(-1)).toBe("sheet-33");
  });

  test("keeps the filter that is now empty, with the focus on it", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();
    await choose("Broken");
    await change(KNOTS.slice(0, -1));

    expect(filters()).toContain("Broken 0");
    expect(document.activeElement?.textContent).toBe("Broken 0");
    expect(said()).toContain("None now.");

    await press("Show all");

    expect(filters()).not.toContain("Broken 0");
    expect(document.activeElement).not.toBe(document.body);
  });

  test("puts the focus on the list when the row that had it is gone", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has()]);
    await open();
    await open("marlowe/");
    await step(() => {
      panel()
        ?.querySelector<HTMLElement>('ul[aria-label="marlowe/kit"] button')
        ?.focus();
    });
    await change(KNOTS.slice(1));

    expect(document.activeElement?.getAttribute("aria-label")).toBe("Skills");
  });
});

describe("what devbox put there", () => {
  const CHOSEN = {
    chosen: {
      agents: ["claude"],
      apps: [],
      skills: [refOf("marlowe/kit@knots"), refOf("marlowe/kit@charts")],
      tools: [],
    },
  } satisfies Partial<Machine>;

  test("has a menu that takes it off, and nothing else has one", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has(CHOSEN)]);
    await open();
    await open("marlowe/");

    expect(button("More actions for knots")).toBeDefined();
    expect(button("More actions for tides")).toBeUndefined();

    await press("More actions for knots");
    await choice("Take it off…");

    expect(question()?.textContent).toContain(
      "Take knots from marlowe/kit off edge-7?"
    );

    await agree();

    expect(sent.join("\n")).toContain("marlowe/kit@charts");
    expect(sent.join("\n")).not.toContain("knots");
  });

  test("and is not in its folders shows apart", async () => {
    says(listOf(KNOTS));
    await show(HERE, [has(CHOSEN)]);
    await open();

    expect(said()).toContain("Chosen for edge-7, and not in its folders yet.");
    expect(button("More actions for charts")).toBeDefined();
  });

  test("goes as a whole where its repo was chosen whole, and the menu says so", async () => {
    says(listOf(KNOTS));
    await show(HERE, [
      has({
        chosen: { ...CHOSEN.chosen, skills: [refOf("marlowe/kit")] },
      }),
    ]);
    await open();
    await open("marlowe/");
    await press("More actions for tides");
    await choice("Take every skill in marlowe/kit off…");

    expect(question()?.textContent).toContain("every skill in marlowe/kit");
  });
});

describe("a machine whose skills the hub cannot name now", () => {
  test("that is off shows its last list with its age, and changes nothing", async () => {
    says(
      listOf(KNOTS, {
        readAt: new Date(Date.now() - 50 * 3_600_000).toISOString(),
      }),
      "untold"
    );
    await show(HERE, [
      untold({
        chosen: null,
        lastHeard: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        spoke: null,
        state: "offline",
      }),
    ]);

    expect(headOf("Skills")?.textContent).toBe(
      "Skills  As the hub read them last."
    );

    await open();
    await open("marlowe/");

    expect(said()).toContain(
      "edge-7 is off. These are the ones it had 2d ago."
    );
    expect(rows("marlowe/kit")).toEqual(["knots", "tides"]);
    expect(headOf("Skills")?.textContent).toContain("14");
    expect(button("Add")).toBeUndefined();
    expect(button("More actions for knots")).toBeUndefined();
  });

  test("says that the answer did not come, and asks again", async () => {
    await show(HERE, [has()]);
    await open();

    expect(said()).toContain("The hub did not say which skills edge-7 has.");
    expect(said()).not.toContain("No skill");

    says(listOf(KNOTS));
    await press("Try again");
    await settle();

    expect(headOf("marlowe/")).toBeDefined();
    expect(document.activeElement).toBe(headOf("Skills") ?? null);
  });

  test("says what to update", async () => {
    says(null, "not-allowed");
    await show(HERE, [has()]);
    await open();

    expect(said()).toContain("The devboxd on edge-7 does not let the hub ask");
    expect(
      [...(panel()?.querySelectorAll("a") ?? [])].map(
        ({ textContent }) => textContent
      )
    ).toContain("Update devboxd");
  });

  test("says that an older devbox cannot tell, and shows what was chosen", async () => {
    says(null, "untold");
    await show(HERE, [
      untold({
        chosen: {
          agents: ["claude"],
          apps: [],
          skills: [refOf("marlowe/kit@knots")],
          tools: [],
        },
      }),
    ]);
    await open();

    expect(said()).toContain(
      "edge-7 runs an older devbox that cannot say which skills it has."
    );
    expect(said()).toContain("Chosen for edge-7.");
    expect(said()).toContain("marlowe/kit");
  });

  test("says how many a full list leaves out", async () => {
    says(listOf(KNOTS, { left: 28 }));
    await show(HERE, [has()]);
    await open();

    expect(said()).toContain("The last 28 by name are not here.");
  });
});
