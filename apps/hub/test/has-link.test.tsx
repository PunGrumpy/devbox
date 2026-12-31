import { afterEach, describe, expect, jest, test } from "bun:test";

import { z } from "zod";

import { skillPart } from "@/components/has-own";
import { hasPart } from "@/components/has-part";
import type { LinkAsk } from "@/lib/link-ops";
import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";
import { SOON_MS } from "@/lib/skills-list";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import { button, press } from "./support/buttons";
import { livePage } from "./support/live-page";
import { allowing, machine } from "./support/machine";
import { listOf, told } from "./support/skills";
import { settle, settledStep } from "./support/step";

const HERE = "#/machines/edge-7/users";
const LIST = "/api/machines/edge-7/skills";
const LINK = "/api/machines/edge-7/link";
const REVS = ["a1b2c3d4e5f6", "b1b2c3d4e5f6", "c1b2c3d4e5f6", "d1b2c3d4e5f6"];

const WEDGED = "wedged";

const HTTP_OK = 200;
const HTTP_CHANGED = 412;
const HTTP_BAD_GATEWAY = 502;

await hasPart.ask();

await skillPart().ask();

type Told = SkillsList["skills"][number];

const placesSchema = z.union([z.literal("all"), z.array(z.number())]);

const askSchema = z.strictObject({
  accounts: placesSchema,
  act: z.enum(["link", "unlink"]),
  list: z.string(),
  skills: placesSchema,
});

const missed = (name: string, seenBy: number[]) =>
  told(name, { canLink: true, linkedFor: [], seenBy });

const MANY = [
  missed("knots", [0]),
  missed("tides", [0, 1]),
  told("notes", { canLink: false, linkedFor: [], seenBy: [2] }),
  ...Array.from({ length: 24 }, (_, at) => missed(`sheet-${at}`, [0, 1, 2])),
];

const ACCOUNTS = ["claudeAgent", "claudeAgent_2", "claudeAgent_3"];

let skills: Told[] = [];
let accounts = ACCOUNTS;
let turn = 0;
let state: SkillsAnswer["state"] = "current";
let refusal: { error: string; status: number } | null = null;
let sent: LinkAsk[] = [];
let reads = 0;
let held: Promise<null> | null = null;

const listNow = () =>
  listOf(skills, { accounts, rev: REVS[turn % REVS.length] ?? "" });

const isIn = (places: LinkAsk["skills"], at: number) =>
  places === "all" || places.includes(at);

const obey = ({ accounts: whose, act, skills: which }: LinkAsk) => {
  const counts = new Map<number, number>();
  let done = 0;

  skills = skills.map((skill, index) => {
    const { canLink = false, linkedFor = [], name, seenBy } = skill;

    const places = accounts.keys().filter((at) => {
      const isDue =
        act === "link"
          ? canLink && name !== WEDGED && !seenBy.includes(at)
          : linkedFor.includes(at);

      return isIn(which, index) && isIn(whose, at) && isDue;
    });

    const changed = new Set(places);

    for (const at of changed) {
      counts.set(at, (counts.get(at) ?? 0) + 1);
    }

    done += changed.size === 0 ? 0 : 1;

    return act === "link"
      ? {
          ...skill,
          linkedFor: [...linkedFor, ...changed],
          seenBy: [...seenBy, ...changed],
        }
      : {
          ...skill,
          linkedFor: linkedFor.filter((at) => !changed.has(at)),
          seenBy: seenBy.filter((at) => !changed.has(at)),
        };
  });
  turn += 1;

  return {
    act,
    accounts: [...counts].map(([at, count]) => ({ at, count })),
    left: {},
    skills: done,
  };
};

const { leave, show } = livePage(1280, 900, async (path, { body, method }) => {
  if (path === LINK && method === "POST") {
    const asked = askSchema.parse(JSON.parse(body));

    sent.push(asked);
    await held;

    return refusal === null
      ? { body: JSON.stringify(obey(asked)), status: HTTP_OK }
      : {
          body: JSON.stringify({ error: refusal.error }),
          status: refusal.status,
        };
  }

  if (path === LIST) {
    reads += 1;

    return {
      body: JSON.stringify({
        list: listNow(),
        others: [],
        state,
      } satisfies SkillsAnswer),
      status: HTTP_OK,
    };
  }

  return null;
});

