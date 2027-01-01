import { afterEach, describe, expect, jest, test } from "bun:test";

import type { Machine } from "@/lib/machines";

import { thing } from "../../../packages/cli/test/support/setups";
import type {
  SetupAsked,
  SetupEdit,
} from "../../../packages/machine/src/setup";
import { agree, question } from "./support/buttons";
import { setUp } from "./support/copying";
import { refused, setupsPage } from "./support/setups-page";
import {
  fresh,
  half,
  offline,
  SKILL,
  THINGS,
  whole,
  work,
  WORK,
} from "./support/setups-pair";

const page = setupsPage();

afterEach(() => {
  jest.useRealTimers();
});

const without = (...ids: readonly string[]) =>
  THINGS.filter(({ id }) => !ids.includes(id));

const openShared = async (
  has: readonly Machine[],
  over: Partial<SetupAsked> = {}
) => {
  page.has(has);

  const id = await page.make({
    keeps: [],
    machines: has.map(({ name }) => name),
    name: "Everyday",
    things: THINGS,
    ...over,
  });

  await page.open(`#/setups/${id}`, { has });

  return id;
};

const went = () =>
  page
    .copies()
    .map(({ agents, restart, to, tools }) => ({ agents, restart, to, tools }));

const codexTo = (to: string) => ({
  to,
  agents: ["codex"],
  restart: true,
  tools: [],
});

const dialog = () => document.querySelector("dialog[open]");

const told = () => dialog()?.querySelector("[aria-live=polite] p")?.textContent;

const lastButton = () =>
  [...(dialog()?.querySelectorAll("button") ?? [])].at(-1);

const isTicked = (row: string) =>
  [...document.querySelectorAll("main label")]
    .find(({ textContent }) => textContent.startsWith(row))
    ?.querySelector("input")?.checked;

describe("a press gives what the page said, and no more", () => {
  test("to a machine that a thing is put back on, once a person read what ends there", async () => {
    const { desk, laptop, mini } = fresh();

    await openShared([whole(desk), half(laptop), half(mini)], {
      keeps: [{ id: "codex", kind: "agent", machine: laptop, want: "not" }],
    });
    await page.press("Where Codex is");
    await page.press(`Put it on ${laptop} too`);

    expect(question()?.textContent).toContain(
      `Installing Codex restarts T3 Code on ${laptop}, which ends the agent sessions open in it.`
    );
    expect(question()?.textContent).not.toContain(mini);
    expect([went(), page.saves()]).toEqual([[], []]);

    await agree();
    expect(went()).toEqual([codexTo(laptop)]);
  });

  test("to every machine that is behind, once a person read what ends on each", async () => {
    const { desk, laptop, mini } = fresh();

    await openShared([whole(desk), half(laptop), half(mini)]);
    await page.press(`Update ${laptop} and ${mini}`);

    expect(question()?.textContent).toContain(
      `restarts T3 Code on ${laptop} and ${mini}, which ends the agent sessions open in it.`
    );
    expect(went()).toEqual([]);

    await agree();
    expect(went().map(({ restart, to }) => [to, restart])).toEqual([
      [laptop, true],
      [mini, true],
    ]);
  });

  test("when a machine that was off is back before the press, and no session ends there", async () => {
    const { desk, laptop } = fresh();

    const id = await openShared([whole(desk), offline(half(laptop))], {
      things: without("codex"),
    });

    await page.press("Add Codex to all");
    expect(question()?.textContent).toContain(
      `${laptop} is offline, and gets what it lacks when it is back, until `
    );
    expect(question()?.textContent).toContain(
      `If T3 Code on ${laptop} has to restart for Codex, that waits for one more press.`
    );

    await page.open(`#/setups/${id}`, { has: [whole(desk), half(laptop)] });
    await agree();

    expect(page.saves()).toHaveLength(1);
    expect(page.gives()).toEqual([
      {
        machines: [laptop],
        restart: false,
        things: [{ id: "codex", kind: "agent" }],
      },
    ]);
    expect(went()).toEqual([]);

    await page.hears();
    expect(page.said()).toContain(
      `${laptop}Waits for a yes to restart T3 Code`
    );
  });

  test("when another owner has a machine join before a person says yes", async () => {
    const { desk, laptop, mini } = fresh();

    const id = await openShared([whole(desk), half(laptop), half(mini)], {
      machines: [desk, laptop],
      things: without("codex"),
    });

    await page.press("Add Codex to all");
    await page.elsewhere(id, { join: [mini] });
    await agree();

    expect(went()).toEqual([codexTo(laptop)]);
  });

  test("when another owner has a machine join before the dialog is sent", async () => {
    const { desk, laptop, mini } = fresh();

    const id = await openShared([half(desk), half(laptop), half(mini)], {
      machines: [desk, laptop],
      things: without("codex", "go"),
    });

    await page.press("Add to Agents");
    await page.tick("Codex");
    expect(told()).toContain(`${desk} and ${laptop} get it now.`);

    await page.elsewhere(id, { join: [mini] });
    await page.press("Add to 2 machines");

    expect(went()).toEqual([codexTo(desk), codexTo(laptop)]);
  });

  test("for each machine of a setup that had none, with what the setup lists already", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), half(laptop)], {
      machines: [],
      things: [...THINGS, thing("tool", "rust"), thing("agent", "opencode")],
    });

    expect(
      [...document.querySelectorAll("main form li")].map(
        ({ textContent }) => textContent
      )
    ).toEqual([
      `${desk}Gets 1 agent and 1 tool`,
      `${laptop}Gets 1 skill, 2 agents and 2 tools`,
    ]);
    expect(page.said()).toContain("In Everyday already");
    expect(page.said()).toContain("Rust");

    await page.submit("Share on 2 machines");

    expect(went()).toEqual([
      { agents: ["opencode"], restart: true, to: desk, tools: ["rust"] },
      {
        agents: ["codex", "opencode"],
        restart: true,
        to: laptop,
        tools: ["go", "rust"],
      },
    ]);
  });
});

