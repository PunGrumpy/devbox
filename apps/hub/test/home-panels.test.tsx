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
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import type { Item } from "@/lib/attention";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const GB = 1024 ** 3;

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name,
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const busy = (name: string, cpu: number) =>
  machine(name, {
    vitals: {
      cpu,
      disk: { total: 100 * GB, used: 10 * GB },
      load: 0.2,
      memory: { total: 8 * GB, used: 2 * GB },
      network: null,
    },
  });

const offline = (name: string) =>
  ({
    at: null,
    for: "2h",
    kind: "offline",
    machine: name,
    severity: "warning",
  }) satisfies Item;

let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

beforeAll(() => {
  GlobalRegistrator.register({ url: "https://hub.example.com/" });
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

const mount = async (page: ReactNode) => {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(page);
  });
};

const button = (name: string) => {
  const found = [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

  if (found === undefined) {
    throw new Error(`no button named ${name}`);
  }

  return found;
};

const rows = () =>
  [...document.querySelectorAll("li")].map(
    ({ textContent }) => textContent ?? ""
  );

describe("Needs a look on the Overview", () => {
  const names = ["a-1", "b-2", "c-3", "d-4", "e-5", "f-6"];

  test("View all shows every row and says nothing else needs a look, and Show fewer takes them back", async () => {
    const { NeedsAttention } = await import("@/components/attention");

    await mount(
      <NeedsAttention
        items={names.map(offline)}
        machines={names.map((name) => machine(name, { state: "offline" }))}
        now={NOW}
      />
    );

    expect(rows()).toHaveLength(4);
    expect(document.body.textContent).not.toContain(
      "Nothing else needs a look."
    );

    await step(() => {
      button("View all").click();
    });

    expect(rows()).toHaveLength(6);
    expect(rows().at(-1)).toContain("f-6");
    expect(button("Show fewer").getAttribute("aria-expanded")).toBe("true");
    expect(document.body.textContent).toContain("Nothing else needs a look.");

    await step(() => {
      button("Show fewer").click();
    });

    expect(rows()).toHaveLength(4);
  });
});

describe("Top 5 by CPU on the Overview", () => {
  test("names each of the five busiest machines under its bar, busiest first, with its figure", async () => {
    const { TopByCpu } = await import("@/components/home");

    await mount(
      <TopByCpu
        machines={[
          busy("a-1", 12),
          busy("b-2", 64),
          busy("c-3", 3),
          busy("d-4", 88),
          busy("e-5", 97),
          busy("f-6", 41),
        ]}
      />
    );

    const links = [...document.querySelectorAll("a")];

    expect(document.querySelector("h2")?.textContent).toBe("Top 5 by CPU");
    expect(links.map(({ textContent }) => textContent)).toEqual([
      "e-5",
      "d-4",
      "b-2",
      "f-6",
      "a-1",
    ]);
    expect(links[0]?.getAttribute("href")).toBe(
      hrefOf({ kind: "machine", name: "e-5", tab: "overview" })
    );
    expect(document.body.textContent).toContain("e-5: 97%");
  });

  test("says so in one line when no machine that is online reports its CPU", async () => {
    const { TopByCpu } = await import("@/components/home");

    await mount(<TopByCpu machines={[machine("edge-7")]} />);

    expect(document.body.textContent).toContain(
      "No machine that is online reports its CPU."
    );
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });
});
