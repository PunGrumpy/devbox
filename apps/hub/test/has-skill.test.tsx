import { afterEach, describe, expect, test } from "bun:test";

import { skillPart } from "@/components/has-own";
import { hasPart } from "@/components/has-part";
import type { Machine } from "@/lib/machines";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import { agree, button, press, question } from "./support/buttons";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { listOf, refOf, told } from "./support/skills";
import { settle, settledStep } from "./support/step";

const HERE = "#/machines/edge-7/users";
const LIST = "/api/machines/edge-7/skills";
const REV = "a1b2c3d4e5f6";
const NEXT = "b1b2c3d4e5f6";

await hasPart.ask();

await skillPart().ask();

let answer: SkillsAnswer | null = null;
let sent: string[] = [];

const { show } = livePage(1280, 900, async (path, { body, method }) => {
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
  sent = [];
});

const has = (rev = REV, over: Partial<Machine> = {}) =>
  machine("edge-7", {
    chosen: { agents: ["claude"], apps: [], skills: [], tools: [] },
    installed: { agents: ["claude"], tools: [] },
    skills: {
      rev,
      broken: 0,
      count: 3,
      repos: 1,
      unlisted: 0,
      unread: 2,
      unseen: { claudeAgent_2: 1 },
      unsourced: 2,
    },
    ...over,
  });

type Told = SkillsList["skills"][number];

const says = (skills: Told[], over: Partial<SkillsAnswer> = {}) => {
  answer = { list: listOf(skills), others: [], state: "current", ...over };
};

const THREE = [
  told("knots", { seenBy: [0], source: "marlowe/kit" }),
  told("sheets"),
  told("tides"),
];

const dialog = () => document.querySelector("dialog[open]");

const said = () => dialog()?.textContent ?? "";

const cell = (name: string) =>
  document.querySelector<HTMLElement>(`[data-stop="about ${name}"]`);

const look = async (machines: readonly Machine[] = [has()]) => {
  await show(HERE, machines);
  await settle();
  await settledStep(() => {
    [...document.querySelectorAll<HTMLElement>("button[aria-expanded]")]
      .find(({ textContent }) => textContent?.startsWith("Skills"))
      ?.click();
  });
  await settle();
};

const openSkill = async (name: string) => {
  await settledStep(() => {
    cell(name)?.focus();
    cell(name)?.click();
  });
  await settle();
};

const change = async (skills: Told[]) => {
  says(skills, { list: listOf(skills, { rev: NEXT }) });
  await show(HERE, [has(NEXT)]);
  await settle();
};

const items = (label: string) =>
  [...(dialog()?.querySelectorAll(`ul[aria-label="${label}"] > li`) ?? [])].map(
    ({ textContent }) => textContent
  );

describe("a skill that a person presses", () => {
  test("says what it is for, where it came from and who sees it", async () => {
    says(THREE);
    await look();
    await openSkill("knots");

    expect(dialog()?.querySelector("h2")?.textContent).toBe("knots");
    expect(said()).toContain("Helps with knots.");
    expect(said()).toContain("marlowe/kit · devbox did not put it there");
    expect(said()).toContain("1 of 2 accounts does not see it.");
    expect(items("Accounts")).toEqual([
      "claudeAgent_2 does not see it",
      "Claude Code sees it",
    ]);
  });

  test("has its name in no address and no storage", async () => {
    says(THREE);
    await look();

    const { length } = history;

    await openSkill("knots");

    expect(location.href).not.toContain("knots");
    expect(
      [localStorage, sessionStorage].flatMap(Object.entries).join(" ")
    ).not.toContain("knots");
    expect(history).toHaveLength(length);
  });

  test("says that the list cut its description, and that a broken one is", async () => {
    says([
      told("knots", { description: "Ties and", isCut: true }),
      told("old", {
        broken: "gone",
        description: null,
        hashes: [],
        seenBy: [],
      }),
    ]);
    await look();
    await openSkill("knots");

    expect(said()).toContain("Ties and…");
    expect(said()).toContain("The rest is in its SKILL.md on edge-7.");

    await press("Done");
    await openSkill("old");

    expect(said()).toContain("Broken. It is a link to a folder that is gone.");
    expect(said()).not.toContain("account");
  });

  test("names the other machines, which lead to their Users tab", async () => {
    says(THREE, {
      others: [
        {
          list: listOf([told("knots", { hashes: ["bbbbbbbb"] })]),
          machine: "desk",
          state: "current",
        },
        ...["a", "b", "c", "d"].map(
          (name) =>
            ({
              list: listOf([told("tides")]),
              machine: name,
              state: "current",
            }) as const
        ),
      ],
    });
    await look([
      has(),
      ...["desk", "a", "b", "c", "d"].map((each) => machine(each)),
    ]);
    await openSkill("knots");

    expect(items("Machines that have it")).toEqual(["desk Has another text."]);
    expect(
      dialog()?.querySelector("a[href='#/machines/desk/users']")?.textContent
    ).toBe("desk");
    expect(items("Machines without it")).toEqual(["4 machines do not have it"]);

    await press("4 machines do not have it");

    expect(said()).toContain("a Does not have it.");
  });

  test("shows what others wrote as text, and a name in full", async () => {
    const mean = "<img src=x onerror=alert(1)> **bold** [a](javascript:b)";
    const name = `\u202E${"W".repeat(254)}`;

    says([told(name, { description: mean, source: "a/<b>kit</b>" })]);
    await look();
    await settledStep(() => {
      document.querySelector<HTMLElement>("[data-stop^='about ']")?.click();
    });
    await settle();

    expect(dialog()?.querySelector("h2")?.textContent).toBe("W".repeat(254));
    expect(said()).toContain(mean);
    expect(dialog()?.querySelector("img, strong, b, a")).toBeNull();
  });
});

