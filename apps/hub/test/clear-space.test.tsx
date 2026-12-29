import { afterEach, describe, expect, test } from "bun:test";

import type { Machine, Storage } from "@/lib/machines";

import { LIST } from "./support/storage";
import { fresh, OLD, storagePage } from "./support/storage-page";

const { buttons, cleared, forget, leave, named, open, press, refuses, text } =
  storagePage();

afterEach(forget);

const acts = () =>
  buttons().filter(({ textContent }) => textContent === "Clear space");

const full = (held: Partial<Storage> = {}) => {
  const each = fresh(held);

  return {
    ...each,
    vitals: {
      cpu: null,
      disk: { total: 100e9, used: 91e9 },
      load: 0,
      memory: { total: 16e9, used: 4e9 },
      network: null,
    },
  } satisfies Machine;
};

const question = () =>
  document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');

describe("Clear space where a disk needs a look", () => {
  test("asks first, with what goes and what stays, and clears at a yes", async () => {
    const each = full();

    await open([each], { at: "#/look" });

    expect(text()).toContain(
      "10 GB can come back: 3 finished worktrees and package caches."
    );

    await press(named("Clear space"));

    expect(cleared).toEqual([]);
    expect(question()?.textContent).toContain(`Clear 10 GB on ${each.name}?`);
    expect(question()?.textContent).toContain("3 finished worktrees6 GB");
    expect(question()?.textContent).toContain(
      "2 worktrees stay. Projects, databases and backups are never on this list."
    );

    await press(named("Clear space", question()));

    expect(cleared).toEqual([
      {
        ask: { act: "clear", lines: ["worktrees", "bun", "npm"], list: LIST },
        name: each.name,
      },
    ]);
    expect(text()).toContain("Clearing 10 GB.");
    expect(named("Clear space")).toBeUndefined();
  });

  test("sends nothing when the answer is no", async () => {
    await open([full()], { at: "#/look" });
    await press(named("Clear space"));
    await press(named("Cancel", question()));

    expect(cleared).toEqual([]);
    expect(named("Clear space")).toBeDefined();
  });

  test("says why the machine did nothing, under its own row", async () => {
    const each = full();

    refuses.add(each.name);
    await open([each], { at: "#/look" });
    await press(named("Clear space"));
    await press(named("Clear space", question()));

    expect(text()).toContain(OLD);
  });

  test("is not there for who is no owner", async () => {
    await open([full()], { at: "#/look", role: "member" });

    expect(text()).toContain("10 GB can come back");
    expect(named("Clear space")).toBeUndefined();
  });

  test("is one button on a machine's page, by the warning or else by its storage", async () => {
    const warned = full();
    const calm = fresh();

    await open([warned], { at: `#/machines/${warned.name}` });

    expect(acts()).toHaveLength(1);

    await leave();
    await open([calm], { at: `#/machines/${calm.name}` });

    expect(text()).toContain("Looked");
    expect(acts()).toHaveLength(1);
  });
});