test("a question is no taller than the screen has room for, and only its words scroll", async () => {
  const { desk, laptop } = fresh();

  await openShared([whole(desk), half(laptop)]);
  await page.press(`Update ${laptop}`);

  const words = question()?.querySelector("p")?.closest(".overflow-y-auto");

  expect(question()?.classList).toContain("max-h-(--available-height)");
  expect(words?.textContent).toContain("restarts T3 Code");
  expect(words?.querySelectorAll("button")).toHaveLength(0);
  expect(question()?.querySelectorAll("button")).toHaveLength(2);
});

test("a press shares nothing that another owner took out of the list before it", async () => {
  const { desk, laptop } = fresh();

  const id = await openShared([whole(desk), half(laptop)], {
    machines: [],
    things: [...THINGS, thing("tool", "rust")],
  });

  await page.elsewhere(id, { drop: [{ id: "rust", kind: "tool" }] });
  await page.submit("Share on 2 machines");

  expect(went()).toEqual([{ ...codexTo(laptop), tools: ["go"] }]);
});

describe("a new setup shares what the hub lists by then", () => {
  type Change = readonly [
    string,
    (laptop: string) => SetupEdit,
    readonly (readonly string[])[],
  ];

  test.each<Change>([
    [
      "once a tool is taken out",
      () => ({ drop: [{ id: "go", kind: "tool" }] }),
      [[]],
    ],
    ["once a machine is taken out", (laptop) => ({ leave: [laptop] }), []],
    ["while nobody changed it", () => ({}), [["go"]]],
  ])("%s", async (_, edit, gets) => {
    const { desk, laptop } = fresh();

    await page.open("#/setups", { has: [whole(desk), half(laptop)] });
    page.justAfter(async () => {
      const [made] = await page.kept();

      await page.elsewhere(made?.id ?? "", edit(laptop));
    });
    await page.submit("Share on 2 machines");

    expect(went()).toEqual(
      gets.map((tools) => ({ ...codexTo(laptop), tools: [...tools] }))
    );
  });

  test("and nothing while the hub does not say", async () => {
    const { desk, laptop } = fresh();

    await page.open("#/setups", { has: [whole(desk), half(laptop)] });
    page.justAfter(async () => {
      await Promise.resolve();
      page.instead(({ method, path }) =>
        method === "GET" && path === "/api/setups"
          ? refused(503, "The hub is away.")
          : null
      );
    });
    await page.submit("Share on 2 machines");

    expect(page.saves()).toHaveLength(1);
    expect(went()).toEqual([]);
  });
});

describe("the machine that gets it first", () => {
  test("stays the one a person picked when it goes off, and the press waits for another pick", async () => {
    const { desk, laptop, mini } = fresh();

    const id = await openShared([half(desk), half(laptop), half(mini)], {
      things: without("codex", "go"),
    });

    await page.press("Add to Agents");
    await page.tick("Codex");
    await page.press("Which machine gets it first: All at once");
    await page.press(`${laptop} first`);
    await page.open(`#/setups/${id}`, {
      has: [half(desk), offline(half(laptop)), half(mini)],
    });

    expect(told()).toBe(
      `${laptop} is offline now. Pick again which machine gets it first.`
    );
    expect(lastButton()?.getAttribute("aria-disabled")).toBe("true");

    await page.press(lastButton()?.textContent ?? "");
    expect([went(), page.saves()]).toEqual([[], []]);

    await page.press(`Which machine gets it first: ${laptop} first`);
    await page.press(`${mini} first`);
    await page.press(`Add to ${mini}`);

    expect(went()).toEqual([codexTo(mini)]);
  });
});