afterEach(() => {
  skills = [];
  accounts = ACCOUNTS;
  turn = 0;
  state = "current";
  refusal = null;
  sent = [];
  reads = 0;
  held = null;
});

const SUMMARY = {
  broken: 0,
  count: 27,
  repos: 0,
  rev: "a1b2c3d4e5f6",
  unlisted: 0,
  unread: 0,
  unseen: { claudeAgent_2: 1 },
  unsourced: 27,
} satisfies NonNullable<Machine["skills"]>;

const has = (over: Partial<Machine> = {}) =>
  machine("edge-7", {
    chosen: { agents: ["claude"], apps: [], skills: [], tools: [] },
    installed: { agents: ["claude"], tools: [] },
    skills: SUMMARY,
    ...over,
  });

const panel = () =>
  [...document.querySelectorAll("section")].find(
    (each) => each.querySelector("h2")?.textContent === "What edge-7 has"
  );

const said = () => panel()?.textContent ?? "";

const look = async (some: Told[], over: Partial<Machine> = {}, role?: Role) => {
  skills = some;
  await show(HERE, [has(over)], [], "signed-in", role);
  await settle();
  await settledStep(() => {
    [...(panel()?.querySelectorAll<HTMLElement>("button[aria-expanded]") ?? [])]
      .find(({ textContent }) => textContent?.startsWith("Skills"))
      ?.click();
  });
  await settle();
};

const pressAndWait = async (name: string) => {
  await press(name);
  await settle();
};

const pressesIn = (box: Element | null | undefined) =>
  [...(box?.querySelectorAll("button") ?? [])].flatMap(({ textContent }) =>
    /^(?:Link|Take back)/u.test(textContent ?? "") ? [textContent ?? ""] : []
  );

const presses = () => pressesIn(panel());

const dialog = () => document.querySelector("dialog[open]");

const own = () => pressesIn(dialog());

const lines = () =>
  [
    ...(panel()?.querySelectorAll(
      'ul[aria-label="Accounts to link skills for"] > li'
    ) ?? []),
  ].map((line) => line.querySelector("bdi")?.textContent ?? "");

const holdAnswer = () => {
  const gate = Promise.withResolvers<null>();

  held = gate.promise;

  return () => {
    gate.resolve(null);
  };
};

describe("a press for one account", () => {
  test("asks for its place in the list the person saw, and names nothing", async () => {
    await look(MANY);
    await pressAndWait("Link 2 for claudeAgent_3");

    expect(sent).toEqual([
      { accounts: [2], act: "link", list: "a1b2c3d4e5f6", skills: "all" },
    ]);
  });

  test("says what came of it beside the name, with Take back under the focus", async () => {
    await look(MANY);
    await pressAndWait("Link 2 for claudeAgent_3");

    expect(said()).toContain(
      "Sees 2 more skills. Open sessions pick them up too."
    );
    expect(document.activeElement?.textContent).toBe(
      "Take back 2 from claudeAgent_3"
    );
    expect(presses()).toEqual([
      "Link it",
      "Take back 2 from claudeAgent_3",
      "Link 1 for claudeAgent_2",
    ]);
  });

  test("moves no account, and Take back undoes it", async () => {
    await look(MANY);

    const before = [lines(), presses()];

    await pressAndWait("Link 2 for claudeAgent_3");

    expect(lines()).toEqual(before[0] ?? []);

    await pressAndWait("Take back 2 from claudeAgent_3");

    expect(said()).toContain("Took 2 skills back.");
    expect([lines(), presses()]).toEqual(before);
    expect(document.activeElement?.textContent).toBe(
      "Link 2 for claudeAgent_3"
    );
    expect(sent.at(-1)).toEqual({
      accounts: [2],
      act: "unlink",
      list: "b1b2c3d4e5f6",
      skills: "all",
    });
  });

  test("is one at a time: the button says so, and a second press does nothing", async () => {
    const answerNow = holdAnswer();

    await look(MANY);
    await press("Link 2 for claudeAgent_3");

    const busy = button("Linking… for claudeAgent_3");

    expect(busy?.getAttribute("aria-busy")).toBe("true");
    expect(busy?.disabled).toBe(false);
    expect(document.activeElement).toBe(busy ?? null);

    expect(button("Link all 2")?.getAttribute("aria-disabled")).toBe("true");

    await press("Linking… for claudeAgent_3");
    await press("Link all 2");
    await press("Link 1 for claudeAgent_2");

    expect(sent).toHaveLength(1);

    answerNow();
    await settle();

    expect(button("Take back 2 from claudeAgent_3")).toBeDefined();
  });
});

