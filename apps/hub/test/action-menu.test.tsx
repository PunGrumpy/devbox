import { afterEach, describe, expect, test } from "bun:test";

import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import type { Item } from "@/lib/attention";
import type { Cloudflare, Machine } from "@/lib/machines";

import {
  buttonNamed,
  heldHub,
  inQuestion,
  outsideQuestion,
  pageText,
  press,
  pressEscape,
  question,
} from "./support/held-hub";
import { machine as machineNamed } from "./support/machine";
import { settledStep } from "./support/step";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const LATEST = "0.9.4";
const CLOUDFLARE = { kind: "token", zone: "example.com" } satisfies Cloudflare;

const machine = (over: Partial<Machine> = {}) =>
  machineNamed("edge-7", {
    chosen: { agents: ["claude"], apps: ["t3"], tools: ["node"], skills: [] },
    installed: { agents: ["claude"], tools: ["node"] },
    runs: [],
    t3: {
      environmentId: "env-1",
      label: "T3 Code",
      latencyMs: 40,
      link: null,
      url: "https://edge-7.tail1234.ts.net:3773",
      version: "0.9.2",
    },
    tailscale: {
      dns: "edge-7.tail1234.ts.net",
      ip: "tailscale-ip-21",
      lastSeen: null,
      online: true,
      os: "linux",
    },
    ...over,
  });

const { answer, sent } = heldHub();

let root: Root | null = null;

const { createRoot } = await import("react-dom/client");
const { ActionMenu } = await import("@/components/actions");
const { MachineAttention } = await import("@/components/attention");

const { MachineNotice, useMachineControls } =
  await import("@/components/machine-card");

afterEach(async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  await settledStep(() => {
    answer(503);
  });
  sent.length = 0;
  document.body.replaceChildren();
});

const render = async (page: ReactNode) => {
  await settledStep(() => {
    root?.render(page);
  });
};

const mount = async (page: ReactNode) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await render(page);
};

const Card = ({ of }: { of: Machine }) => {
  const controls = useMachineControls(of, LATEST, CLOUDFLARE);

  return (
    <>
      <ActionMenu actions={controls.actions} control={controls.action} />
      <MachineNotice controls={controls} />
    </>
  );
};

const card = async (m: Machine) => {
  await mount(<Card of={m} />);
};

const UPDATE_ITEM = {
  at: null,
  kind: "update",
  latest: LATEST,
  machine: "edge-7",
  offer: "update",
  severity: "info",
  version: "0.9.2",
} satisfies Item;

const needsAttention = async () => {
  await mount(
    <MachineAttention items={[UPDATE_ITEM]} machine={machine()} now={NOW} />
  );
};

const trigger = () => {
  const found = document.querySelector<HTMLButtonElement>(
    'button[aria-label="More actions for edge-7"]'
  );

  if (found === null) {
    throw new Error("no menu trigger");
  }

  return found;
};

const items = () => [
  ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
];

const openMenu = async () => {
  await settledStep(() => {
    trigger().click();
  });
};

const choose = async (label: string) => {
  await openMenu();
  const item = items().find(({ textContent }) => textContent === label);

  if (item === undefined) {
    throw new Error(`no ${label} in the menu`);
  }

  await settledStep(() => {
    item.click();
  });
};

const focusedName = () =>
  document.activeElement?.getAttribute("aria-label") ??
  document.activeElement?.textContent;

const UPDATE_SENTENCE =
  "This restarts T3 Code on edge-7 and stops the agents running there.";

const UNPUBLISH_SENTENCE =
  "This takes edge-7 off the internet. Devices paired through that address stop working.";

const unpublishing = async () => {
  await card(machine({ tunnel: { url: "https://t3-edge-7.example.com" } }));
  await choose("Unpublish");

  expect(question()?.name).toBe(UNPUBLISH_SENTENCE);
};

