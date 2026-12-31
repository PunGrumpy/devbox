import { afterEach, describe, expect, test } from "bun:test";

import { addPart } from "@/components/add-own";
import { hasPart } from "@/components/has-part";
import type { Machine, Run } from "@/lib/machines";
import type { SkillsAnswer, SkillsList } from "@/lib/skills-list";

import { button, press } from "./support/buttons";
import { livePage } from "./support/live-page";
import { allowing, machine } from "./support/machine";
import { listOf, refOf, told } from "./support/skills";
import { settle, step } from "./support/step";
import { typeIn } from "./support/type-in";

const HERE = "#/machines/edge-7/users";
const APPLY = "/api/machines/edge-7/apply";
const LINK = "/api/machines/edge-7/link";
const LIST = "/api/machines/edge-7/skills";
const RUN_ID = "20261202T102000000Z-new000";

const HTTP_OK = 200;
const HTTP_TAKEN = 202;
const HTTP_CHANGED = 412;

type Told = SkillsList["skills"][number];

await hasPart.ask();

await addPart().ask();

const EVERYONE = [0, 1, 2];

const kit = (name: string, seenBy: number[], over: Partial<Told> = {}) =>
  told(name, {
    canLink: true,
    linkedFor: [],
    seenBy,
    source: "marlowe/kit",
    ...over,
  });

let skills: Told[] = [];
let state: SkillsAnswer["state"] = "current";
let isOld = false;
let linked: string[] = [];
let reads = 0;