describe("a press for every account", () => {
  test("says it once on the line, and not again for each account", async () => {
    await look(MANY);
    await pressAndWait("Link all 2");

    expect(sent.at(-1)).toMatchObject({ accounts: "all", skills: "all" });
    expect(said().split("Open sessions")).toHaveLength(2);
    expect(said()).toContain("Linked 2 skills for 2 accounts.");
    expect(said()).toContain("It is only in claudeAgent_3’s own folder.");
    expect(presses()).toEqual([
      "Take back all 2",
      "Take back 2 from claudeAgent_3",
      "Take back 1 from claudeAgent_2",
    ]);
    expect(document.activeElement?.textContent).toBe("Take back all 2");
  });

  test("is not said any more once an account of it is taken back", async () => {
    await look(MANY);
    await pressAndWait("Link all 2");
    await pressAndWait("Take back 1 from claudeAgent_2");

    expect(said()).not.toContain("Linked 2 skills");
    expect(said()).toContain("Took 1 skill back.");
  });

  test("has its line, and no other, on a machine with few skills", async () => {
    accounts = ACCOUNTS.slice(0, 2);
    await look([missed("knots", [0]), missed("tides", [0, 1])]);

    expect(said()).toContain("claudeAgent_2 does not see 1 skill.");
    expect(said()).not.toContain("no source");
    expect(presses()).toEqual(["Link it"]);

    await pressAndWait("Link it");

    expect(said()).toContain(
      "claudeAgent_2 sees 1 more skill. Open sessions pick it up too."
    );
    expect(presses()).toEqual(["Take back 1"]);
  });

  test("can be taken back whole where it left some as they are", async () => {
    await look([...MANY, missed(WEDGED, [0])]);
    await pressAndWait("Link all 3");

    expect(presses().slice(0, 2)).toEqual(["Take back all 2", "Link it"]);
  });

  test("can be taken back by somebody who comes later", async () => {
    await look(MANY);
    await pressAndWait("Link all 2");
    await leave();
    await look(skills);

    expect(said()).not.toContain("Open sessions");
    expect(presses()).toContain("Take back 2 from claudeAgent_3");
  });
});

describe("a press that does nothing", () => {
  test("on a list that changed reads the new one, and the next press is for that", async () => {
    refusal = {
      error: "The skills of edge-7 changed since, so nothing was done.",
      status: HTTP_CHANGED,
    };
    await look(MANY);
    turn = 2;
    reads = 0;
    await pressAndWait("Link all 2");

    expect(said()).toContain("changed since, so nothing was done.");
    expect(reads).toBeGreaterThan(0);
    expect(document.activeElement?.textContent).toBe("Link all 2");

    refusal = null;
    await pressAndWait("Link all 2");

    expect(sent.at(-1)?.list).toBe("c1b2c3d4e5f6");
    expect(said()).not.toContain("nothing was done");
  });

  test("without an answer says that it may have, and shows what the list says", async () => {
    refusal = {
      error: "edge-7 did not answer, and it may have done it.",
      status: HTTP_BAD_GATEWAY,
    };
    await look(MANY);

    const pressed = press("Link all 2");

    skills = skills.map((skill) =>
      skill.name === "knots"
        ? { ...skill, linkedFor: [1, 2], seenBy: [0, 1, 2] }
        : skill
    );
    turn = 1;
    await pressed;
    await settle();

    expect(said()).toContain("it may have done it.");
    expect(presses()).toContain("Take back 1 from claudeAgent_2");
  });
});

