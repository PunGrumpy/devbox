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

import { MachineSwitch } from "@/components/machine-switch";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { parseRoute } from "@/lib/route";

const machine = (name: string) =>
  ({
    name,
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
    tailscale: {
      dns: `${name}.tail1234.ts.net`,
      ip: "tailscale-ip-21",
      lastSeen: null,
      online: true,
      os: "linux",
    },
    tunnel: null,
    units: null,
    vitals: null,
  }) satisfies Machine;

const FLEET = [machine("edge-7"), machine("build-2")];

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

const at = async (address: string) => {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");

  window.location.hash = address;
  const route = parseRoute(window.location.hash);

  const viewing =
    route.kind === "machine"
      ? (machineNamed(FLEET, route.name)?.name ?? null)
      : null;

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(
      <MachineSwitch machines={FLEET} route={route} viewing={viewing} />
    );
  });
};

const trigger = () => {
  const found = document.querySelector<HTMLElement>('[role="combobox"]');

  if (found === null) {
    throw new Error("no switch");
  }

  return found;
};

const options = () => [
  ...document.querySelectorAll<HTMLElement>('[role="option"]'),
];

const choose = async (label: string) => {
  await step(() => {
    trigger().click();
  });

  const option = options().find(({ textContent }) => textContent === label);

  if (option === undefined) {
    throw new Error(`no ${label} in the switch`);
  }

  await step(() => {
    option.click();
  });
};

describe("the machine switch", () => {
  test.each([
    ["#/agents?machine=ghost-9", "#/agents"],
    ["#/machines/ghost-9", "#/"],
    ["#/machines/ghost-9/activity", "#/activity"],
  ])(
    "at %s names the machine the hub does not know, and All machines opens %s",
    async (address, fleet) => {
      await at(address);

      expect(trigger().textContent).toBe("ghost-9");

      await choose("All machines");

      expect(window.location.hash).toBe(fleet);
    }
  );

  test.each([
    ["#/agents?machine=edge-7", "#/agents"],
    ["#/agents?machine=EDGE-7", "#/agents"],
    ["#/machines/edge-7", "#/"],
  ])(
    "at %s names the machine, offers no other name, and All machines opens %s",
    async (address, fleet) => {
      await at(address);

      expect(trigger().textContent).toBe("edge-7");

      await step(() => {
        trigger().click();
      });

      expect(options().map(({ textContent }) => textContent)).toEqual([
        "All machines",
        "edge-7",
        "build-2",
      ]);

      await choose("All machines");

      expect(window.location.hash).toBe(fleet);
    }
  );
});