const takesBack = async (
  update: HTMLButtonElement,
  how: () => Promise<void>
) => {
  await press(update);

  expect(question()).not.toBeNull();

  await how();

  expect(question()).toBeNull();
  expect(update.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(update);
};

describe("a machine's menu", () => {
  test("lists the machine's actions in order, and nothing else", async () => {
    await card(machine());
    await openMenu();

    expect(items().map(({ textContent }) => textContent)).toEqual([
      "Update",
      "Pair this device",
      "Publish",
    ]);
  });

  test("sends an action that does not ask first as soon as it is chosen", async () => {
    await card(machine());
    await choose("Pair this device");

    expect(question()).toBeNull();
    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/pair" },
    ]);
    expect(pageText()).toContain("Asking edge-7 for a pairing link…");
  });

  test("asks first in a popover on its trigger, with focus on Cancel, and sends nothing yet", async () => {
    await card(machine());
    await choose("Update");

    expect(sent).toEqual([]);
    expect(question()?.name).toBe(UPDATE_SENTENCE);
    expect(document.activeElement).toBe(inQuestion("Cancel"));
    expect(trigger().disabled).toBe(false);
  });

  test("sends a confirmed action once, and closes the question", async () => {
    await card(machine());
    await choose("Update");
    await press(inQuestion("Update"));

    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/update" },
    ]);
    expect(question()).toBeNull();
    expect(pageText()).toContain("Asking edge-7 to update…");

    await settledStep(() => {
      answer(202);
    });

    expect(sent).toHaveLength(1);
    expect(pageText()).toContain(
      "Asked edge-7 to update. Its version changes here within a few minutes."
    );
    expect(focusedName()).toBe("More actions for edge-7");
  });

  test("disables every item while the hub is asked, and keeps the trigger", async () => {
    await card(machine());
    await choose("Pair this device");
    await openMenu();

    expect(trigger().disabled).toBe(false);
    expect(trigger().getAttribute("aria-busy")).toBe("true");
    expect(items().map((item) => item.getAttribute("aria-disabled"))).toEqual([
      "true",
      "true",
      "true",
    ]);

    await settledStep(() => {
      items()[0]?.click();
    });

    expect(sent).toHaveLength(1);

    await settledStep(() => {
      answer(502);
    });

    expect(pageText()).toContain(
      "edge-7 refused the pairing request or did not answer."
    );
    expect(trigger().getAttribute("aria-busy")).toBe("false");
  });

  test("disables the other items while it asks", async () => {
    await card(machine());
    await choose("Update");
    await pressEscape();
    await choose("Pair this device");

    expect(sent).toHaveLength(1);
  });

  test("Cancel takes the question back, sends nothing, and gives focus back to the trigger", async () => {
    await unpublishing();
    await press(inQuestion("Cancel"));

    expect(question()).toBeNull();
    expect(sent).toEqual([]);
    expect(pageText()).not.toContain(UNPUBLISH_SENTENCE);
    expect(focusedName()).toBe("More actions for edge-7");
  });

  test("Escape takes the question back, sends nothing, and gives focus back to the trigger", async () => {
    await unpublishing();
    await pressEscape();

    expect(question()).toBeNull();
    expect(sent).toEqual([]);
    expect(focusedName()).toBe("More actions for edge-7");
  });

  test("a press outside takes the question back, sends nothing, and gives focus back to the trigger", async () => {
    await unpublishing();
    await press(document.body);

    expect(question()).toBeNull();
    expect(sent).toEqual([]);
    expect(focusedName()).toBe("More actions for edge-7");
  });

  test("pressing the trigger again takes the question back, and opens nothing", async () => {
    await unpublishing();
    await press(trigger());

    expect(question()).toBeNull();
    expect(sent).toEqual([]);
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(focusedName()).toBe("More actions for edge-7");

    await press(trigger());

    expect(trigger().getAttribute("aria-expanded")).toBe("true");
  });

  test("a question goes for good with its action, and the menu's other actions still work", async () => {
    await card(machine());
    await choose("Update");
    await render(<Card of={machine({ settingUp: true })} />);

    expect(question()).toBeNull();

    await render(<Card of={machine()} />);

    expect(question()).toBeNull();

    await choose("Pair this device");

    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/pair" },
    ]);
  });
});

describe("an action that asks from its own button", () => {
  test("Update in Needs a look asks in a popover, and shows its label once on the page", async () => {
    await needsAttention();
    await press(buttonNamed("Update"));

    expect(sent).toEqual([]);
    expect(question()?.name).toBe(UPDATE_SENTENCE);
    expect(document.activeElement).toBe(inQuestion("Cancel"));

    const [asked, ...more] = outsideQuestion("Update");

    expect(more).toEqual([]);
    expect(asked?.disabled).toBe(false);
    expect(asked?.getAttribute("aria-expanded")).toBe("true");

    await press(inQuestion("Update"));

    expect(question()).toBeNull();
    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/update" },
    ]);
    expect(buttonNamed("Updating…").disabled).toBe(true);
  });

  test("Update in Needs a look takes the question back on Cancel, Escape, a press outside and a press on itself", async () => {
    await needsAttention();

    const update = buttonNamed("Update");

    await takesBack(update, async () => {
      await press(inQuestion("Cancel"));
    });
    await takesBack(update, pressEscape);
    await takesBack(update, async () => {
      await press(document.body);
    });
    await takesBack(update, async () => {
      await press(update);
    });

    expect(sent).toEqual([]);
  });
});
