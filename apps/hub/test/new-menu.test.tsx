import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";

import { ADD_MACHINE } from "@/lib/dialog";
import { hrefOf } from "@/lib/route";
import type { Offer } from "@/lib/search";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { NewMenu } = await import("@/components/new-menu");

const went: string[] = [];
let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    const settled = Promise.withResolvers<undefined>();
    requestAnimationFrame(() => {
      setTimeout(() => {
        settled.resolve(undefined);
      }, 0);
    });
    await settled.promise;
  });
};

const EVERYTHING = [
  "add-machine",
  "new-database",
  "new-project",
  "projects",
  "provision",
] as const satisfies readonly Offer[];

const show = async (offers: readonly Offer[]) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(
      <>
        <NewMenu
          offers={new Set(offers)}
          onJump={(to) => {
            went.push(hrefOf(to));
          }}
        />
        <input />
        <dialog id={ADD_MACHINE} />
      </>
    );
  });
};

beforeEach(() => {
  went.length = 0;
});

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const press = async (key: string, on: Element | null = document.body) => {
  await step(() => {
    on?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
};

const choices = () => [
  ...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
];

const names = () =>
  choices().map((item) => item.querySelector("span")?.firstChild?.textContent);

const choose = async (name: string) => {
  const item = choices().find(({ textContent }) =>
    textContent.startsWith(name)
  );

  await step(() => {
    item?.click();
  });
};

const button = () => document.querySelector("button");

test("C opens the menu, with only what this hub can make", async () => {
  await show(["add-machine"]);
  await press("c");

  expect(names()).toEqual(["Add a machine"]);
});

test("there is no menu for a role that makes nothing, and C does nothing", async () => {
  await show(["projects"]);
  await press("c");

  expect(button()).toBeNull();
  expect(choices()).toEqual([]);
});

test("a hub that can do it all offers a project, a database, a machine from a file and one you have", async () => {
  await show(EVERYTHING);
  await press("c");

  expect(names()).toEqual([
    "New project",
    "New database",
    "New machine",
    "Add a machine",
  ]);
});

test("C puts the focus in the menu, so the arrows and Escape work from there", async () => {
  await show(EVERYTHING);
  await press("c");

  expect(
    document.querySelector("[role=menu]")?.contains(document.activeElement)
  ).toBe(true);
});

test("C opens nothing behind a page that something else covers", async () => {
  await show(["add-machine"]);
  await step(() => {
    button()?.parentElement?.setAttribute("inert", "");
  });
  await press("c");

  expect(choices()).toEqual([]);
});

test("a C typed into a field opens nothing", async () => {
  await show(["add-machine"]);
  await press("c", document.querySelector("input"));

  expect(choices()).toEqual([]);
});

test.each([
  ["New project", "#/projects/new"],
  ["New database", "#/databases/new"],
  ["New machine", "#/new"],
])("%s leads to its page", async (name, address) => {
  await show(EVERYTHING);
  await press("c");
  await choose(name);

  expect(went).toEqual([address]);
});

test("Add a machine opens its dialog, which gives the focus back to the button", async () => {
  await show(["add-machine"]);
  await step(() => {
    button()?.focus();
  });
  await press("c", button());
  await choose("Add a machine");

  const dialog = document.querySelector("dialog");

  expect(dialog?.open).toBe(true);

  await step(() => {
    dialog?.close();
  });

  expect(document.activeElement).toBe(button());
  expect(went).toEqual([]);
});