const { show } = livePage(1280, 900, async (path, { body }) => {
  await Promise.resolve();

  if (path === APPLY) {
    return { body: JSON.stringify({ run: RUN_ID }), status: HTTP_TAKEN };
  }

  if (path === LINK) {
    linked.push(body);

    if (isOld) {
      return {
        body: JSON.stringify({ error: "The list changed." }),
        status: HTTP_CHANGED,
      };
    }

    skills = skills.map((skill) =>
      skill.name === "knots"
        ? { ...skill, linkedFor: [1, 2], seenBy: EVERYONE }
        : skill
    );

    return {
      body: JSON.stringify({
        accounts: [
          { at: 1, count: 1 },
          { at: 2, count: 1 },
        ],
        act: "link",
        left: {},
        skills: 1,
      }),
      status: HTTP_OK,
    };
  }

  if (path === LIST) {
    reads += 1;

    return {
      body: JSON.stringify({
        list: listOf(skills, {
          accounts: ["claudeAgent", "claudeAgent_2", "claudeAgent_3"],
        }),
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
  state = "current";
  isOld = false;
  linked = [];
  reads = 0;
});

const RUN = {
  endedAt: null,
  id: RUN_ID,
  startedAt: "2026-12-02T10:20:00.000Z",
  status: "running",
  tail: [],
  what: "apply",
} satisfies Run;

const has = (refs: readonly string[], over: Partial<Machine> = {}) =>
  machine("edge-7", {
    accounts: [
      { id: "claudeAgent", name: "Home" },
      { id: "claudeAgent_2", name: "Work" },
      { id: "claudeAgent_3", name: "Night shift" },
    ].map((account) => ({
      ...account,
      checkedAt: null,
      driver: "claudeAgent",
      limits: [],
      plan: null,
      signedIn: true,
    })),
    chosen: { agents: [], apps: [], skills: refs.map(refOf), tools: [] },
    installed: { agents: [], tools: [] },
    skills: {
      broken: 0,
      count: 1,
      repos: 1,
      rev: "a1b2c3d4e5f6",
      unlisted: 0,
      unread: 0,
      unseen: {},
      unsourced: 0,
    },
    ...over,
  });

const ended = (status: string) => ({
  runs: [{ ...RUN, endedAt: RUN.startedAt, status }],
});

const list = () =>
  document.querySelector('ul[aria-label="Who does not see what was added"]');

const rows = () =>
  [...(list()?.children ?? [])].map(
    (row) => row.querySelector("span")?.textContent.trim() ?? ""
  );

const add = async (ref: string) => {
  await show(HERE, [has([])]);
  await press("Add");
  await step(() => {
    typeIn(
      document.querySelector("dialog[open] input[type=text]") ?? null,
      ref
    );
  });
  await settle();
  await step(() => {
    document
      .querySelector<HTMLElement>("dialog[open] input[type=checkbox]")
      ?.click();
  });
  await press("Add 1");
};

const land = async (
  refs: readonly string[],
  over: Partial<Machine> = ended("ok")
) => {
  await show(HERE, [has(refs, over)]);
  await settle();
};

const KNOT = "marlowe/kit@knots";

const KNOTS = [KNOT];

describe("once a skill was added", () => {
  test("the page says which accounts do not see it, and a press links it for them", async () => {
    skills = [kit("knots", [0]), kit("tides", [0])];
    await add(KNOT);
    await land(KNOTS);

    expect(rows()).toEqual([
      "knots is on edge-7. Work and Night shift do not see it.",
    ]);

    await press("Link for all 2");
    await settle();

    expect(linked).toEqual([
      JSON.stringify({
        act: "link",
        accounts: "all",
        list: "a1b2c3d4e5f6",
        skills: [0],
      }),
    ]);
    expect(rows()[0]).toStartWith("knots is on edge-7. ");
    expect(rows()[0]).toContain("Linked it for 2 accounts.");
    expect(rows()[0]).not.toContain("not see it");
    expect(button("Take back from all 2")).toBeDefined();
  });

  test("nothing is linked, and no list is asked for, before a press and a run that ended", async () => {
    skills = [kit("knots", [0])];
    await add(KNOT);

    const before = reads;

    await land([], { runs: [RUN] });

    expect(rows()).toEqual([]);
    expect(reads).toBe(before);

    await land(KNOTS);

    expect(rows()).toHaveLength(1);
    expect(linked).toEqual([]);
  });

  test("nothing is said where every account sees it", async () => {
    skills = [kit("knots", EVERYONE)];
    await add(KNOT);
    await land(KNOTS);

    expect(list()).toBeNull();
  });

  test("nothing is said of one that did not land, nor of the same name from another repo", async () => {
    skills = [kit("knots", [0], { source: "fennel/craft" })];
    await add(KNOT);
    await land(KNOTS, ended("failed"));

    expect(list()).toBeNull();
  });

  test("nothing is said of what somebody else added", async () => {
    skills = [kit("knots", [0])];
    await show(HERE, [has([])]);
    await land(KNOTS);

    expect(list()).toBeNull();
    expect(reads).toBe(0);
  });

  test("a whole repo names its skills, three first", async () => {
    skills = ["knots", "nets", "ropes", "sails", "tides"].map((name) =>
      kit(name, [0, 1])
    );
    await add("marlowe/kit");
    await land(["marlowe/kit"]);

    expect(rows()).toEqual([
      "knots is on edge-7. Night shift does not see it.",
      "nets is on edge-7. Night shift does not see it.",
      "ropes is on edge-7. Night shift does not see it.",
    ]);

    await press("Show all 5 skills");

    expect(rows()).toHaveLength(5);
  });

  test("where the machine lets nobody link, it says why in place of the press", async () => {
    skills = [kit("knots", [0])];
    await add(KNOT);
    await land(KNOTS, {
      ...ended("ok"),
      host: allowing("edge-7", "apply").host,
    });

    expect(rows()).toEqual([
      "knots is on edge-7. Work and Night shift do not see it. edge-7 does not let the hub link skills.",
    ]);
    expect(button("Link for all 2")).toBeUndefined();
  });

  test("what the hub refuses is said beside it, with the press still there", async () => {
    skills = [kit("knots", [0])];
    isOld = true;
    await add(KNOT);
    await land(KNOTS);
    await press("Link for all 2");
    await settle();

    expect(rows()[0]).toStartWith(
      "knots is on edge-7. Work and Night shift do not see it."
    );
    expect(rows()[0]).toContain("changed");
    expect(button("Link for all 2")).toBeDefined();
  });
});