test("a press on a machine at its first copy goes to the hub at once, which gives it after that one", async () => {
  const { desk, laptop } = fresh();

  await openShared([whole(desk), half(laptop)]);
  page.ends.set(laptop, "going");
  jest.useFakeTimers();
  await page.press(`Update ${laptop}`);
  await agree();
  await page.press("Add to Tools");
  await page.tick("Rust");

  expect(told()).toContain(
    `${laptop} is busy, and gets what it lacks once it is done.`
  );

  await page.press("Add to 2 machines");

  expect(
    page
      .gives()
      .map(({ machines, things }) => [machines, things.map(({ id }) => id)])
  ).toEqual([
    [[laptop], ["codex", "go", SKILL]],
    [[desk, laptop], ["rust"]],
  ]);
  expect(went().map(({ to, tools }) => [to, tools])).toEqual([
    [laptop, ["go"]],
    [desk, ["rust"]],
  ]);
});

test("a press that asks for a restart asks for none on a machine that is off", async () => {
  const { desk, laptop, mini } = fresh();

  await openShared([whole(desk), half(laptop), offline(half(mini))], {
    things: without("codex"),
  });
  await page.press("Add Codex to all");

  expect(question()?.textContent).toContain(
    `restarts T3 Code on ${laptop}, which ends the agent sessions open in it.`
  );

  await agree();

  expect(
    page.gives().map(({ machines, restart }) => [machines, restart])
  ).toEqual([
    [[laptop], true],
    [[mini], false],
  ]);
  expect(went()).toEqual([codexTo(laptop)]);
});

test.each(["member", "viewer"] as const)(
  "a %s has no button that updates one machine or all",
  async (as) => {
    const { desk, laptop, mini } = fresh();
    const has = [whole(desk), half(laptop), half(mini)];
    const id = await openShared(has);

    expect(page.find(`Update ${laptop} and ${mini}`)).toBeDefined();

    await page.open(`#/setups/${id}`, { as, has });

    expect(page.said()).toContain("3 machines share it");
    expect(
      [...document.querySelectorAll("main button")].filter(
        ({ ariaLabel, textContent }) =>
          (ariaLabel ?? textContent).startsWith("Update")
      )
    ).toEqual([]);
  }
);

test("an account waits for no press on a machine without T3 Code, and its row says why", async () => {
  const { desk, laptop } = fresh();

  await openShared(
    [whole(desk), setUp(laptop, { agents: ["claude"], tools: ["node"] })],
    {
      keeps: [{ id: "t3", kind: "app", machine: desk, want: "has" }],
      things: [thing("agent", "claude"), WORK],
    }
  );

  expect(page.find(`Update ${laptop}`)).toBeUndefined();
  expect(page.said()).toContain(`Workno T3 Code on ${laptop}`);
});

const T3 = thing("app", "t3");
const NODE = thing("tool", "node");

const withNew = () => {
  const { desk, laptop } = fresh();

  return {
    laptop,
    has: [
      setUp(desk, { apps: ["t3"] }, { accounts: [work(true)] }),
      setUp(laptop, { tools: ["node"] }),
    ],
  };
};

const appsAndAccounts = () =>
  page
    .copies()
    .map(({ accounts, apps, to }) => [to, apps, accounts.map(({ id }) => id)]);

describe("a machine where T3 Code never ran gets it in one copy with its accounts", () => {
  test("by linking it to one that has both", async () => {
    const { has, laptop } = withNew();

    await page.open("#/setups", { has });
    await page.tick(laptop);

    expect(page.said()).toContain(`${laptop}Gets 1 account and 1 app`);

    await page.submit("Share on 2 machines");

    expect(appsAndAccounts()).toContainEqual([
      laptop,
      ["t3"],
      ["claudeAgent_2"],
    ]);
  });

  test("by its Update, whose line counts both", async () => {
    const { has, laptop } = withNew();

    await openShared(has, { things: [T3, NODE, WORK] });

    expect(page.said()).toContain(`${laptop}2 things behind`);

    await page.press(`Update ${laptop}`);

    expect(appsAndAccounts()).toEqual([[laptop, ["t3"], ["claudeAgent_2"]]]);
  });

  test("by an Update once the account was added to a setup that brings T3 Code", async () => {
    const { has, laptop } = withNew();

    await openShared(has, { things: [T3, NODE] });
    await page.press("Add Work to all");

    expect(question()?.textContent).toContain(
      `${laptop} is not ready, and lacks it until you press Update there.`
    );
  });
});

describe("what a person said of a row", () => {
  test("holds when a machine they picked goes off, comes back or gets the thing", async () => {
    const { desk, laptop, mini } = fresh();

    await page.open("#/setups", {
      has: [whole(desk), whole(mini), half(laptop)],
    });
    expect([isTicked("Go"), isTicked("Codex")]).toEqual([true, true]);
    await page.tick("Go");
    await page.tick("Codex");

    await page.open("#/setups", {
      has: [whole(desk), offline(whole(mini)), half(laptop)],
    });
    expect([isTicked("Go"), isTicked("Codex")]).toEqual([false, false]);

    await page.open("#/setups", {
      has: [whole(desk), half(mini), half(laptop)],
    });
    expect([isTicked("Go"), isTicked("Codex")]).toEqual([false, false]);
  });
});