describe("the focus of a skill that is open", () => {
  test("is in what a person reads, and goes back to the skill", async () => {
    says(THREE);
    await look();
    await openSkill("sheets");

    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "About sheets"
    );

    await press("Done");
    await settle();

    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(cell("sheets"));
  });

  test("goes to the one that took its place when it is gone", async () => {
    says(THREE);
    await look();
    await openSkill("sheets");
    await change([told("aaa"), told("knots"), told("tides")]);

    expect(said()).toContain("sheets is not on edge-7 any more.");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "About sheets"
    );

    await press("Done");
    await settle();

    expect(document.activeElement).toBe(cell("tides"));
  });
});

test("a skill that is open closes when a person leaves the tab", async () => {
  says(THREE);
  await look();
  await openSkill("sheets");
  await settledStep(() => {
    location.hash = "#/machines/edge-7/network";
  });
  await settle();

  expect(dialog()).toBeNull();
});

test("a skill that is open shows the new answer", async () => {
  says(THREE);
  await look();
  await openSkill("sheets");
  await change([told("sheets", { description: "Holds the wind." })]);

  expect(dialog()?.querySelector("h2")?.textContent).toBe("sheets");
  expect(said()).toContain("Holds the wind.");
});

const ours = (...skills: string[]) =>
  has(REV, {
    chosen: {
      agents: ["claude"],
      apps: [],
      skills: skills.map(refOf),
      tools: [],
    },
  });

describe("what devbox put there", () => {
  test("comes off by the question of the list, and nothing else does", async () => {
    says(THREE);
    await look([ours("marlowe/kit@knots")]);
    await openSkill("tides");

    expect(button("Take it off…")).toBeUndefined();

    await press("Done");
    await openSkill("knots");

    expect(said()).toContain("devbox put it there");

    await press("Take it off…");

    expect(question()?.textContent).toContain(
      "Take knots from marlowe/kit off edge-7?"
    );

    await agree();
    await settle();

    expect(sent.join("\n")).toContain('"skills"');
    expect(sent.join("\n")).not.toContain("knots");
    expect(said()).toContain("devbox put it there, coming off");
    expect(button("Take it off…")).toBeUndefined();
    expect(document.activeElement).toBe(button("Done") ?? null);
  });

  test("says that a whole repo comes off", async () => {
    says(THREE);
    await look([ours("marlowe/kit")]);
    await openSkill("knots");

    expect(button("Take every skill in marlowe/kit off…")).toBeDefined();
  });
});

const line = () =>
  [...document.querySelectorAll("button[aria-expanded]")].find(
    ({ textContent }) => textContent?.startsWith("Skills")
  )?.textContent;

test("the row that is open says only where the skills came from", async () => {
  says(THREE);
  await show(HERE, [has()]);

  expect(line()).toContain("2 folders cannot be read.");

  await look();

  expect(line()).toBe("Skills 3 1 from 1 repo and 2 without a source.");
  expect(document.body.textContent).toContain("2 folders cannot be read.");
});
