import { afterEach, describe, expect, test } from "bun:test";

import { z } from "zod";

import { skillPart } from "@/components/has-own";
import { hasPart } from "@/components/has-part";
import type { AsideAsk } from "@/lib/aside-ops";
import { KEPT_DAYS } from "@/lib/aside-words";
import type { AsideRow } from "@/lib/aside-words";
import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import { agree, button, press, question } from "./support/buttons";
import { livePage } from "./support/live-page";
import { allowing, machine } from "./support/machine";
import { listOf, refOf, told } from "./support/skills";
import { settle, settledStep } from "./support/step";

const HERE = "#/machines/edge-7/users";
const LIST = "/api/machines/edge-7/skills";
const ASIDE = "/api/machines/edge-7/aside";
const REVS = ["a1b2c3d4e5f6", "b1b2c3d4e5f6", "c1b2c3d4e5f6", "d1b2c3d4e5f6"];
const DAY_MS = 24 * 60 * 60 * 1000;

const HTTP_OK = 200;
const HTTP_CHANGED = 412;
const HTTP_BAD_GATEWAY = 502;

await hasPart.ask();

await skillPart().ask();

type Told = SkillsList["skills"][number];

const askSchema = z.strictObject({
  act: z.enum(["off", "back"]),
  at: z.number(),
  list: z.string(),
});

const kit = (name: string) => told(name, { source: "marlowe/kit" });

const FEW = [kit("anchors"), told("knots"), told("tides", { seenBy: [1] })];

let skills: Told[] = [];
let aside: AsideRow[] | null = [];
let turn = 0;
let state: SkillsAnswer["state"] = "current";
let refusal: { error: string; status: number } | null = null;
let sent: AsideAsk[] = [];
let held: Promise<null> | null = null;

const kept = new Map<string, Told>();

const listNow = () => {
  const list = listOf(skills, { rev: REVS[turn % REVS.length] ?? "" });

  return aside === null ? list : { ...list, aside };
};

const goes = () =>
  new Date(Date.now() + KEPT_DAYS * DAY_MS - turn * 1000).toISOString();

const obey = ({ act, at }: AsideAsk) => {
  const rows = aside ?? [];
  const off = skills[at];
  const back = rows[at];

  if (act === "off" && off !== undefined) {
    kept.set(off.name, off);
    skills = skills.filter((each) => each !== off);
    aside = [{ goes: goes(), name: off.name, source: off.source }, ...rows];
  } else if (act === "back" && back !== undefined) {
    skills = [...skills, kept.get(back.name) ?? told(back.name)].toSorted(
      (a, b) => (a.name < b.name ? -1 : 1)
    );
    aside = rows.filter((each) => each !== back);
  }

  turn += 1;

  return { act, left: 0, links: 0 };
};

