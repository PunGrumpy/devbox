import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { thing, waitOf } from "../../../packages/cli/test/support/setups";
import type { SetupAsked } from "../../../packages/machine/src/setup";
import { agree, question } from "./support/buttons";
import { account, setUp } from "./support/copying";
import { refused, setupsPage } from "./support/setups-page";
import {
  fresh,
  half,
  offline,
  THINGS,
  whole,
  work,
} from "./support/setups-pair";

const page = setupsPage();

const shared = (
  machines: readonly string[],
  over: Partial<SetupAsked> = {}
) => ({ keeps: [], machines, name: "Everyday", things: THINGS, ...over });

const openShared = async (
  has: readonly Machine[],
  { as, ...over }: Partial<SetupAsked> & { as?: Role } = {}
) => {
  page.has(has);

  const id = await page.make(
    shared(
      has.map(({ name }) => name),
      over
    )
  );

  await page.open(`#/setups/${id}`, { as, has });

  return id;
};

const isOff = (name: string) =>
  page.find(name)?.getAttribute("aria-disabled") === "true";

const dialog = () => document.querySelector("dialog[open]")?.textContent;

const menu = () => document.querySelector("[role=menu]");

const acts = () =>
  [
    ...(menu()?.querySelectorAll("[role=menuitem]:not([aria-disabled])") ?? []),
  ].map(({ textContent }) => textContent);

describe("linking machines", () => {
  test("changes nothing before the press, then keeps the setup and gives each machine what it lacks", async () => {
    const { desk, laptop } = fresh();

    await page.open("#/setups", { has: [whole(desk), half(laptop)] });
    expect(page.said()).toContain("Nothing comes off any machine.");
    expect(page.saves()).toEqual([]);
    expect(page.copies()).toEqual([]);

    await page.type("Name", "Everyday");
    await page.tick("Go");
    expect(page.said()).toContain(
      `Installing Codex restarts T3 Code on ${laptop}, which ends the agent sessions open in it.`
    );
    await page.submit("Share on 2 machines");

    const [setup] = await page.kept();

    expect(page.saves()).toHaveLength(1);
    expect(setup).toMatchObject({
      keeps: [{ id: "go", kind: "tool", machine: desk, want: "has" }],
      name: "Everyday",
    });
    expect(setup?.machines.map(({ name }) => name).toSorted()).toEqual([
      desk,
      laptop,
    ]);
    expect(page.copies()).toMatchObject([
      { agents: ["codex"], restart: true, to: laptop, tools: [] },
    ]);
    expect(location.hash).toBe(`#/setups/${setup?.id}`);
  });

  test("says why the hub did not keep it, and gives no machine anything", async () => {
    const { desk, laptop } = fresh();
    const why = `Nothing was saved. ${laptop} shares Work already. Take it out of there first.`;

    page.instead(({ method, path }) =>
      path === "/api/setups" && method === "POST" ? refused(409, why) : null
    );
    await page.open("#/setups", { has: [whole(desk), half(laptop)] });
    await page.submit("Share on 2 machines");

    expect(page.said()).toContain(why);
    expect(page.copies()).toEqual([]);
    expect(isOff("Share on 2 machines")).toBe(false);
  });

  test("keeps an account that has no name on a machine, by its id", async () => {
    const { desk, laptop } = fresh();
    const nameless = [work(true), account("claudeAgent_3", " ")];

    await page.open("#/setups", {
      has: [whole(desk, { accounts: nameless }), half(laptop)],
    });
    await page.submit("Share on 2 machines");

    const [setup] = await page.kept();

    expect(
      setup?.things.flatMap(({ kind, name }) =>
        kind === "account" ? [name] : []
      )
    ).toEqual(["Work", "claudeAgent_3"]);
  });

  test("takes a machine out of the question, and asks nothing with none picked", async () => {
    const { desk, laptop } = fresh();

    await page.open("#/setups", { has: [whole(desk), half(laptop)] });
    await page.tick(laptop);
    expect(page.find(`Make it from ${desk}`)).toBeDefined();

    await page.tick(desk);
    expect(isOff("Pick a machine first")).toBe(true);

    await page.submit("Pick a machine first");
    expect(page.saves()).toEqual([]);
  });

  test("says of an account that is another one there what it is, and signs nobody out", async () => {
    const { desk, laptop } = fresh();

    await page.open("#/setups", {
      has: [
        whole(desk, { accounts: [work(true, { sameAs: 1 })] }),
        half(laptop, { accounts: [work(true, { sameAs: 2 })] }),
      ],
    });

    expect(page.said()).toContain("Not the same account");
    expect(page.said()).toContain(`Workstays on ${desk} alone`);
    expect(page.said()).toContain(`Workstays on ${laptop} alone`);
  });

  test.each(["member", "viewer"] as const)(
    "is not for a %s, who reads what the page is for",
    async (as) => {
      const { desk, laptop } = fresh();

      await page.open("#/setups", { as, has: [whole(desk), half(laptop)] });

      expect(page.said()).toContain("Linking machines");
      expect(document.querySelectorAll("main input")).toHaveLength(0);
      expect(document.querySelectorAll("main [type=submit]")).toHaveLength(0);
    }
  );
});

