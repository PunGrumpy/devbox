import { afterAll, afterEach, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { EMPTY_LOG } from "@/lib/install";
import type { Machine, Run } from "@/lib/machines";

import { loseFocus } from "./support/focus";
import { machine } from "./support/live-page";
import { project } from "./support/projects";
import { settledStep } from "./support/step";

const asked: string[] = [];
const replies: ((body: string) => void)[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { promise, resolve } = Promise.withResolvers<string>();

          asked.push(new URL(request.url).pathname);
          replies.push(resolve);

          return new window.Response(await promise, {
            headers: { "content-type": "application/json" },
            status: 202,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { useFocusBack } = await import("@/components/actions");
const { RetryView } = await import("@/components/attention");
const { AddMachineSheet } = await import("@/components/add-machine");
const { ConnectNote } = await import("@/components/database-connect");
const { LogView } = await import("@/components/log-view");
const { SetupSection, useApply } = await import("@/components/setup");

let root: Root | null = null;

const show = async (page: ReactNode) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  await settledStep(() => {
    root?.render(page);
  });
};

afterEach(async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  asked.length = 0;
  replies.length = 0;
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const press = async (name: string) => {
  await settledStep(() => {
    [...document.querySelectorAll("button")]
      .find(({ textContent }) => textContent?.startsWith(name))
      ?.click();
  });
};

const type = async (placeholder: string, text: string) => {
  const field = document.querySelector(`input[placeholder="${placeholder}"]`);

  await settledStep(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(field, text);
    field?.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const submitButton = () => {
  const button = document.querySelector<HTMLButtonElement>(
    'button[type="submit"]'
  );

  if (button === null) {
    throw new Error("no button that submits");
  }

  return button;
};

const submit = async () => {
  await settledStep(() => {
    submitButton().focus();
    submitButton().click();
  });
};

const heldBy = (button: HTMLButtonElement) =>
  document.activeElement === button && !button.disabled;

test("Make a command asks for one code however often it is pressed, and keeps the keyboard", async () => {
  await show(<AddMachineSheet enroll hubKey="pub-key-123" machines={[]} />);
  await type("edge-7", "edge-7");

  const button = submitButton();

  await submit();
  await submit();

  expect(asked).toEqual(["/api/enroll"]);
  expect(button.textContent).toBe("Making…");
  expect(heldBy(button)).toBe(true);
});

test("Install starts one install however often it is pressed, and keeps the keyboard when the hub refuses", async () => {
  await show(
    <AddMachineSheet
      enroll
      hubKey="pub-key-123"
      machines={[machine("edge-1", { here: true })]}
    />
  );
  await press("Over SSH");
  await type("edge-7", "edge-7");
  await type("pun", "pun");
  await type("edge-7.example.com", "edge-7.example.com");

  const button = submitButton();

  await submit();
  await submit();

  expect(asked).toHaveLength(1);
  expect(button.textContent).toBe("Starting…");
  expect(heldBy(button)).toBe(true);

  await settledStep(() => {
    replies[0]?.("not json");
  });

  expect(button.textContent).toBe("Install");
  expect(heldBy(button)).toBe(true);
});

const HAS = { agents: [], apps: [], skills: [], tools: [] };
const WANTS = { ...HAS, apps: ["herdr"] } satisfies Machine["chosen"];

const HOST = {
  disks: [],
  ops: ["deploy"],
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T12:00:00Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
} satisfies Machine["host"];

const applyRun = (status: string) =>
  ({
    endedAt: status === "running" ? null : "2026-12-02T10:21:00Z",
    id: "20261202T102000000Z-new000",
    startedAt: "2026-12-02T10:20:00.000Z",
    tail: [],
    what: "apply",
    status,
  }) satisfies Run;

const applies = () => asked.filter((path) => path.endsWith("/apply"));

const Workspace = ({ on }: { on: Machine }) => (
  <SetupSection
    fleet={[]}
    hubKey="pub-key-123"
    machine={on}
    setup={useApply(on)}
  />
);

test("Apply sends one change however often it is pressed, and keeps the keyboard until its run has ended", async () => {
  await show(<Workspace on={machine("edge-7", { chosen: HAS, runs: [] })} />);
  await press("herdr");

  const button = submitButton();

  await submit();
  await submit();

  expect(applies()).toEqual(["/api/machines/edge-7/apply"]);
  expect(heldBy(button)).toBe(true);

  await settledStep(() => {
    replies[0]?.(JSON.stringify({ run: applyRun("running").id }));
  });
  await submit();

  expect(document.body.textContent).toContain("edge-7 is setting itself up.");
  expect(applies()).toHaveLength(1);
  expect(heldBy(button)).toBe(true);

  await show(
    <Workspace
      on={machine("edge-7", { chosen: WANTS, runs: [applyRun("ok")] })}
    />
  );
  await submit();

  expect(document.body.textContent).not.toContain("setting itself up");
  expect(applies()).toHaveLength(1);
  expect(heldBy(button)).toBe(true);
});

const buttonOf = (name: string) => {
  const button = [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

  if (button === undefined) {
    throw new Error(`no button ${name}`);
  }

  return button;
};

const Retry = ({ on }: { on: Machine }) => {
  const { apply, state } = useApply(on);

  return (
    <RetryView
      machine={on}
      onRetry={(spec) => {
        void apply(spec);
      }}
      state={state}
    />
  );
};

test("Try again on a machine sends one change however often it is pressed, and keeps the keyboard when the hub refuses", async () => {
  await show(
    <Retry
      on={machine("edge-7", {
        chosen: { ...HAS, agents: ["claude"] },
        installed: { agents: [], tools: [] },
        runs: [],
      })}
    />
  );

  const button = buttonOf("Try again");

  await settledStep(() => {
    button.focus();
    button.click();
  });
  await settledStep(() => {
    button.click();
  });

  expect(applies()).toHaveLength(1);
  expect(heldBy(button)).toBe(true);

  await settledStep(() => {
    replies[0]?.("not json");
  });

  expect(button.textContent).toBe("Try again");
  expect(heldBy(button)).toBe(true);
});

test("Deploy beside a new connection keeps the keyboard through the deploy it starts, and asks for no other", async () => {
  const shop = project("shop");

  const connected = (next: string | null) => (
    <ConnectNote
      connect={{
        asked: { env: "DATABASE_URL", project: "shop", replace: false },
        database: { machine: "edge-7", name: "shop-db" },
        message: null,
        newest: shop.releases.at(0)?.id ?? null,
        phase: "sent",
        seenAt: null,
      }}
      machine={machine("edge-7", { host: HOST })}
      projects={[{ ...shop, deployment: { ...shop.deployment, next } }]}
    />
  );

  await show(connected(null));

  const button = buttonOf("Deploy");

  await settledStep(() => {
    button.focus();
  });
  await show(connected("9"));
  await settledStep(() => {
    button.click();
  });

  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(asked).toEqual([]);
  expect(heldBy(button)).toBe(true);
});

const Asked = ({ busy, isOff }: { busy: boolean; isOff: boolean }) => {
  useFocusBack(busy);

  return (
    <main id="content" tabIndex={-1}>
      <button disabled={busy || isOff} type="button">
        Restore
      </button>
    </main>
  );
};

const waits = async () => {
  await settledStep(() => {
    document.querySelector("button")?.focus();
  });
  await show(<Asked busy isOff={false} />);
  await settledStep(loseFocus);
};

test("a button its answer leaves disabled gives the keyboard to the page", async () => {
  await show(<Asked busy={false} isOff={false} />);
  await waits();
  await show(<Asked busy={false} isOff />);

  expect(document.activeElement?.id).toBe("content");
});

test("a button that waits from the start takes the keyboard from nobody", async () => {
  await show(<Asked busy isOff={false} />);
  await show(<Asked busy={false} isOff={false} />);

  expect(document.activeElement).toBe(document.body);
});

test("a button takes the keyboard back once its wait ends", async () => {
  await show(<Asked busy={false} isOff={false} />);
  await waits();
  await show(<Asked busy={false} isOff={false} />);

  expect(document.activeElement).toBe(document.querySelector("button"));
});

test("a button leaves the keyboard alone once somebody let go of it", async () => {
  await show(<Asked busy={false} isOff={false} />);
  await settledStep(() => {
    document.querySelector("button")?.focus();
  });
  await settledStep(loseFocus);
  await show(<Asked busy isOff={false} />);
  await show(<Asked busy={false} isOff={false} />);

  expect(document.activeElement).toBe(document.body);
});

const logOf = (lines: readonly string[]) => (
  <LogView
    className=""
    empty="No lines yet."
    label="What the deploy says"
    log={{ ...EMPTY_LOG, lines }}
    title="deploy 4"
  />
);

test("the button that copies a log keeps the keyboard while another log starts with nothing", async () => {
  await show(logOf(["Building"]));

  const button = document.querySelector("button");

  await settledStep(() => {
    button?.focus();
  });
  await show(logOf([]));

  expect(button?.getAttribute("aria-disabled")).toBe("true");
  expect(button === null ? false : heldBy(button)).toBe(true);
});