const { leave, show } = livePage(1280, 900, async (path, { body, method }) => {
  if (path === ASIDE && method === "POST") {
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

  return path === LIST
    ? {
        body: JSON.stringify({
          list: listNow(),
          others: [],
          state,
        } satisfies SkillsAnswer),
        status: HTTP_OK,
      }
    : null;
});

afterEach(() => {
  skills = [];
  aside = [];
  turn = 0;
  state = "current";
  refusal = null;
  sent = [];
  held = null;
  kept.clear();
});

const SUMMARY = {
  broken: 0,
  count: 3,
  repos: 1,
  rev: "a1b2c3d4e5f6",
  unlisted: 0,
  unread: 0,
  unseen: {},
  unsourced: 2,
} satisfies NonNullable<Machine["skills"]>;

const has = (over: Partial<Machine> = {}) =>
  machine("edge-7", {
    chosen: { agents: ["claude"], apps: [], skills: [], tools: [] },
    installed: { agents: ["claude"], tools: [] },
    skills: SUMMARY,
    ...over,
  });

const chose = (ref: string) =>
  ({
    chosen: {
      agents: ["claude"],
      apps: [],
      skills: [refOf(ref)],
      tools: [],
    },
  }) satisfies Partial<Machine>;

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

const choices = () =>
  [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].filter(
    ({ textContent }) => textContent !== "Remove from hub"
  );

const ask = async (title: string) => {
  await pressAndWait(`More actions for ${title}`);
  await settledStep(() => {
    choices()
      .find(({ textContent }) => textContent === "Take it off…")
      ?.click();
  });
  await settle();
};

const takeOff = async (title: string) => {
  await ask(title);
  await agree();
  await settle();
};

const menus = () =>
  [...(panel()?.querySelectorAll("[aria-label^='More actions']") ?? [])].map(
    (each) => each.getAttribute("aria-label")
  );

const focused = () =>
  document.activeElement instanceof HTMLElement
    ? document.activeElement.dataset.stop
    : undefined;

const dialog = () => document.querySelector("dialog[open]");

const holdAnswer = () => {
  const gate = Promise.withResolvers<null>();

  held = gate.promise;

  return () => {
    gate.resolve(null);
  };
};

describe("taking a skill off from its row", () => {
  test("asks once, with what is true of it, and does nothing before that", async () => {
    await look(FEW);
    await ask("tides");

    expect(question()?.textContent).toContain(
      "It goes from edge-7, and claudeAgent_2 loses it. You can put it back for 30 days. No other machine has it."
    );
    expect(sent).toEqual([]);
  });

  test("names its place in the list the person saw, and no name", async () => {
    await look(FEW);
    await takeOff("knots");

    expect(sent).toEqual([{ act: "off", at: 1, list: "a1b2c3d4e5f6" }]);
  });

  test("leaves the focus on the row in its place, and says how to undo it", async () => {
    await look(FEW);
    await takeOff("knots");

    expect(menus()).toEqual([
      "More actions for anchors",
      "More actions for tides",
    ]);
    expect(focused()).toBe("about tides");
    expect(said()).toContain("Took knots off.Put it back");
    expect(said()).toContain("1 skill was taken off, and goes for good in 30");
  });

  test("of the last row leaves it on the one before", async () => {
    await look(FEW);
    await takeOff("tides");

    expect(focused()).toBe("about knots");
  });

  test("puts it back where it was, with the focus on it", async () => {
    await look(FEW);
    await takeOff("knots");
    await pressAndWait("Put it back knots");

    expect(sent.at(-1)).toEqual({ act: "back", at: 0, list: "b1b2c3d4e5f6" });
    expect(menus()).toHaveLength(3);
    expect(focused()).toBe("about knots");
    expect(said()).toContain("Put knots back.");
    expect(said()).not.toContain("taken off");
  });

  test("still says it, and still has the way back, when it was the only one", async () => {
    await look([told("knots")]);
    await takeOff("knots");

    expect(said()).toContain("No skills are in the folders of edge-7.");
    expect(said()).toContain("Took knots off.");
    expect(button("Put it back knots")).toBeDefined();
  });

  test("counts what is there now, though the machine says the count from before", async () => {
    await look(FEW);
    await takeOff("knots");

    expect(said()).toContain("Skills 2");
  });
});

describe("one press at a time", () => {
  test("says so on the button, and does nothing for a second", async () => {
    const answerNow = holdAnswer();

    await look(FEW);
    await takeOff("knots");

    const busy = button("More actions for knots");

    expect(busy?.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(busy ?? null);

    await ask("tides");

    expect(question()).toBeNull();
    expect(sent).toHaveLength(1);

    answerNow();
    await settle();

    expect(menus()).toHaveLength(2);
  });
});

describe("what was taken off", () => {
  test("opens to each with its day, and Put back moves on to the next", async () => {
    await look(FEW);
    await takeOff("anchors");
    await takeOff("knots");
    await pressAndWait("Show them");

    expect(said()).toContain("2 skills were taken off, and ");
    expect(said()).toContain("marlowe/kit · goes for good in 30 days");

    await pressAndWait("Put back knots");

    expect(focused()).toStartWith("back anchors ");

    await pressAndWait("Put back anchors");

    expect(focused()).toBe("about anchors");
    expect(menus()).toHaveLength(3);
    expect(said()).toContain(
      "Put anchors back. Updates from marlowe/kit may not reach it any more."
    );
  });

  test("shows without a button to a member", async () => {
    aside = [{ goes: goes(), name: "tar", source: null }];
    await look(FEW, {}, "member");
    await pressAndWait("Show it");

    expect(said()).toContain("tar");
    expect(button("Put back tar")).toBeUndefined();
    expect(menus()).toEqual([]);
  });

  test("shows on a machine that has no skill left", async () => {
    aside = [{ goes: goes(), name: "tar", source: null }];
    await look([], {
      skills: { ...SUMMARY, aside: 1, count: 0, repos: 0, unsourced: 0 },
    });
    await pressAndWait("Show it");

    expect(button("Put back tar")).toBeDefined();
  });
});

describe("a press that does nothing", () => {
  test("on a list that changed says so and keeps the focus", async () => {
    refusal = {
      error: "edge-7 has other skills since, so nothing was done.",
      status: HTTP_CHANGED,
    };
    await look(FEW);
    await takeOff("knots");

    expect(said()).toContain("edge-7 has other skills since");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "More actions for knots"
    );
    expect(button("Put it back knots")).toBeUndefined();
  });

  test("without an answer says that it may have, and shows what the list says", async () => {
    refusal = {
      error: "edge-7 did not answer, and it may have done it.",
      status: HTTP_BAD_GATEWAY,
    };
    await look(FEW);
    await takeOff("knots");

    expect(said()).toContain("it may have done it");
    expect(menus()).toHaveLength(3);
  });
});

describe("a skill that devbox put there", () => {
  test("is not said to be missing while the machine still says it chose it", async () => {
    await look(FEW, chose("marlowe/kit@anchors"));
    await takeOff("anchors");

    expect(said()).not.toContain("Chosen for edge-7");
  });

  test("can still go with its whole repo, as a second choice", async () => {
    await look(FEW, chose("marlowe/kit"));
    await pressAndWait("More actions for anchors");

    expect(choices().map(({ textContent }) => textContent)).toEqual([
      "Take it off…",
      "Take every skill in marlowe/kit off…",
    ]);
  });
});

describe("a page with no press", () => {
  test("is what a machine that may only be read has, and it says so", async () => {
    const { host } = allowing("edge-7", "journal");

    await look(
      FEW.map((skill) => ({ ...skill, canLink: true, seenBy: [0, 1] })),
      host === undefined ? {} : { host }
    );

    expect(menus()).toEqual([]);
    expect(said()).toContain(
      "edge-7 does not let the hub take skills off. Let the hub act there."
    );
  });

  test("is what an older devbox has for what it did not put there", async () => {
    aside = null;
    await look(FEW, chose("marlowe/kit@anchors"));

    expect(menus()).toEqual(["More actions for anchors"]);
    expect(said()).toContain("can take off only those it put there");
  });

  test("keeps the buttons while the hub reads the list again, and they do nothing", async () => {
    state = "asking";
    await look(FEW);
    await ask("knots");

    expect(menus()).toHaveLength(3);
    expect(question()).toBeNull();
  });
});

const inDialog = (name: string) =>
  [...(dialog()?.querySelectorAll("button") ?? [])].find(
    ({ textContent }) => textContent === name
  );

const pressIn = async (name: string) => {
  await settledStep(() => {
    inDialog(name)?.focus();
    inDialog(name)?.click();
  });
  await settle();
};

describe("a skill that is open", () => {
  test("goes with the same question, says it there, and can come back there", async () => {
    await look(FEW);
    await settledStep(() => {
      document.querySelector<HTMLElement>('[data-stop="about knots"]')?.click();
    });
    await settle();
    await pressIn("Take it off…");

    expect(question()?.textContent).toContain("It goes from edge-7");

    await agree();
    await settle();

    expect(dialog()?.textContent).toContain("Took knots off.");
    expect(dialog()?.textContent).not.toContain("any more");
    expect(document.activeElement?.textContent).toBe("Done");

    await pressIn("Put it back knots");

    expect(inDialog("Take it off…")).toBeDefined();
    expect(dialog()?.textContent).toContain("Put knots back.");
  });

  test("leaves the focus on the next row once it is closed", async () => {
    await look(FEW);
    await settledStep(() => {
      document.querySelector<HTMLElement>('[data-stop="about knots"]')?.click();
    });
    await settle();
    await pressIn("Take it off…");
    await agree();
    await settle();
    await pressIn("Done");

    expect(focused()).toBe("about tides");
  });
});

test("no name of a skill is in an address, in storage or in what is sent", async () => {
  await look(FEW);
  await takeOff("knots");
  await pressAndWait("Put it back knots");

  const seen = JSON.stringify([
    window.location.href,
    Object.entries(localStorage),
    Object.entries(sessionStorage),
    sent,
  ]);

  expect(sent).toHaveLength(2);
  expect(seen).not.toMatch(/knots|tides|anchors/u);
  await leave();
});