describe("a machine that lacks some of the setup", () => {
  test("gets it by one press, once a person agreed to what ends there", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), half(laptop)]);
    await page.press(`Update ${laptop}`);

    expect(page.copies()).toEqual([]);
    expect(question()?.textContent).toContain(
      `Installing Codex restarts T3 Code on ${laptop}, which ends the agent sessions open in it.`
    );

    await agree();
    expect(page.copies()).toMatchObject([
      {
        agents: ["codex"],
        apps: [],
        restart: true,
        to: laptop,
        tools: ["go"],
      },
    ]);
  });

  test("gets it at once where nothing ends", async () => {
    const { desk, laptop } = fresh();

    await openShared([
      whole(desk),
      setUp(laptop, { agents: ["claude", "codex"], apps: ["t3"] }),
    ]);
    await page.press(`Update ${laptop}`);

    expect(question()).toBeNull();
    expect(page.copies()).toMatchObject([
      { accounts: [{ id: "claudeAgent_2" }], agents: [], restart: false },
    ]);
  });

  test("shows what stopped it, and the hub goes on from there by itself", async () => {
    const { desk, laptop } = fresh();

    const failed = {
      endedAt: "2026-12-02T10:16:00Z",
      id: "20261202-101500-0a1b",
      startedAt: "2026-12-02T10:15:00Z",
      status: "failed" as const,
      tail: ["Error: could not install go: no space left on device"],
      what: "copy" as const,
    };

    page.ends.set(laptop, failed.tail);
    const id = await openShared([whole(desk), half(laptop)]);

    await page.press(`Update ${laptop}`);
    await agree();
    expect(page.said()).toContain("no space left on device");

    await page.open(`#/setups/${id}`, {
      has: [
        whole(desk),
        setUp(
          laptop,
          { agents: ["claude", "codex"], apps: ["t3"], tools: ["node"] },
          { accounts: [work(true)], runs: [failed] }
        ),
      ],
    });
    await page.hears();

    expect(page.find(`Try again ${laptop}`)).toBeUndefined();
    expect(page.gives()).toHaveLength(1);
    expect(page.copies()).toHaveLength(2);
    expect(page.copies()[1]).toMatchObject({
      agents: [],
      restart: false,
      tools: ["go"],
    });
  });

  test("says why the hub tries no more, and gives it again with one press", async () => {
    const { desk, laptop } = fresh();
    const id = await openShared([whole(desk), half(laptop)]);

    page.waits(
      id,
      waitOf(laptop, [thing("tool", "go")], {
        state: "stopped",
        tries: 2,
        trouble: "could not install go: no space left on device",
      })
    );
    await page.hears();
    expect(page.said()).toContain("no space left on device");

    await page.press(`Try again ${laptop}`);
    await agree();
    expect(page.copies()).toMatchObject([
      { agents: ["codex"], restart: true, to: laptop, tools: ["go"] },
    ]);
  });

  test("restarts T3 Code and goes on where the machine waits for that, once a person agreed", async () => {
    const { desk, laptop } = fresh();

    const waits = {
      endedAt: "2026-12-02T09:16:00Z",
      id: "20261202-091500-0a1b",
      startedAt: "2026-12-02T09:15:00Z",
      status: "failed" as const,
      tail: [
        "Error: there is no terminal to ask on, so T3 Code runs on as it was",
      ],
      what: "copy" as const,
    };

    await openShared([
      whole(desk),
      setUp(
        laptop,
        { agents: ["claude", "codex"], apps: ["t3"], tools: ["node"] },
        { accounts: [work(true)], runs: [waits] }
      ),
    ]);
    await page.press(`Go on ${laptop}`);

    expect(page.copies()).toEqual([]);
    expect(question()?.textContent).toBe(
      `Going on restarts T3 Code on ${laptop}, which ends the agent sessions open in it.CancelRestart and go on`
    );

    await agree();
    expect(page.copies()).toMatchObject([
      { agents: [], restart: true, to: laptop, tools: ["go"] },
    ]);
  });

  test("has no button while it is off, and its line says only that", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), offline(half(laptop))]);

    expect(page.said()).toContain("Offline");
    expect(page.find(`Update ${laptop}`)).toBeUndefined();
  });

  test("goes with the others by one press on all", async () => {
    const { desk, laptop, mini } = fresh();

    await openShared([whole(desk), half(laptop), half(mini)]);
    await page.press(`Update ${laptop} and ${mini}`);
    await agree();

    expect(page.copies().map(({ to }) => to)).toEqual([laptop, mini]);
  });

  test("is a member's to read and an owner's to change", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), half(laptop)], { as: "member" });

    expect(page.find(`Update ${laptop}`)).toBeUndefined();
    expect(page.find("Add")).toBeUndefined();
    expect(page.find("Add to Skills")).toBeUndefined();
    await page.press("Where Go is");
    expect(acts()).toEqual([]);
  });
});

