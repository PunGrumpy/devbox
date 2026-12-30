import { beforeEach, describe, expect, test } from "bun:test";

import type { Host, Machine } from "@/lib/machines";
import type { ProjectsState } from "@/lib/projects-store";

import { database, databaseMachine } from "./support/databases";
import { loseFocus } from "./support/focus";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { backedUp } from "./support/memory-hub";
import { project, release } from "./support/projects";
import { settle, step } from "./support/step";
import { typeIn } from "./support/type-in";

const { leave, show } = livePage(1280);

const HOST: Host = {
  disks: [],
  ops: ["restart-unit", "journal", "updates", "reboot"],
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T10:00:00.000Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
};

const press = async (
  key: string,
  on: Element = document.body,
  init: KeyboardEventInit = {}
) => {
  await step(() => {
    on.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key,
        ...init,
      })
    );
  });
};

beforeEach(() => {
  location.hash = "";
});

describe("G then a key", () => {
  test("opens that page from anywhere on the page", async () => {
    await show("#/");
    await press("g");
    await press("m");

    expect(location.hash).toBe("#/machines");
  });

  test("opens nothing while the keys are typed into a field", async () => {
    await show("#/machines");

    const field = document.querySelector("main input");

    if (field === null) {
      throw new Error("the machine list has no search field");
    }

    await press("g", field);
    await press("a", field);

    expect(location.hash).toBe("");
  });

  test("opens nothing while a menu is open over the page", async () => {
    await show("#/");
    await press("c");
    await press("g", document.activeElement ?? undefined);
    await press("m", document.activeElement ?? undefined);

    expect(document.querySelector("[role=menu]")).not.toBeNull();
    expect(location.hash).toBe("");
  });

  test("opens that page from a machine's, whose shut menus stay in the document", async () => {
    await show("#/machines/edge-7", [machine("edge-7", { host: HOST })]);

    expect(
      document.querySelector("[role=menu][hidden], [role=listbox][hidden]")
    ).not.toBeNull();

    await press("g");
    await press("a");

    expect(location.hash).toBe("#/agents");
  });

  test("opens nothing while a list is open, and that page once it is shut", async () => {
    await show("#/");

    const popup = document.createElement("div");
    const list = document.createElement("div");
    list.setAttribute("role", "listbox");
    popup.append(list);
    document.body.append(popup);

    await press("g");
    await press("a");

    expect(location.hash).not.toBe("#/agents");

    popup.hidden = true;

    await press("g");
    await press("a");
    popup.remove();

    expect(location.hash).toBe("#/agents");
  });

  test("leaves the page where it is when typed on the shut switcher", async () => {
    await show("#/machines/edge-7", [machine("edge-7"), machine("node-9")]);

    const switcher = document.querySelector(
      '[aria-label="Switch to another machine"]'
    );

    if (switcher === null) {
      throw new Error("the page has no switcher");
    }

    await press("n", switcher);

    expect(location.hash).not.toContain("node-9");
  });

  test("is named on the link it stands for", async () => {
    await show("#/");

    expect(
      document
        .querySelector('aside a[href="#/agents"]')
        ?.getAttribute("aria-keyshortcuts")
    ).toBe("G A");
  });
});

const inSide = (selector: string) =>
  document.querySelector<HTMLElement>(`aside nav ${selector}`);

const onFocus = async (pressed: string) => {
  await press(pressed, document.activeElement ?? undefined);

  return document.activeElement;
};

describe("the rows of the sidebar", () => {
  test("are walked with the arrow keys, Home and End, from one group into the next", async () => {
    await show("#/", [machine("edge-7"), machine("edge-9")]);

    await step(() => {
      inSide('a[href="#/"]')?.focus();
    });

    expect(await onFocus("ArrowUp")).toBe(inSide('a[href="#/"]'));
    expect(await onFocus("ArrowDown")).toBe(inSide('a[href="#/look"]'));
    expect(await onFocus("End")).toBe(inSide('a[href="#/settings"]'));
    expect(await onFocus("Home")).toBe(inSide('a[href="#/"]'));

    await step(() => {
      inSide('a[href="#/activity"]')?.focus();
    });
    expect(await onFocus("ArrowDown")).toBe(inSide('a[href="#/machines"]'));
  });
});

const searchPanel = () =>
  document.querySelector<HTMLDialogElement>(
    'dialog[aria-label="Search the hub"]'
  );

