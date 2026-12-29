import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import type { Thing } from "../../../packages/machine/src/setup";
import { account, setUp } from "./support/copying";
import { refused, setupsPage } from "./support/setups-page";

const page = setupsPage();
const CODE = "made-up-code#made-up-state";
const CAN = { off: [], signsIn: true, unlisted: 0 };

let nth = 0;

const fresh = () => {
  nth += 1;

  return { desk: `desk-${nth}`, laptop: `laptop-${nth}` };
};

const thingOf = (id: string, name: string) =>
  ({
    about: null,
    id: `claudeAgent:${id}`,
    kind: "account",
    name,
  }) satisfies Thing;

const HOME = "claudeAgent_2";
const LAB = "claudeAgent_3";
const THINGS = [thingOf(HOME, "Home"), thingOf(LAB, "Lab")];

const out = (id: string, name: string) =>
  account(id, name, { signedIn: false });

const machineWith = (name: string, over: Partial<Machine> = {}) =>
  setUp(
    name,
    { agents: ["claude"], apps: ["t3"] },
    { accounts: [out(HOME, "Home"), out(LAB, "Lab")], copying: CAN, ...over }
  );

const openWalk = async (
  has: readonly Machine[],
  { as, first }: { as?: Role; first?: string } = {}
) => {
  page.has(has);

  const id = await page.make({
    keeps: [],
    machines: has.map(({ name }) => name),
    name: "Everyday",
    things: THINGS,
  });

  const asked = first === undefined ? "" : `?machine=${first}`;

  await page.open(`#/setups/${id}/sign-in${asked}`, { as, has });

  return id;
};

const card = () =>
  [...document.querySelectorAll("main section")].flatMap((each) => {
    const label = each.getAttribute("aria-label");

    return label?.startsWith("Sign in to ") === true ? [label] : [];
  })[0];

const sendCode = async () => {
  await page.type("The code", CODE);
  await page.submit("Send the code");
};

const focused = () =>
  document.activeElement?.getAttribute("aria-label") ??
  document.activeElement?.textContent;

describe("the walk of sign-ins", () => {
  test("goes by account, then by machine, and starts none by itself", async () => {
    const { desk, laptop } = fresh();

    await openWalk([machineWith(desk), machineWith(laptop)]);

    expect(page.said()).toContain("4 of 4 left");
    expect(card()).toBe(`Sign in to Home on ${desk}`);
    expect(page.signIns()).toEqual([]);

    await page.press("Get the link");
    expect(page.signIns()).toMatchObject([
      { account: HOME, act: "start", on: desk },
    ]);
    expect(focused()).toBe("Open claude.ai");
  });

  test("goes on to the same account on the next machine once a person signed in", async () => {
    const { desk, laptop } = fresh();

    await openWalk([machineWith(desk), machineWith(laptop)]);
    await page.press("Get the link");
    await sendCode();

    expect(page.said()).toContain("3 of 4 left");
    expect(card()).toBe(`Sign in to Home on ${laptop}`);
    expect(page.said()).toContain("Your browser is signed in to Home already.");
    expect(page.signIns().map(({ act, on }) => [act, on])).toEqual([
      ["start", desk],
      ["code", desk],
      ["start", laptop],
    ]);

    await sendCode();
    expect(card()).toBe(`Sign in to Lab on ${desk}`);
    expect(page.said()).toContain(
      "Sign out at claude.ai first, or open the link in a private window."
    );
  });

  test("signs in to an account whose id the machine writes in other capitals", async () => {
    const { desk } = fresh();

    await openWalk([
      machineWith(desk, {
        accounts: [out(HOME.toUpperCase(), "Home"), out(LAB, "Lab")],
      }),
    ]);
    await page.press("Get the link");
    await sendCode();

    expect(page.said()).toContain("1 of 2 left");
    expect(card()).toBe(`Sign in to Lab on ${desk}`);
  });

  test("says so when all are signed in, and leads back", async () => {
    const { desk } = fresh();
    const id = await openWalk([machineWith(desk)]);

    await page.press("Get the link");
    await sendCode();
    await sendCode();

    expect(page.title()).toBe("All signed in");
    expect(page.find("Back to Everyday")?.getAttribute("href")).toBe(
      `#/setups/${id}`
    );
  });

  test("starts with the machine a person came from", async () => {
    const { desk, laptop } = fresh();

    await openWalk([machineWith(desk), machineWith(laptop)], { first: laptop });

    expect(card()).toBe(`Sign in to Home on ${laptop}`);
  });

  test("leaves one for later, and comes back to it after the others", async () => {
    const { desk } = fresh();

    await openWalk([machineWith(desk)]);
    await page.press(`Skip Home on ${desk}`);
    expect(card()).toBe(`Sign in to Lab on ${desk}`);

    await page.press("Get the link");
    await sendCode();
    expect(card()).toBe(`Sign in to Home on ${desk}`);
    expect(page.find("Go on later")).toBeDefined();
  });

  test("stays at one that failed, with a new link a press away", async () => {
    const { desk } = fresh();

    page.instead(({ body, path }) =>
      path.endsWith("/sign-in") && body.includes('"code"')
        ? {
            body: JSON.stringify({
              at: "failed",
              error: "Nobody was signed in there.",
              why: "wrong-code",
            }),
            status: 409,
          }
        : null
    );
    await openWalk([machineWith(desk)]);
    await page.press("Get the link");
    await sendCode();

    expect(page.said()).toContain("Claude Code did not take that code.");
    expect(card()).toBe(`Sign in to Home on ${desk}`);

    page.instead(() => null);
    await page.press("Get a new link");
    await sendCode();
    expect(card()).toBe(`Sign in to Lab on ${desk}`);
  });

  test("names the account that is another one than elsewhere, with the command that signs it out", async () => {
    const { desk, laptop } = fresh();

    await openWalk([
      machineWith(desk, {
        accounts: [
          account(HOME, "Home", { sameAs: 1 }),
          account(LAB, "Lab", { sameAs: 3 }),
        ],
      }),
      machineWith(laptop, {
        accounts: [
          account(HOME, "Home", { sameAs: 2 }),
          account(LAB, "Lab", { sameAs: 3 }),
        ],
      }),
    ]);

    expect(page.said()).toContain(
      `Home on ${laptop} is not the account it is on ${desk}.`
    );
    expect(page.said()).toContain(
      `CLAUDE_CONFIG_DIR=~/.agent-accounts/${HOME} claude auth logout`
    );
    expect(page.said()).toContain("1 account to sign out of first");
  });

  test("gives the command alone where the machine has an older devbox", async () => {
    const { desk } = fresh();

    await openWalk([machineWith(desk, { copying: { off: [], unlisted: 0 } })]);

    expect(page.find("Get the link")).toBeUndefined();
    expect(page.said()).toContain("claude auth login");
  });

  test.each(["member", "viewer"] as const)(
    "shows a %s which ones wait, and signs nobody in",
    async (as) => {
      const { desk } = fresh();

      await openWalk([machineWith(desk)], { as });

      expect(page.said()).toContain("You see here which ones wait.");
      expect(page.find("Get the link")).toBeUndefined();
      expect(page.said()).toContain("Home");
    }
  );

  test("says that a machine does not answer, and stays there", async () => {
    const { desk } = fresh();

    page.instead(({ path }) =>
      path.endsWith("/sign-in")
        ? refused(502, `${desk} does not answer this hub.`)
        : null
    );
    await openWalk([machineWith(desk)]);
    await page.press("Get the link");

    expect(card()).toBe(`Sign in to Home on ${desk}`);
    expect(page.said()).toContain("2 of 2 left");
  });
});