describe("the menu of a thing", () => {
  test("says where it is, and leaves it out on the machine that lacks it", async () => {
    const { desk, laptop } = fresh();
    const id = await openShared([whole(desk), half(laptop)]);

    await page.press("Where Go is");
    expect(menu()?.textContent).toContain(`${desk}has it`);
    expect(acts()).toEqual([
      `Give it to ${laptop} now`,
      `Leave it out on ${laptop}`,
    ]);

    await page.press(`Leave it out on ${laptop}`);

    expect(page.saves().at(-1)).toEqual({
      method: "PUT",
      path: `/api/setups/${id}`,
      sent: {
        keep: [{ id: "go", kind: "tool", machine: laptop, want: "not" }],
      },
    });
    expect(page.copies()).toEqual([]);
    expect(page.said()).toContain(`Left Go out on ${laptop}`);
  });

  test("puts it back on a machine it was left out on, which gets it then", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), half(laptop)], {
      keeps: [{ id: "go", kind: "tool", machine: laptop, want: "not" }],
    });
    await page.press("Where Go is");
    await page.press(`Put it on ${laptop} too`);

    expect(page.saves().at(-1)?.sent).toEqual({
      keep: [{ id: "go", kind: "tool", machine: laptop, want: null }],
    });
    expect(page.copies()).toMatchObject([{ to: laptop, tools: ["go"] }]);
  });

  test("asks before it ends the sessions of a machine", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), half(laptop)]);
    await page.press("Where Codex is");
    await page.press(`Give it to ${laptop} now`);

    expect(page.copies()).toEqual([]);
    expect(question()?.textContent).toContain("ends the agent sessions");

    await agree();
    expect(page.copies()).toMatchObject([
      { agents: ["codex"], restart: true, to: laptop, tools: [] },
    ]);
  });
});

describe("what a machine has beside the setup", () => {
  const without = THINGS.filter(({ id }) => id !== "go");

  test("comes to all once a person read who gets it", async () => {
    const { desk, laptop } = fresh();

    const id = await openShared([whole(desk), half(laptop)], {
      things: without,
    });

    await page.press("Add Go to all");
    expect(page.saves()).toEqual([]);
    expect(question()?.textContent).toContain(laptop);

    await agree();
    expect(page.saves().at(-1)).toMatchObject({
      path: `/api/setups/${id}`,
      sent: { add: [{ id: "go", kind: "tool" }] },
    });
    expect(page.copies()).toMatchObject([{ agents: [], tools: ["go"] }]);
  });

  test("stays where it is by one press", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), half(laptop)], { things: without });
    await page.press(`Keep Go on ${desk} only`);

    expect(page.saves().at(-1)?.sent).toEqual({
      keep: [{ id: "go", kind: "tool", machine: desk, want: "has" }],
    });
    expect(page.copies()).toEqual([]);
    expect(page.find(`Keep Go on ${desk} only`)).toBeUndefined();
  });

  test("shows the hub's no beside the row, and gives nothing", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), half(laptop)], { things: without });
    page.instead(({ method }) =>
      method === "PUT" ? refused(422, "Nothing was saved. Too many.") : null
    );
    await page.press("Add Go to all");
    await agree();

    expect(page.said()).toContain("Nothing was saved. Too many.");
    expect(page.copies()).toEqual([]);
    expect(isOff("Add Go to all")).toBe(false);
  });
});

const pickRust = async () => {
  const { desk, laptop } = fresh();
  const id = await openShared([whole(desk), whole(laptop)]);

  await page.press("Add to Tools");
  await page.tick("Rust");

  return { desk, id, laptop };
};