describe("search opened by its key where nothing has focus", () => {
  test("leaves the keyboard on the page once it is closed", async () => {
    await show("#/");
    await press("/");
    await step(() => {
      loseFocus();
      searchPanel()?.close();
    });

    expect(searchPanel()?.open).toBe(false);
    expect(document.activeElement?.id).toBe("content");
  });
});

const side = () => document.querySelector<HTMLElement>("[data-side]");

describe("on a Thai layout, the key in the same place", () => {
  test("opens a page after G", async () => {
    await show("#/");
    await press("เ", document.body, { code: "KeyG" });
    await press("ท", document.body, { code: "KeyM" });

    expect(location.hash).toBe("#/machines");
  });

  test.each([
    { code: "Slash", key: "ฝ" },
    { code: "KeyK", ctrlKey: true, key: "า" },
  ])("opens search: %o", async ({ key: typed, ...init }) => {
    await show("#/");
    await press(typed, document.body, init);

    expect(searchPanel()?.open).toBe(true);
  });

  test("folds the sidebar away and brings it back", async () => {
    await show("#/");
    await press("บ", document.body, { code: "BracketLeft" });
    expect(side()?.dataset.side).toBe("folded");

    await press("บ", document.body, { code: "BracketLeft" });
    expect(side()?.dataset.side).toBe("shown");
  });
});

const key = async (pressed: string) => {
  const on = document.activeElement;

  if (on === null) {
    throw new Error("nothing has focus");
  }

  await press(pressed, on);
};

const peek = () => document.querySelector('aside[aria-label^="Peek at"]');

const fleet = [machine("build-2"), machine("edge-7"), machine("lab-3")];

const row = (name: string) => {
  const link = [
    ...document.querySelectorAll<HTMLElement>("table a[data-row]"),
  ].find(({ textContent }) => textContent === name);

  if (link === undefined) {
    throw new Error(`no row for ${name}`);
  }

  return link;
};

const focusRow = async (name: string) => {
  await show("#/machines", fleet);

  await step(() => {
    row(name).focus();
  });
};

describe("the machine table", () => {
  test("moves between machines with J and K", async () => {
    await focusRow("build-2");
    await key("j");
    expect(document.activeElement?.textContent).toBe("edge-7");

    await key("k");
    expect(document.activeElement?.textContent).toBe("build-2");
  });

  test("peeks at the machine on Space, follows the row, and closes on Space or Escape", async () => {
    await focusRow("build-2");
    expect(peek()).toBeNull();

    await key(" ");
    expect(peek()?.getAttribute("aria-label")).toBe("Peek at build-2");
    expect(peek()?.textContent).toContain("Nothing needs a look.");

    await key("j");
    expect(peek()?.getAttribute("aria-label")).toBe("Peek at edge-7");

    await key("Escape");
    expect(peek()).toBeNull();

    await key(" ");
    await key(" ");
    expect(peek()).toBeNull();
  });

  test("closes the peek when focus leaves the table", async () => {
    await focusRow("build-2");
    await key(" ");

    await step(() => {
      document.querySelector<HTMLElement>("main input")?.focus();
    });

    expect(peek()).toBeNull();
  });
});

const many = Array.from({ length: 80 }, (_, at) => backedUp(`node-${at}`));
const stores = Array.from({ length: 80 }, (_, at) => database(`store-${at}`));

const shop = {
  phase: "ready",
  projects: [
    project("shop", { releases: [release("3"), release("2"), release("1")] }),
  ],
} satisfies ProjectsState;

const pageLinks = () => [
  ...document.querySelectorAll<HTMLElement>("#content :is(td, [data-line]) a"),
];

const openShop = async (address: string) => {
  await show(address, fleet, [], "signed-in", "owner", shop);
  await settle();
};

const leaveBy = async (
  link: HTMLElement | undefined,
  machines: readonly Machine[]
) => {
  const href = link?.getAttribute("href") ?? "";

  await step(() => {
    link?.focus();
  });
  await show(href, machines);
  expect(document.activeElement?.id).toBe("content");

  return href;
};

const leaveByLast = async (from: string, machines: readonly Machine[]) => {
  await show(from, machines);
  await settle();

  return await leaveBy(pageLinks().at(-1), machines);
};