test("after a press the list is not read again each few seconds, though the machine says the one before", async () => {
  jest.useFakeTimers();

  try {
    await look(MANY);
    await pressAndWait("Link all 2");
    reads = 0;
    await settledStep(() => {
      jest.advanceTimersByTime(SOON_MS * 3);
    });
    await settle();

    expect(reads).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

describe("a page with no press", () => {
  test("keeps the buttons in their place while the hub reads the list again, and they do nothing", async () => {
    state = "asking";
    await look(MANY);
    await pressAndWait("Link all 2");

    expect(button("Link all 2")?.getAttribute("aria-disabled")).toBe("true");
    expect(sent).toEqual([]);
  });

  test("is what a member has, who still sees who misses what", async () => {
    await look(MANY, {}, "member");

    expect(said()).toContain("claudeAgent_2 does not see 2 skills");
    expect(presses()).toEqual([]);
  });

  test("is what a list that is not the one of now has", async () => {
    state = "no-answer";
    await look(MANY);

    expect(said()).toContain("did not answer when the hub asked");
    expect(presses()).toEqual([]);
  });

  test("says to update a devbox that cannot link", async () => {
    await look(MANY.map(({ canLink: _can, linkedFor: _for, ...rest }) => rest));

    expect(said()).toContain(
      "cannot link skills for the accounts that miss them, and can take off only those it put there. Run devbox update on edge-7."
    );
    expect(presses()).toEqual([]);
  });

  test("says how to let the hub act where it may only read", async () => {
    const { host } = allowing("edge-7", "journal");

    await look(MANY, host === undefined ? {} : { host });

    expect(said()).toContain(
      "edge-7 does not let the hub link skills or take them off. Let the hub act there."
    );
    expect(presses()).toEqual([]);
  });
});

const openSkill = async (name: string) => {
  await pressAndWait("Show them");
  await settledStep(() => {
    document.querySelector<HTMLElement>(`[data-stop="about ${name}"]`)?.click();
  });
  await settle();
};

const pressIn = async (name: string) => {
  await settledStep(() => {
    const found = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      ({ textContent }) => textContent === name
    );

    found?.focus();
    found?.click();
  });
  await settle();
};

describe("a skill that is open", () => {
  test("has a press for each account that misses it, and one for all", async () => {
    await look(MANY);
    await openSkill("knots");

    expect(own()).toEqual([
      "Link for all 2",
      "Link for claudeAgent_2",
      "Link for claudeAgent_3",
    ]);

    await pressIn("Link for claudeAgent_2");

    expect(sent).toEqual([
      { accounts: [1], act: "link", list: "a1b2c3d4e5f6", skills: [0] },
    ]);
    expect(dialog()?.textContent).toContain("Sees it now.");
    expect(document.activeElement?.textContent).toBe(
      "Take back from claudeAgent_2"
    );
    expect(own()).toEqual([
      "Take back from claudeAgent_2",
      "Link for claudeAgent_3",
    ]);
  });

  test("takes back from all, and has no press for one in an own folder", async () => {
    await look(MANY);
    await openSkill("knots");
    await pressIn("Link for all 2");

    expect(dialog()?.textContent).toContain("Linked it for 2 accounts.");

    await pressIn("Take back from all 2");

    expect(sent.at(-1)).toMatchObject({ act: "unlink", skills: [0] });
    expect(own()[0]).toBe("Link for all 2");

    await pressIn("Done");
    await settledStep(() => {
      document.querySelector<HTMLElement>('[data-stop="about notes"]')?.click();
    });
    await settle();

    expect(dialog()?.textContent).toContain("2 of 3 accounts do not see it.");
    expect(own()).toEqual([]);
  });
});

test("no name of a skill or an account is in an address or in storage", async () => {
  await look(MANY);
  await pressAndWait("Link all 2");

  const kept = JSON.stringify([
    window.location.href,
    Object.entries(localStorage),
    Object.entries(sessionStorage),
    sent,
  ]);

  expect(sent).toHaveLength(1);
  expect(kept).not.toMatch(/knots|tides|claudeAgent/u);
});