describe("Add", () => {
  test("puts it on every machine at once", async () => {
    const { desk, id, laptop } = await pickRust();

    expect(dialog()).toContain(`${desk} and ${laptop} get it now.`);
    await page.press("Add to 2 machines");

    expect(page.saves().at(-1)).toMatchObject({
      path: `/api/setups/${id}`,
      sent: { add: [{ id: "rust", kind: "tool" }] },
    });
    expect(page.copies().map(({ to, tools }) => [to, tools])).toEqual([
      [desk, ["rust"]],
      [laptop, ["rust"]],
    ]);
    expect(dialog()).toBeUndefined();
  });

  test("puts it on one machine first, and the other waits for its own press", async () => {
    const { desk, laptop } = await pickRust();

    await page.press("Which machine gets it first: All at once");
    await page.press(`${laptop} first`);
    expect(dialog()).toContain(
      `${laptop} gets it now. The other one lacks it until you press Update there.`
    );
    await page.press(`Add to ${laptop}`);

    expect(page.copies().map(({ to }) => to)).toEqual([laptop]);
    expect(page.find(`Update ${desk}`)).toBeDefined();
  });

  test("names the repo of a skill, by what the person typed", async () => {
    const { desk, laptop } = fresh();

    await openShared([whole(desk), whole(laptop)]);
    await page.press("Add to Skills");
    await page.type(
      "Find a skill, an agent, an app, a tool or an account",
      "studio-kit/skills"
    );
    await page.tick("skills studio-kit/skills");

    expect(dialog()).toContain(
      "Your agents do what a skill says. This one is from studio-kit/skills."
    );
  });

  test("stays open with what was picked when the hub says no", async () => {
    await pickRust();
    page.instead(({ method }) =>
      method === "PUT" ? refused(503, "The hub keeps no setups now.") : null
    );
    await page.press("Add to 2 machines");

    expect(dialog()).toContain("The hub keeps no setups now.");
    expect(page.copies()).toEqual([]);
    expect(isOff("Add to 2 machines")).toBe(false);
  });
});

const openEarly = async () => {
  const { desk, laptop, mini } = fresh();

  page.has([half(desk), half(laptop), whole(mini)]);

  const id = await page.make(shared([desk, laptop]));

  location.hash = `#/setups/${id}/join?machine=${mini}`;
  await page.open(location.hash, { as: "viewer" });
  expect(page.said()).toContain("Everyday");
  expect(dialog()).toBeUndefined();

  return { id, mini };
};

