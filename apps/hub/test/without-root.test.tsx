import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { attention } from "@/lib/attention";
import { WITHOUT_ROOT } from "@/lib/host";
import type { Machine, Snapshot } from "@/lib/machines";
import { RoleContext } from "@/lib/my-role";
import type { Role } from "@/lib/roles";
import { machineUsage } from "@/lib/usage";

import { createDrawing } from "./support/drawing";
import { allowing, machine } from "./support/machine";
import { settledStep } from "./support/step";
import { NO_LATENCY } from "./support/usage";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const CODE = "made-up-code";
const NO_ANSWER = { body: "{}", status: 503 };

const SNAPSHOT = {
  cloudflare: null,
  enroll: true,
  generatedAt: "2026-12-02T10:00:00Z",
  history: {
    latency: {},
    sampleSeconds: 60,
    startedAt: "2026-12-02T10:00:00Z",
    states: {},
    vitals: {},
  },
  key: "pub-key-123",
  latest: { t3: null, t3os: null },
  looping: {},
  machines: [],
  tailscale: true,
} satisfies Snapshot;

let answer = NO_ANSWER;
let asked: string[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          asked.push(
            `${new URL(request.url).pathname} ${await request.text()}`.trim()
          );

          return new window.Response(answer.body, {
            headers: { "content-type": "application/json" },
            status: answer.status,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/#/machine/edge-7",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { MachineOverview } = await import("@/components/overview");
const { draw, leave } = createDrawing();

const show = async (
  shown: Machine,
  { enroll = true, role = null }: { enroll?: boolean; role?: Role | null } = {}
) => {
  await draw(
    <RoleContext value={role}>
      <MachineOverview
        cloudflare={null}
        enroll={enroll}
        items={[]}
        latency={NO_LATENCY}
        latestT3os={null}
        machine={shown}
        month={null}
        now={NOW}
        outages={[]}
        sampled={false}
        usage={machineUsage(SNAPSHOT, shown.name)}
      />
    </RoleContext>
  );
};

beforeEach(() => {
  answer = NO_ANSWER;
  asked = [];
});

afterEach(async () => {
  await leave();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const text = () => document.body.textContent ?? "";

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

const press = async (name: string) => {
  await settledStep(() => {
    button(name)?.click();
  });
};

const command = () => document.querySelector("pre")?.textContent ?? "";

const LINUX = ["vm", "computer", "wsl"] as const;

describe("what the hub misses on a machine without devboxd", () => {
  test.each([...LINUX])(
    "is over the overview of a %s that reports by its spoke",
    async (kind) => {
      await show(machine("edge-7", { kind }));

      expect(text()).toContain(WITHOUT_ROOT);
      expect(button("Make the command")).toBeDefined();
    }
  );

  test.each<readonly [string, Machine, boolean]>([
    ["a Mac", machine("edge-7", { kind: "mac" }), true],
    ["a Windows machine", machine("edge-7", { kind: "windows" }), true],
    ["a machine with devboxd", allowing("edge-7"), true],
    ["a machine with no spoke", machine("edge-7", { spoke: null }), true],
    [
      "a machine that does not trust the hub",
      machine("edge-7", { spoke: "untrusted" }),
      true,
    ],
    ["an offline machine", machine("edge-7", { state: "offline" }), true],
    ["a hub on a machine", machine("edge-7"), false],
  ])("is not said of %s", async (_, shown, enroll) => {
    await show(shown, { enroll });

    expect(text()).not.toContain(WITHOUT_ROOT);
    expect(button("Make the command")).toBeUndefined();
  });

  test("is no notice, and makes no machine one that needs a look", () => {
    const items = attention(
      { ...SNAPSHOT, machines: [machine("edge-7")] },
      NOW
    );

    expect(items).toEqual([]);
  });

  test("has a button that makes the command, which keeps every flag and carries the ops ticked", async () => {
    await show(machine("edge-7"));

    answer = {
      body: JSON.stringify({
        code: CODE,
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        name: "edge-7",
      }),
      status: 201,
    };

    await press("Make the command");

    const ops =
      "restart-unit,journal,updates,project,deploy,project-log,project-secret,backup-project,remove-project,database,remove-database,workspace";

    expect(asked).toEqual(['/api/enroll {"name":"edge-7"}']);
    expect(command()).toBe(
      `curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | DEVBOX_JOIN=${CODE} sh -s -- up --root --ops ${ops}`
    );
    expect(text()).toContain(
      "Run this on edge-7, as the user who runs devbox there:"
    );
    expect(text()).toContain("Waiting for devboxd on edge-7.");

    await settledStep(() => {
      [...document.querySelectorAll<HTMLElement>("[aria-pressed]")]
        .find(({ textContent }) => textContent?.startsWith("Set up projects"))
        ?.click();
    });

    expect(command()).toEndWith(` --ops ${ops.replace(",project,", ",")}`);

    await show(allowing("edge-7", "workspace"));

    expect(text()).not.toContain(WITHOUT_ROOT);
    expect(command()).toBe("");
  });

  test("says why when the hub makes no code", async () => {
    answer = {
      body: JSON.stringify({ error: "The hub is out of codes." }),
      status: 500,
    };
    await show(machine("edge-7"));
    await press("Make the command");

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      "The hub is out of codes."
    );
    expect(command()).toBe("");
    expect(button("Make the command")).toBeDefined();
  });

  test("tells a person who may add no machine that an owner can", async () => {
    await show(machine("edge-7"), { role: "member" });

    expect(text()).toContain(WITHOUT_ROOT);
    expect(text()).toContain(
      "Adding that takes the role of owner, and yours is member."
    );
    expect(button("Make the command")).toBeUndefined();
  });
});
