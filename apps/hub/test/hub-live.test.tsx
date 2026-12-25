import { describe, expect, spyOn, test } from "bun:test";

import { act } from "react";

import { ADD_MACHINE, openDialog } from "@/lib/dialog";

import { livePage } from "./support/live-page";
import { step } from "./support/step";

const { show } = livePage(390);

const nameField = () => {
  const field = document.querySelector<HTMLInputElement>(
    "#add-machine input[id$='-name']"
  );

  if (field === null) {
    throw new Error("Add a machine has no name field");
  }

  return field;
};

const type = (field: HTMLInputElement, text: string) => {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("Add a machine", () => {
  test("keeps what was typed in it while the page moves to a machine and back", async () => {
    await show("#/machines");
    await step(() => {
      type(nameField(), "lab-9");
    });

    await show("#/machines/edge-7");

    expect(nameField().value).toBe("lab-9");

    await show("#/activity");

    expect(nameField().value).toBe("lab-9");
  });

  test("takes the search shortcuts as its own while it is open, so Search does not open over it", async () => {
    await show("#/machines");
    await step(() => {
      openDialog(ADD_MACHINE);
    });
    await step(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key: "k", metaKey: true })
      );
    });

    const search = document.querySelector<HTMLDialogElement>(
      'dialog[aria-label="Search machines and pages"]'
    );

    expect(
      document.querySelector<HTMLDialogElement>(`#${ADD_MACHINE}`)?.open
    ).toBe(true);
    expect(search?.open).toBe(false);
  });
});

const toggle = () => {
  const found = document.querySelector<HTMLButtonElement>(
    'button[aria-controls="menu"]'
  );

  if (found === null) {
    throw new Error("no menu button");
  }

  return found;
};

const press = async (key: string) => {
  await step(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key })
    );
  });
};

describe("the phone menu", () => {
  test("holds the page behind it while open, and gives focus back to its button when Esc closes it", async () => {
    await show("#/machines");
    await step(() => {
      toggle().click();
    });

    expect(document.querySelector("main")?.inert).toBe(true);

    await step(() => {
      document.querySelector<HTMLAnchorElement>("#menu a[href]")?.focus();
    });
    await press("Escape");

    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle());
    expect(document.querySelector("main")?.inert).toBe(false);
  });

  test("opens on the search key with its field focused, and Esc goes back to where the person was", async () => {
    await show("#/machines");

    const row = document.querySelector<HTMLElement>("table a[data-row]");

    await step(() => {
      row?.focus();
    });
    await press("/");

    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(document.querySelector("#menu input"));

    await press("Escape");

    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(row).not.toBeNull();
    expect(document.activeElement).toBe(row);
  });

  test("keeps the focus in its search field when the search is cleared", async () => {
    await show("#/machines");
    await press("/");

    const field = document.querySelector<HTMLInputElement>("#menu input");

    if (field === null) {
      throw new Error("the menu has no search field");
    }

    await step(() => {
      type(field, "edge");
    });
    await step(() => {
      const clear = document.querySelector<HTMLElement>(
        'button[aria-label="Clear search"]'
      );

      clear?.focus();
      clear?.click();
    });

    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
  });

  test("closes when the address changes under it, as Back does", async () => {
    await show("#/machines");
    await step(() => {
      toggle().click();
    });
    await step(() => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });

    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });
});

const drawn: (selector: string) => Promise<Element> = async (selector) => {
  const found = document.querySelector(selector);

  if (found !== null) {
    return found;
  }

  await act(async () => {
    await Bun.sleep(1);
  });

  return await drawn(selector);
};

const signOut = async () => {
  await step(() => {
    toggle().click();
  });
  await step(() => {
    document
      .querySelector<HTMLButtonElement>('#menu [aria-haspopup="menu"]')
      ?.click();
  });
  await step(() => {
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find(({ textContent }) => textContent === "Sign out")
      ?.click();
  });
};

const MOST_TRIES = 100;

const scrolledTo: (
  scrolls: () => readonly unknown[],
  times: number,
  tries?: number
) => Promise<void> = async (scrolls, times, tries = 0) => {
  if (scrolls().length >= times || tries === MOST_TRIES) {
    return;
  }

  await act(async () => {
    await Bun.sleep(1);
  });
  await scrolledTo(scrolls, times, tries + 1);
};

describe("signing out", () => {
  test("a hub that does not take it leaves the page up and says so, with a way to try again", async () => {
    await show("#/machines");
    await signOut();

    const said = await drawn('main [role="alert"]');

    expect(said.textContent).toContain("The hub did not sign you out.");
    expect(said.querySelector("button")?.textContent).toBe("Sign out again");
  });

  test("a hub that answers nothing may have taken it, so the page does not say that it did not", async () => {
    await show("#/machines", undefined, undefined, "not-answering");
    await signOut();

    const said = await drawn('main [role="alert"]');

    expect(said.textContent).toContain(
      "The hub may not have signed you out. This browser may still open it."
    );
  });

  test("brings what it says into view each time, for a person who scrolled down", async () => {
    await show("#/machines");

    const scroll = spyOn(Element.prototype, "scrollIntoView");

    const scrolls = () =>
      scroll.mock.contexts.filter(
        (each) =>
          each instanceof HTMLElement &&
          each.getAttribute("role") === "alert" &&
          each.closest("main") !== null
      );

    try {
      await signOut();
      await scrolledTo(scrolls, 1);
      await signOut();
      await scrolledTo(scrolls, 2);

      expect(scrolls()).toHaveLength(2);

      await show("#/machines/edge-7");
      await show("#/machines");

      expect(scrolls()).toHaveLength(2);
    } finally {
      scroll.mockRestore();
    }
  });
});

describe("a machine's Logs tab", () => {
  test("keeps the service it was reading while another tab shows", async () => {
    await show("#/machines/edge-7/logs?unit=ssh.service");
    await show("#/machines/edge-7");

    expect(
      document.querySelector('[data-tab="logs"]')?.getAttribute("href")
    ).toBe("#/machines/edge-7/logs?unit=ssh.service");
  });
});