describe("who shares it", () => {
  test("another machine joins with what it has kept beside, and gets what it lacks", async () => {
    const { desk, laptop, mini } = fresh();

    page.has([half(desk), half(laptop), whole(mini)]);

    const id = await page.make({
      keeps: [],
      machines: [desk, laptop],
      name: "Everyday",
      things: [thing("tool", "rust")],
    });

    await page.open(`#/setups/${id}/join?machine=${mini}`);
    expect(dialog()).toContain(`Add a machine to Everyday`);
    await page.press(`Add ${mini}`);

    expect(page.saves().at(-1)).toMatchObject({
      path: `/api/setups/${id}`,
      sent: { join: [mini] },
    });
    expect(page.copies().map(({ to, tools }) => [to, tools])).toEqual([
      [mini, ["rust"]],
    ]);
  });

  describe("the question of an address, when it can only be asked late", () => {
    test("comes to a person who has pressed nothing", async () => {
      const { mini } = await openEarly();

      await page.open(location.hash, { as: "owner" });

      expect(dialog()).toContain(`Add ${mini}`);
    });

    test.each([
      ["a key", () => new KeyboardEvent("keydown", { key: "Tab" })],
      ["the page", () => new PointerEvent("pointerdown")],
    ])("leaves a person who pressed %s where they are", async (_, pressed) => {
      const { id } = await openEarly();
      const link = document.querySelector<HTMLElement>("#content a");

      window.dispatchEvent(pressed());
      link?.focus();
      await page.open(location.hash, { as: "owner" });

      expect(dialog()).toBeUndefined();
      expect(document.activeElement).toBe(link);
      expect(location.hash).toBe(`#/setups/${id}`);
    });

    test("does not come by way of an address that leads to it either, once a person pressed something", async () => {
      const { desk, laptop, mini } = fresh();

      page.has([half(desk), half(laptop), whole(mini)]);
      location.hash = `#/setups/new?machine=${mini}`;
      await page.follow();
      window.dispatchEvent(new PointerEvent("pointerdown"));

      const id = await page.make(shared([desk, laptop]));

      await page.hears();
      await page.follow();
      expect(location.hash).toBe(`#/setups/${id}`);
      expect(dialog()).toBeUndefined();
    });

    test("comes after a key that is only held, or that does nothing alone", async () => {
      const { mini } = await openEarly();

      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", repeat: true })
      );
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Meta" }));
      await page.open(location.hash, { as: "owner" });

      expect(dialog()).toContain(`Add ${mini}`);
    });

    test("still comes to the press that asks for it, and stays through the next ones", async () => {
      const { id, mini } = await openEarly();

      window.dispatchEvent(new PointerEvent("pointerdown"));
      await page.open(location.hash, { as: "owner" });
      await page.follow();
      window.dispatchEvent(new PointerEvent("pointerdown"));
      location.hash = `#/setups/${id}/join?machine=${mini}`;
      await page.follow();
      expect(dialog()).toContain(`Add ${mini}`);

      window.dispatchEvent(new PointerEvent("pointerdown"));
      await page.follow();
      expect(dialog()).toContain(`Add ${mini}`);
    });
  });

  test("a machine leaves with all it has, once a person agreed", async () => {
    const { desk, laptop } = fresh();
    const id = await openShared([whole(desk), whole(laptop)]);

    await page.press(`More actions for ${laptop}`);
    await page.press("Take out of Everyday");
    expect(page.saves()).toEqual([]);
    expect(question()?.textContent).toContain(`${laptop} keeps everything`);

    await agree();
    expect(page.saves().at(-1)).toMatchObject({
      path: `/api/setups/${id}`,
      sent: { leave: [laptop] },
    });
    expect(page.copies()).toEqual([]);
  });

  test("shows what a machine gone from the hub was, and lets it leave", async () => {
    const { desk, laptop } = fresh();
    const id = await openShared([whole(desk), whole(laptop)]);

    await page.open(`#/setups/${id}`, { has: [whole(desk)] });

    expect(page.said()).toContain(laptop);
    expect(page.find(`Update ${laptop}`)).toBeUndefined();
    expect(page.find(`More actions for ${laptop}`)).toBeDefined();
  });
});

describe("the name of a setup", () => {
  test("changes once it is one the hub takes", async () => {
    const { desk, laptop } = fresh();
    const id = await openShared([whole(desk), whole(laptop)]);

    await page.press("More actions for Everyday");
    await page.press("Rename");
    await page.type("Name", "devbox");
    expect(isOff("Rename")).toBe(true);

    await page.type("Name", "  ชุดของฉัน ");
    await page.submit("Rename");

    expect(page.saves().at(-1)).toEqual({
      method: "PUT",
      path: `/api/setups/${id}`,
      sent: { name: "ชุดของฉัน" },
    });
    expect(page.title()).toBe("ชุดของฉัน");
  });

  test("goes with the setup when a person stops sharing it, and no machine loses a thing", async () => {
    const { desk, laptop } = fresh();
    const id = await openShared([whole(desk), whole(laptop)]);

    await page.press("More actions for Everyday");
    await page.press("Stop sharing");
    expect(question()?.textContent).toContain(
      "The 2 machines keep everything they have"
    );

    await agree();
    expect(page.saves().at(-1)).toMatchObject({
      method: "DELETE",
      path: `/api/setups/${id}`,
    });
    expect(await page.kept()).toEqual([]);
    expect(page.copies()).toEqual([]);
    expect(location.hash).toBe("#/setups");
  });
});

describe("a hub that does not answer", () => {
  test("says so once, and shows the setups when it is back", async () => {
    const { desk, laptop } = fresh();
    const has = [whole(desk), whole(laptop)];

    page.has(has);

    const id = await page.make(shared([desk, laptop]));

    page.instead(({ path }) =>
      path.startsWith("/api/setups")
        ? refused(503, "This hub cannot read its setups now.")
        : null
    );
    await page.open(`#/setups/${id}`, { has });

    expect(page.said()).toContain("This hub cannot read its setups now.");
    expect(page.said()).not.toContain("No such setup");

    page.instead(() => null);
    await page.press("Try again");
    expect(page.title()).toBe("Everyday");
  });

  test("says that a setup is gone, and where the others are", async () => {
    const { desk } = fresh();

    await page.open("#/setups/0a1b2c3d4e5f", { has: [whole(desk)] });

    expect(page.said()).toContain("No such setup");
    expect(page.find("See all setups")).toBeDefined();
  });
});