describe("a page that opens", () => {
  test("takes the focus its last page lost, and Back returns it to the row it left", async () => {
    await show("#/machines", fleet);
    expect(document.activeElement).toBe(document.body);

    await focusRow("edge-7");
    await show("#/machines/edge-7", fleet);
    expect(document.activeElement?.id).toBe("content");

    await show("#/machines", fleet);
    expect(document.activeElement).toBe(row("edge-7"));
  });

  test.each([
    ["#/backups", "a machine", many],
    ["#/databases", "a database", [databaseMachine("edge-7", stores)]],
  ])(
    "gives the focus back on %s to the link to %s it was left by, a late row's too",
    async (from, _, machines) => {
      const href = await leaveByLast(from, machines);

      await show(from, machines);
      await settle();
      expect(document.activeElement?.getAttribute("href")).toBe(href);
    }
  );

  test("gives it back to the same one of the links that lead to one place", async () => {
    await openShop("#/releases");

    const [, link] = pageLinks();
    const href = link?.getAttribute("href") ?? "";

    expect(pageLinks().map((each) => each.getAttribute("href"))).toEqual([
      href,
      href,
      href,
    ]);

    await step(() => {
      link?.focus();
    });
    await openShop(href);
    await openShop("#/releases");

    expect(pageLinks().map((each) => each === document.activeElement)).toEqual([
      false,
      true,
      false,
    ]);
  });

  test("gives it back from another tab of what the link opened", async () => {
    const href = await leaveByLast("#/backups", many);

    await show(`${href}/logs`, many);
    await show("#/backups", many);
    await settle();
    expect(document.activeElement?.getAttribute("href")).toBe(href);
  });

  test("starts at the top of a list that is opened anew", async () => {
    await leaveByLast("#/backups", many);
    await show("#/", many);
    await show("#/backups", many);
    await settle();
    expect(document.activeElement?.id).toBe("content");
  });

  test("moves nobody who goes on before a late row is there", async () => {
    await leaveByLast("#/backups", many);
    await show("#/backups", many);

    const home = document.querySelector<HTMLElement>('aside a[href="#/"]');

    await step(() => {
      home?.focus();
    });
    await settle();
    expect(document.activeElement).toBe(home);
  });

  test("leaves the focus on the sidebar's link that opened it", async () => {
    await show("#/look", fleet);

    const link = document.querySelector<HTMLElement>('aside a[href="#/"]');

    await step(() => {
      link?.focus();
    });
    await show("#/", fleet);

    expect(link).not.toBeNull();
    expect(document.activeElement).toBe(link);
  });

  test("leaves the focus in the sidebar for a person who goes back from a machine there", async () => {
    await show("#/machines", fleet);
    await show("#/machines/edge-7", fleet);

    const back = document.querySelector<HTMLElement>(
      'aside [data-level=places] a[href="#/machines"]'
    );

    await step(() => {
      back?.focus();
    });
    await show("#/machines", fleet);

    expect(back).not.toBeNull();
    expect(
      document.activeElement?.matches(
        'aside [data-level=areas] a[href="#/machines"]'
      )
    ).toBe(true);
  });

  test.each([
    ["#/", "Home · devbox hub"],
    ["#/machines/edge-7/logs", "edge-7 · devbox hub"],
    ["#/marketplace/mcp", "This hub, for your agents · devbox hub"],
  ])("at %s names itself in the window's title, %s", async (address, title) => {
    await show(address, fleet);

    expect(document.title).toBe(title);
  });

  test("takes its name out of the title when the person signs out", async () => {
    await show("#/machines/edge-7", fleet);
    await leave();

    expect(document.title).toBe("devbox hub");
  });
});

