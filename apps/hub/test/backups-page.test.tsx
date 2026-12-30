import { afterEach, describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import { restoringStore } from "@/lib/restoring";
import type { Role } from "@/lib/roles";
import { turningOnStore } from "@/lib/turning-on";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { backedUp, bare, hoursAgo, memoryHub } from "./support/memory-hub";
import { settle, step } from "./support/step";

// WARNING: a busy machine reads a late file slower than a test waits.
await import("@/components/add-dialog");

const hub = memoryHub();
const { show } = livePage(1440, 900, hub.answers);

afterEach(() => {
  hub.forget();
  restoringStore.forget("edge-7");
  turningOnStore.forgetDone();
});

const main = () => document.querySelector("main");

const open = async (machines: readonly Machine[], role: Role = "owner") => {
  await show("#/backups", machines, [], "signed-in", role);
};

const textsAt = (at: string) =>
  [...(main()?.querySelectorAll(at) ?? [])].map(
    ({ textContent }) => textContent
  );

const rows = () => textsAt("[data-line] > .line");
const answers = () => textsAt("[data-line] > .line-note");

const links = () =>
  [...(main()?.querySelectorAll("a") ?? [])].flatMap((link) =>
    link.textContent.startsWith("Set up")
      ? [`${link.textContent} ${link.getAttribute("href")}`]
      : []
  );

const named = (scope: ParentNode | null | undefined, name: string) =>
  [...(scope?.querySelectorAll("button") ?? [])].find(
    (each) =>
      (each.querySelector("[data-idle]")?.textContent ?? each.textContent) ===
        name || each.firstElementChild?.textContent === name
  );

const press = async (target: HTMLElement | null | undefined) => {
  if (target === null || target === undefined) {
    throw new Error("there is nothing to press");
  }

  await step(() => {
    target.click();
  });
  await settle();
};

const pressFocused = async (target: HTMLElement | undefined) => {
  await step(() => {
    target?.focus();
  });
  await press(target);
};

const items = () => [
  ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
];

const MENU = "More actions for the backups on edge-7";

const openMenu = async () => {
  await press(
    main()?.querySelector<HTMLElement>(`button[aria-label="${MENU}"]`)
  );
};

const pick = async (name: string) => {
  await openMenu();
  await press(items().find(({ textContent }) => textContent === name));
};

const question = () =>
  document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');

const FAILED = {
  at: hoursAgo(6),
  last: "failed",
  workedAt: hoursAgo(30),
} as const;

describe("a fleet with no backups of agent memory", () => {
  test("shows an owner what a backup holds and one way to set them up", async () => {
    await open([bare("edge-7"), bare("lab-3")]);

    expect(rows()).toEqual([]);
    expect(main()?.textContent).toContain("their threads, memory and settings");
    expect(links()).toEqual([]);

    await press(named(main(), "Set up backups"));

    const dialog = document.querySelector("dialog[open]");

    expect(dialog?.querySelector("h2")?.textContent).toBe("Set up backups");
    expect(dialog?.textContent).toContain("Where they go");
  });

  test("tells a member that an owner sets them up", async () => {
    await open([bare("edge-7")], "member");

    expect(links()).toEqual([]);
    expect(main()?.textContent).toContain(
      "No machine backs up what its agents remember yet."
    );
  });
});

describe("a machine's backups of agent memory", () => {
  test("show how the last one went, when and its size, also where they were set up by hand", async () => {
    await open([
      backedUp("edge-7", { place: "other" }),
      backedUp("lab-3", { off: true, timer: "off" }, { backup: null }),
      bare("node-10"),
      machine("node-9"),
    ]);

    expect(rows()).toEqual([
      "lab-3Agent memory, to Cloudflare R2Turned off · 48 MBTurn onWorked 6h ago",
      "node-9Agent memoryNot set up",
      "node-10Agent memoryNot set upSet up",
      "edge-7Agent memory, to a repository of its ownBacked up · 48 MBWorked 6h ago",
    ]);
    expect(links()).toEqual([
      "Set up backups #/backups/setup",
      "Set up #/backups/setup?machine=node-10",
    ]);
  });

  test("say why the last one failed and make another at a press", async () => {
    await open([
      backedUp("edge-7", { why: "the bucket is full" }, { backup: FAILED }),
    ]);

    expect(rows()[0]).toContain("The last one failed · The bucket is full.");

    await press(named(main(), "Back up now"));
    expect(hub.asks).toEqual([{ act: "run", machine: "edge-7" }]);
  });

  test("say what the machine answered where it took nothing", async () => {
    hub.refuses.set("edge-7", "edge-7 is busy with another run.");
    await open([backedUp("edge-7", {}, { backup: FAILED })]);
    await press(named(main(), "Back up now"));

    expect(answers()[0]).toContain("edge-7 is busy with another run.");
  });

  test("offer a member another backup, and nothing that changes them", async () => {
    await open([backedUp("edge-7")], "member");
    await openMenu();

    expect(items().map(({ textContent }) => textContent)).toEqual([
      "Back up now",
    ]);
  });

  test("offer an owner every act that works now", async () => {
    await open([backedUp("edge-7")]);
    await openMenu();

    expect(items().map(({ textContent }) => textContent)).toEqual([
      "Back up now",
      "Restore",
      "Change where they go",
      "Turn off",
    ]);
  });

  test("are turned off only after a question that says what stays", async () => {
    await open([backedUp("edge-7")]);
    await pick("Turn off");

    expect(question()?.textContent).toContain(
      "Every backup, its password and its settings stay where they are."
    );
    expect(hub.asks).toEqual([]);

    await press(named(question(), "Turn off"));
    expect(hub.asks).toEqual([{ act: "turn-off", machine: "edge-7" }]);
  });

  test("are turned on again with the settings the machine kept", async () => {
    hub.ends.set("edge-7", { code: 22, lines: [] });
    await open([
      backedUp("edge-7", { off: true, timer: "off" }, { backup: null }),
    ]);
    await press(named(main(), "Turn on"));

    expect(hub.asks).toEqual([{ act: "turn-on", machine: "edge-7" }]);
    expect(answers()[0]).toContain(
      "The setup stopped. No storage answered at that address."
    );

    hub.ends.clear();
    await press(named(main(), "Turn on"));
    expect(answers()).toEqual([]);
  });
});

describe("a row's one button", () => {
  test("leaves focus in its row once the machine took what it asks", async () => {
    await open([
      backedUp(
        "edge-7",
        { why: "the storage has no room left" },
        { backup: { at: hoursAgo(6), last: "failed", workedAt: null } }
      ),
    ]);
    await pressFocused(named(main(), "Back up now"));
    expect(hub.asks).toEqual([{ act: "run", machine: "edge-7" }]);

    await open([backedUp("edge-7", { running: true })]);
    expect(
      document.activeElement?.closest("[data-line]")?.textContent
    ).toStartWith("edge-7");
  });
});

describe("restoring a backup of agent memory", () => {
  test("asks which one, then says the folder it is in and what to do next", async () => {
    await open([backedUp("edge-7")]);
    await pick("Restore");

    expect(answers()[0]).toContain(
      "edge-7 puts it in a new folder in its home folder. Nothing that is there now changes."
    );
    expect(hub.asks).toEqual([]);

    await press(named(main(), "Restore"));

    expect(hub.asks).toEqual([
      { act: "restore", machine: "edge-7", snapshot: "1a2b3c4d" },
    ]);
    expect(answers()[0]).toContain("Restored into ~/restored-run-1 on edge-7.");
    expect(answers()[0]).toContain("copy back what you need");

    await press(named(main(), "Close"));
    expect(answers()).toEqual([]);
  });

  test("says that nothing in use changed where it failed", async () => {
    hub.ends.set("edge-7", { code: 1, lines: ["error: no space left"] });
    await open([backedUp("edge-7")]);
    await pick("Restore");
    await press(named(main(), "Restore"));

    expect(main()?.querySelector("[role=alert]")?.textContent).toBe(
      "edge-7 did not restore the whole backup. Nothing in use changed. The log says why. Delete ~/restored-run-1 if it is there, then try again."
    );
  });

  test("asks nothing of the machine when the person takes it back", async () => {
    await open([backedUp("edge-7")]);
    await pick("Restore");
    await press(named(main(), "Cancel"));

    expect(hub.asks).toEqual([]);
    expect(answers()).toEqual([]);
  });

  test("keeps focus in the row it answers under", async () => {
    await open([backedUp("edge-7")]);
    await pick("Restore");
    expect(document.activeElement?.textContent).toBe("Cancel");

    await pressFocused(named(main(), "Restore"));
    expect(document.activeElement?.textContent).toStartWith("Restored into");

    await pressFocused(named(main(), "Close"));
    expect(document.activeElement?.getAttribute("aria-label")).toBe(MENU);

    await pick("Restore");
    await pressFocused(named(main(), "Cancel"));
    expect(document.activeElement?.getAttribute("aria-label")).toBe(MENU);
  });
});
