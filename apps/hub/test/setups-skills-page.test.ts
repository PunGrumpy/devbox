import { afterEach, describe, expect, jest, test } from "bun:test";

import type { SetupMachine } from "@/lib/setups-lists";

import { folderOf, thing } from "../../../packages/cli/test/support/setups";
import type { SkillThere } from "../../../packages/machine/src/setup";
import { setUp } from "./support/copying";
import { refused, setupsPage } from "./support/setups-page";
import { fresh, offline } from "./support/setups-pair";
import { settledStep } from "./support/step";

const page = setupsPage();

afterEach(() => {
  jest.useRealTimers();
});

const REVIEW = "acme-tools/agent-skills@review";
const PLAN = "acme-tools/agent-skills@plan";
const TIDY = "studio-kit/skills@tidy-css";
const ALL = [REVIEW, PLAN, TIDY];

const has = (
  name: string,
  refs: readonly string[],
  own: readonly string[] = []
) =>
  setUp(
    name,
    { apps: ["t3"], skills: refs },
    {
      folder: folderOf(refs, {
        skills: [
          ...folderOf(refs).skills,
          ...own.map(
            (each) =>
              ({ broken: null, name: each, source: null }) satisfies SkillThere
          ),
        ],
      }),
    }
  );

const openShared = async (machines: readonly SetupMachine[]) => {
  page.has(machines);

  const id = await page.make({
    keeps: [],
    machines: machines.map(({ name }) => name),
    name: "Everyday",
    things: ALL.map((ref) => thing("skill", ref)),
  });

  await page.open(`#/setups/${id}`, { has: machines });

  return id;
};

const secondsGo = async (left: number) => {
  await settledStep(() => {
    jest.advanceTimersByTime(1000);
  });

  if (left > 1) {
    await secondsGo(left - 1);
  }
};

const skillsSentTo = () =>
  page.copies().map(({ skills, to }) => [to, skills.toSorted()]);

describe("the page of a setup judges the skills by the folder", () => {
  test("so a machine that chose them all and lacks one is behind, and gets that one", async () => {
    const { desk, laptop } = fresh();
    const lost = { ...has(laptop, ALL), folder: folderOf([REVIEW, PLAN]) };

    await openShared([has(desk, ALL), lost]);
    expect(page.said()).toContain(`${desk}Has it all`);
    expect(page.said()).toContain(`${laptop}1 thing behind`);

    await page.press(`Update ${laptop}`);
    expect(skillsSentTo()).toEqual([[laptop, [TIDY]]]);
  });

  test("so an update leaves alone a skill of the same name from elsewhere", async () => {
    const { desk, laptop } = fresh();

    await openShared([has(desk, ALL), has(laptop, [PLAN], ["review"])]);
    await page.press(`Update ${laptop}`);

    expect(skillsSentTo()).toEqual([[laptop, [TIDY]]]);
  });

  test("and says nothing of a machine whose list has not come", async () => {
    const { desk, laptop } = fresh();
    const machines = [has(desk, ALL), has(laptop, ALL)];

    page.instead(({ path }) =>
      path.endsWith("/skills") ? refused(502, "The hub is away.") : null
    );
    await openShared(machines);

    expect(page.said()).not.toContain("Has it all");
    expect(page.said()).toContain("The hub is away.");

    page.instead(() => null);
    await page.press("Try again");
    expect(page.said()).toContain(`${desk}Has it all`);
    expect(page.said()).not.toContain("The hub is away.");
  });

  test("and holds its place while the first lists are on their way", async () => {
    const { desk, laptop } = fresh();
    const lists = Promise.withResolvers<null>();

    page.instead(async ({ path }) =>
      path.endsWith("/skills") ? await lists.promise : null
    );
    await openShared([has(desk, ALL), has(laptop, ALL)]);

    expect(page.said()).toContain("Asking the hub for which skills");
    expect(page.said()).not.toContain("Checking its skills");

    await settledStep(() => {
      lists.resolve(null);
    });
    expect(page.said()).toContain(`${desk}Has it all`);
  });

  test("and asks again only once a machine says another rev", async () => {
    const { desk, laptop } = fresh();
    const id = await openShared([has(desk, ALL), has(laptop, ALL)]);
    const asked = page.listsAsked();

    await page.open(`#/setups/${id}`);
    const again = page.listsAsked() - asked;

    await page.open(`#/setups/${id}`, {
      has: [has(desk, ALL), has(laptop, [REVIEW])],
    });

    expect(page.listsAsked() - asked).toBeGreaterThan(again);
    expect(page.said()).toContain(`${laptop}2 things behind`);
  });

  test("and shows an off machine by its last list", async () => {
    const { desk, laptop } = fresh();
    const off = has(laptop, ALL);

    await openShared([
      has(desk, ALL),
      {
        ...offline(off),
        last: {
          folder: folderOf([REVIEW]),
          readAt: new Date().toISOString(),
        },
      },
    ]);

    expect(page.said()).toMatch(/Offline.*Its list from [^.]+ lacks 2 skills/u);
  });
});

describe("the skills that no other machine can fetch", () => {
  const STAY =
    "have no source, so they stay there. No machine knows where to fetch them from.";

  test("are one line where a setup is made, and none of them is a row", async () => {
    const { desk } = fresh();

    await page.open("#/setups", {
      has: [has(desk, [REVIEW], ["garden", "printer"])],
    });

    expect(page.said()).toContain(`2 skills on ${desk} ${STAY}`);
    expect(page.said()).not.toContain("garden");
  });

  test("are one line on the page of a setup", async () => {
    const { desk, laptop } = fresh();

    await openShared([has(desk, ALL, ["garden", "printer"]), has(laptop, ALL)]);

    expect(page.said()).toContain(`2 skills on ${desk} ${STAY}`);
  });
});

test("the list of setups reads no list of skills", async () => {
  const { desk, laptop } = fresh();
  const machines = [has(desk, ALL), has(laptop, ALL)];

  page.has(machines);
  await page.make({
    keeps: [],
    machines: [desk],
    name: "Everyday",
    things: [thing("skill", REVIEW)],
  });
  await page.make({
    keeps: [],
    machines: [laptop],
    name: "Travel",
    things: [thing("skill", PLAN)],
  });
  await page.open("#/setups", { has: machines });

  expect(page.said()).toContain("Travel");
  expect(page.listsAsked()).toBe(0);
});

test("a skill that waits for a copy to end does not go once somebody put it there", async () => {
  const { desk, laptop } = fresh();

  const machines = [
    setUp(desk, { apps: ["t3"], skills: [REVIEW], tools: ["go"] }),
    setUp(laptop, { apps: ["t3"] }),
  ];

  page.has(machines);

  const id = await page.make({
    keeps: [{ id: REVIEW, kind: "skill", machine: laptop, want: "not" }],
    machines: [desk, laptop],
    name: "Everyday",
    things: [thing("skill", REVIEW), thing("tool", "go")],
  });

  await page.open(`#/setups/${id}`, { has: machines });
  page.ends.set(laptop, "going");
  jest.useFakeTimers();
  await page.press(`Update ${laptop}`);
  await page.press("Where review is");
  await page.press(`Put it on ${laptop} too`);
  await page.open(`#/setups/${id}`, {
    has: machines.map((each) =>
      each.name === laptop ? { ...each, folder: folderOf([REVIEW]) } : each
    ),
  });
  page.ends.set(laptop, "done");

  await secondsGo(20);

  expect(page.copies().map(({ skills, tools }) => [skills, tools])).toEqual([
    [[], ["go"]],
  ]);
});
