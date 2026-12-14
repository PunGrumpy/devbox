import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";

import { HubPage } from "@/components/hub";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import type { Machine, Snapshot } from "@/lib/machines";
import { parseRoute } from "@/lib/route";

const machine = (name: string) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    name,
  }) satisfies Machine;

const SNAPSHOT = {
  cloudflare: null,
  enroll: false,
  generatedAt: "2026-12-02T10:00:00Z",
  history: {
    latency: {},
    vitals: {},
    sampleSeconds: 60,
    startedAt: "2026-12-02T10:00:00Z",
    states: {},
  },
  key: "pub-key-123",
  latest: { t3: null },
  looping: {},
  machines: [machine("edge-7")],
  tailscale: true,
} satisfies Snapshot;

let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

beforeAll(() => {
  GlobalRegistrator.register({
    settings: {
      fetch: {
        interceptor: {
          beforeAsyncRequest: async ({ window }) => {
            await Promise.resolve();

            return new window.Response(null, { status: 503 });
          },
        },
      },
    },
    url: "https://hub.example.com/",
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const at = (address: string) => (
  <HubPage route={parseRoute(address)} snapshot={SNAPSHOT} status="signed-in" />
);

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
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);

    await step(() => {
      root?.render(at("#/machines"));
    });
    await step(() => {
      type(nameField(), "lab-9");
    });

    await step(() => {
      root?.render(at("#/machines/edge-7"));
    });

    expect(nameField().value).toBe("lab-9");

    await step(() => {
      root?.render(at("#/activity"));
    });

    expect(nameField().value).toBe("lab-9");
  });

  test("takes the search shortcuts as its own while it is open, so Search does not open over it", async () => {
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);

    await step(() => {
      root?.render(at("#/machines"));
    });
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
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);

    await step(() => {
      root?.render(at("#/machines"));
    });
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

  test("closes when the address changes under it, as Back does", async () => {
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);

    await step(() => {
      root?.render(at("#/machines"));
    });
    await step(() => {
      toggle().click();
    });
    await step(() => {
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });

    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });
});

describe("a machine's Logs tab", () => {
  test("keeps the service it was reading while another tab shows", async () => {
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);

    await step(() => {
      root?.render(at("#/machines/edge-7/logs?unit=ssh.service"));
    });
    await step(() => {
      root?.render(at("#/machines/edge-7"));
    });

    expect(
      document.querySelector('[data-tab="logs"]')?.getAttribute("href")
    ).toBe("#/machines/edge-7/logs?unit=ssh.service");
  });
});
