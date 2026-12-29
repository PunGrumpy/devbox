import "@/components/add-dialog";
import "@/components/market-page";
import { afterEach, describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { setUp } from "./support/copying";
import { databaseMachine } from "./support/databases";
import { livePage } from "./support/live-page";
import { allowing } from "./support/machine";
import { bare } from "./support/memory-hub";
import { settle, step } from "./support/step";
import { typeIn } from "./support/type-in";

const HTTP_CREATED = 201;
const SECRET = "devbox_made-up-token-that-is-shown-once";

const TOKEN = {
  deploys: [],
  ended: false,
  endsAt: null,
  id: "3",
  machines: "all",
  madeAt: "2026-12-02T10:00:00Z",
  madeBy: "octocat",
  name: "Codex",
  usedAt: null,
};

let tokens: readonly object[] = [];
let answered: Promise<null> | null = null;

const { show } = livePage(1440, 900, async (path, { method }) => {
  if (path !== "/api/agent-tokens") {
    return null;
  }

  if (method === "GET") {
    return { body: JSON.stringify({ tokens }), status: 200 };
  }

  await answered;
  tokens = [TOKEN];

  return {
    body: JSON.stringify({ ...TOKEN, token: SECRET }),
    status: HTTP_CREATED,
  };
});

afterEach(() => {
  tokens = [];
  answered = null;
});

const main = () => document.querySelector("main");
const dialog = () => document.querySelector<HTMLDialogElement>("dialog.add");
const title = () => dialog()?.querySelector("h2")?.textContent;

const named = (within: ParentNode | null, name: string) =>
  [...(within?.querySelectorAll("button") ?? [])].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name
  );

const press = async (within: ParentNode | null, name: string) => {
  const target = named(within, name);

  if (target === undefined) {
    throw new Error(`no button says ${name}`);
  }

  await step(() => {
    target.focus();
    target.click();
  });
  await settle();
};

const at = async (
  address: string,
  machines: readonly Machine[],
  role: Role = "owner"
) => {
  await show(address, machines, [], "signed-in", role);
  await settle();
};

const LACKING: readonly (readonly [string, Machine, string, string])[] = [
  [
    "#/machines/edge-7/services",
    {
      ...allowing("edge-7"),
      ...setUp("edge-7"),
      host: allowing("edge-7").host,
    },
    "Install it",
    "Install T3 Code",
  ],
  ["#/databases", databaseMachine("edge-7", []), "Make one", "New database"],
  ["#/backups", bare("edge-7"), "Set up backups", "Set up backups"],
  [
    "#/machines/edge-7/activity",
    setUp("edge-7"),
    "Install it",
    "Install Board",
  ],
];

describe.each(LACKING)("at %s", (address, machine, button, called) => {
  test(`"${button}" opens the dialog over the page that lacks the thing`, async () => {
    await at(address, [machine]);
    await press(main(), button);

    expect(dialog()?.open).toBe(true);
    expect(title()).toBe(called);

    await press(dialog(), "Close");

    expect(dialog()).toBeNull();
    expect(named(main(), button)).toBeDefined();
  });

  test("a member is offered no dialog", async () => {
    await at(address, [machine], "member");

    expect(named(main(), button)).toBeUndefined();
  });
});

const NEW = "New token";

const make = async () => {
  await at("#/marketplace/mcp", [setUp("edge-7")]);
  await press(main(), NEW);
  await step(() => {
    typeIn(dialog()?.querySelector("input") ?? null, "Codex");
  });
  await step(() => {
    dialog()?.querySelector("form")?.requestSubmit();
  });
  await settle();
};

const pressEscape = async () => {
  await step(() => {
    dialog()?.dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  await settle();
};

describe("a token that is shown once", () => {
  test("stays on the screen until the person is done with it, whatever else they press", async () => {
    await make();

    expect(dialog()?.textContent).toContain(SECRET);
    expect(named(dialog(), "Close")).toBeUndefined();

    await pressEscape();
    await step(() => {
      dialog()?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      dialog()?.click();
    });
    await settle();

    expect(dialog()?.open).toBe(true);
    expect(dialog()?.textContent).toContain(SECRET);

    await press(dialog(), "Done");

    expect(dialog()).toBeNull();
    expect(document.documentElement.outerHTML).not.toContain(SECRET);
    expect(main()?.textContent).toContain("1 agent has a token.");
  });

  test("waits on its entry's page where the dialog closed before it was made", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    answered = promise;
    await make();
    await pressEscape();

    expect(dialog()?.open).toBe(false);
    expect(main()?.textContent).toContain("Waiting for an answer.");

    resolve(null);
    await settle();

    expect(main()?.textContent).toContain(
      "Its token is made, and shown only once."
    );

    await press(main(), "Show it");

    expect(dialog()?.open).toBe(true);
    expect(dialog()?.textContent).toContain(SECRET);

    await press(dialog(), "Done");
  });
});
