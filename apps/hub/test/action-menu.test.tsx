import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import type { Item } from "@/lib/attention";
import type { Cloudflare, Machine } from "@/lib/machines";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const LATEST = "0.9.4";
const CLOUDFLARE = { kind: "token", zone: "example.com" } satisfies Cloudflare;

const machine = (over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: { agents: ["claude"], apps: ["t3"], tools: ["node"], skills: [] },
    devbox: null,
    here: false,
    installed: { agents: ["claude"], tools: ["node"] },
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: [],
    spoke: "trusted",
    state: "online",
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
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

interface Sent {
  method: string;
  path: string;
}

const sent: Sent[] = [];
const replies: ((status: number) => void)[] = [];

const answer = (status: number) => {
  for (const reply of replies.splice(0)) {
    reply(status);
  }
};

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

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { promise, resolve } = Promise.withResolvers<number>();

          sent.push({
            method: request.method,
            path: new URL(request.url).pathname,
          });
          replies.push(resolve);

          return new window.Response("{}", {
            headers: { "content-type": "application/json" },
            status: await promise,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { ActionMenu } = await import("@/components/actions");
const { MachineAttention } = await import("@/components/attention");

const { MachineNotice, useMachineControls } =
  await import("@/components/machine-card");

const { RemoveMachine } = await import("@/components/remove");

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  await step(() => {
    answer(503);
  });
  sent.length = 0;
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const render = async (page: ReactNode) => {
  await step(() => {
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

const removeSection = async (enroll = false) => {
  await mount(
    <RemoveMachine enroll={enroll} hubKey="hub-key-1" machine={machine()} />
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
  await step(() => {
    trigger().click();
  });
};

const choose = async (label: string) => {
  await openMenu();
  const item = items().find(({ textContent }) => textContent === label);

  if (item === undefined) {
    throw new Error(`no ${label} in the menu`);
  }

  await step(() => {
    item.click();
  });
};

const buttonsNamed = (name: string) =>
  [...document.querySelectorAll("button")].filter(
    (button) => button.textContent === name
  );

const buttonNamed = (name: string) => {
  const [found] = buttonsNamed(name);

  if (found === undefined) {
    throw new Error(`no ${name} button`);
  }

  return found;
};

const pageText = () => document.body.textContent ?? "";

const question = () => {
  const found = document.querySelector<HTMLElement>('[role="dialog"]');

  if (found === null) {
    return null;
  }

  const name = found.getAttribute("aria-labelledby");

  return {
    element: found,
    name:
      name === null
        ? null
        : (document.querySelector(`#${name}`)?.textContent ?? null),
  };
};

const inQuestion = (name: string) => {
  const found = [
    ...(question()?.element.querySelectorAll("button") ?? []),
  ].find((button) => button.textContent === name);

  if (found === undefined) {
    throw new Error(`no ${name} in the question`);
  }

  return found;
};

const outsideQuestion = (name: string) =>
  buttonsNamed(name).filter(
    (button) => !(question()?.element.contains(button) ?? false)
  );

const pointer = (target: EventTarget, type: string) =>
  target.dispatchEvent(
    new window.PointerEvent(type, {
      bubbles: true,
      button: 0,
      cancelable: true,
      composed: true,
      pointerType: "mouse",
    })
  );

const mouse = (target: EventTarget, type: string) =>
  target.dispatchEvent(
    new window.MouseEvent(type, {
      bubbles: true,
      button: 0,
      cancelable: true,
      composed: true,
    })
  );

const press = async (target: HTMLElement) => {
  await step(() => {
    pointer(target, "pointerdown");
    mouse(target, "mousedown");

    if (target instanceof HTMLButtonElement) {
      target.focus();
    }
  });
  await step(() => {
    pointer(target, "pointerup");
    mouse(target, "mouseup");
    target.click();
  });
  await act(async () => {
    await Bun.sleep(0);
  });
};

const pressEscape = async () => {
  await step(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Escape",
      })
    );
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

    await step(() => {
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

    await step(() => {
      items()[0]?.click();
    });

    expect(sent).toHaveLength(1);

    await step(() => {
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

  test("Remove from hub asks in a popover from the card's foot, and shows its label once", async () => {
    await removeSection();
    await press(buttonNamed("Remove from hub"));

    expect(sent).toEqual([]);
    expect(question()?.name).toBe(
      "edge-7 stops trusting this hub and forgets its join token, and its daemon stops once no hub is left. Its agents, apps, tools, skills and files stay on edge-7."
    );
    expect(document.activeElement).toBe(inQuestion("Cancel"));
    expect(outsideQuestion("Remove from hub")).toHaveLength(1);

    await pressEscape();

    expect(question()).toBeNull();
    expect(document.activeElement).toBe(buttonNamed("Remove from hub"));

    await press(buttonNamed("Remove from hub"));
    await press(inQuestion("Remove from hub"));

    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/leave" },
    ]);
    expect(question()).toBeNull();
  });

  test("a machine that would not leave can be forgotten on the hub alone, and only after a question", async () => {
    await removeSection(true);
    await press(buttonNamed("Remove from hub"));
    await press(inQuestion("Remove from hub"));
    await step(() => {
      answer(502);
    });
    await press(buttonNamed("Forget on the hub only"));

    expect(question()?.name).toContain("edge-7");
    expect(document.activeElement).toBe(inQuestion("Cancel"));
    expect(pageText()).toContain("devbox leave --trust=hub-key-1");

    await pressEscape();

    expect(document.activeElement).toBe(buttonNamed("Forget on the hub only"));

    await press(buttonNamed("Forget on the hub only"));
    await press(inQuestion("Forget on the hub only"));

    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/leave" },
      { method: "DELETE", path: "/api/machines/edge-7" },
    ]);
  });

  test("a removal no longer offered takes its question along, and leaves the next one to press", async () => {
    await removeSection(true);
    await press(buttonNamed("Remove from hub"));
    await render(
      <RemoveMachine
        enroll
        hubKey="hub-key-1"
        machine={machine({ spoke: "untrusted" })}
      />
    );

    expect(question()).toBeNull();
    expect(buttonNamed("Forget on the hub only").disabled).toBe(false);
  });
});