describe("search from a key", () => {
  test("gives the focus back to the row it was opened from", async () => {
    await focusRow("edge-7");
    await key("/");
    expect(searchPanel()?.open).toBe(true);

    await step(() => {
      searchPanel()?.dispatchEvent(new Event("cancel", { cancelable: true }));
    });

    expect(searchPanel()?.open).toBe(false);
    expect(document.activeElement).toBe(row("edge-7"));
  });

  test("gives it back to its own button when that opened it", async () => {
    await show("#/machines", fleet);

    const button = document.querySelector<HTMLElement>(
      'aside button[aria-label="Search"]'
    );

    await step(() => {
      button?.click();
    });
    expect(searchPanel()?.open).toBe(true);

    await step(() => {
      searchPanel()?.dispatchEvent(new Event("cancel", { cancelable: true }));
    });

    expect(button).not.toBeNull();
    expect(document.activeElement).toBe(button);
  });

  test("gives it back to its own button when a key opened it from there", async () => {
    await show("#/machines", fleet);

    const button = document.querySelector<HTMLElement>(
      'aside button[aria-label="Search"]'
    );

    await step(() => {
      button?.focus();
    });
    await key("/");
    expect(searchPanel()?.open).toBe(true);

    const panel = searchPanel();
    const shut = panel?.close.bind(panel);

    Object.assign(panel ?? {}, {
      close: () => {
        const hidden = button?.style.visibility === "hidden";
        shut?.();

        if (hidden) {
          document.querySelector<HTMLElement>("#content")?.focus();
        }
      },
    });

    await step(() => {
      searchPanel()?.dispatchEvent(new Event("cancel", { cancelable: true }));
    });

    expect(button).not.toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

const field = () =>
  searchPanel()?.querySelector<HTMLInputElement>("[role=combobox]") ?? null;

const spoken = () => {
  const id = field()?.getAttribute("aria-activedescendant");
  const option = id === null ? null : document.querySelector(`[id="${id}"]`);

  return {
    name: option?.querySelector(".search-title")?.textContent,
    selected: option?.getAttribute("aria-selected"),
  };
};

describe("what a screen reader hears of search", () => {
  test("the result the arrow keys are on, one of the list the field controls", async () => {
    await show("#/", fleet);
    await press("/");
    expect(spoken()).toEqual({ name: "build-2", selected: "true" });

    await press("ArrowDown", field() ?? undefined);
    expect(spoken()).toEqual({ name: "edge-7", selected: "true" });

    const list = searchPanel()?.querySelector("[role=listbox]");

    expect(field()?.getAttribute("aria-expanded")).toBe("true");
    expect(field()?.getAttribute("aria-controls")).toBe(list?.id ?? "");
    expect(
      list?.querySelectorAll('[role=option][aria-selected="true"]')
    ).toHaveLength(1);
  });

  test("that nothing matched, in a region that was there before", async () => {
    await show("#/", fleet);
    await press("/");

    const region = searchPanel()?.querySelector("output");
    expect(region?.textContent).toBe("");

    await step(() => {
      typeIn(field(), "zzz");
    });

    expect(region?.textContent).toBe("No results for “zzz”");
    expect(field()?.getAttribute("aria-expanded")).toBe("false");
    expect(field()?.hasAttribute("aria-activedescendant")).toBe(false);
  });
});

const focusedName = () => document.activeElement?.getAttribute("aria-label");

describe("folding the sidebar", () => {
  test.each([
    ["its button", 'button[aria-label="Hide sidebar"]'],
    ["a page in it", 'nav a[href="#/agents"]'],
  ])(
    "from %s leaves the focus on the button that brings it back",
    async (_, from) => {
      await show("#/");

      await step(() => {
        document.querySelector<HTMLElement>(`aside ${from}`)?.focus();
      });
      await key("[");

      expect(side()?.dataset.side).toBe("folded");
      expect(document.activeElement?.closest("main")).not.toBeNull();
      expect(focusedName()).toBe("Show sidebar");

      await key("[");

      expect(side()?.dataset.side).toBe("shown");
      expect(document.activeElement?.closest("aside")).not.toBeNull();
      expect(focusedName()).toBe("Hide sidebar");
    }
  );

  test("leaves the focus alone when it is on the page", async () => {
    await focusRow("edge-7");
    await key("[");
    expect(document.activeElement).toBe(row("edge-7"));

    await key("[");
    expect(document.activeElement).toBe(row("edge-7"));
  });
});

describe("the account menu", () => {
  test.each(["aside", "#menu"])(
    "in %s calls asking the hub again Refresh, as the top bar does",
    async (place) => {
      await show("#/");
      await step(() => {
        document
          .querySelector<HTMLElement>(`${place} button[aria-haspopup="menu"]`)
          ?.click();
      });

      const named = document
        .querySelector("main button[aria-describedby][aria-busy]")
        ?.getAttribute("aria-label");

      const items = [...document.querySelectorAll("[role=menuitem]")].map(
        ({ textContent }) => textContent
      );

      expect(named).toBe("Refresh");
      expect(items).toEqual(["Settings", "Docs", "Refresh", "Sign out"]);
    }
  );
});
