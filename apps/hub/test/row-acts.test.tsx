import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { parseRoute } from "@/lib/route";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";
import { step } from "./support/step";

const HOST = {
  disks: [],
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T10:00:00Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
} satisfies Omit<NonNullable<Machine["host"]>, "ops">;

const broken = (unit: string) => ({
  active: "failed",
  description: "",
  restarts: 0,
  since: null,
  sub: "failed",
  unit,
});

const EDGE = machine("edge-7", {
  host: { ...HOST, ops: ["backup-project", "deploy", "project"] },
  t3: {
    environmentId: "env-1",
    label: "T3 Code",
    latencyMs: 40,
    link: null,
    url: "https://edge-7.tail1234.ts.net:3773",
    version: "0.9.2",
  },
});

const FAILED = project("shop", {
  deployment: { kept: "1", live: "2", next: null },
  releases: [
    release("3", { outcome: "failed", step: "check", why: "no answer" }),
    release("2"),
    release("1"),
  ],
});

const DOWN = project("shop", {
  deployment: { kept: "1", live: "2", next: null },
  releases: [release("2"), release("1")],
  running: false,
});

const UNSAVED = project("shop", {
  backup: {
    last: {
      at: "2026-12-02T03:40:00Z",
      last: "failed",
      workedAt: "2026-11-30T10:00:00Z",
    },
    running: false,
  },
  data: [{ path: "/data", volume: "devbox-shop-data-1" }],
});

const sent: string[] = [];
let refusal: string | null = null;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname } = new URL(request.url);

          if (request.method !== "POST") {
            return new window.Response(null, { status: 503 });
          }

          sent.push(`${pathname} ${await request.text()}`);

          return refusal === null
            ? new window.Response(
                JSON.stringify({ project: "shop", release: "4" }),
                {
                  headers: { "content-type": "application/json" },
                  status: 202,
                }
              )
            : new window.Response(JSON.stringify({ error: refusal }), {
                headers: { "content-type": "application/json" },
                status: 409,
              });
        },
      },
    },
  },
  url: "https://hub.example.com/",
  width: 1440,
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { HubPage } = await import("@/components/hub");

let root: Root | null = null;

const draw = async (
  address: string,
  projects: readonly Project[],
  on: Machine = EDGE
) => {
  await step(() => {
    root?.render(
      <HubPage
        projects={{ phase: "ready", projects }}
        route={parseRoute(address)}
        snapshot={{
          cloudflare: null,
          enroll: false,
          generatedAt: "2026-12-02T10:00:00Z",
          history: {
            latency: {},
            sampleSeconds: 60,
            startedAt: "2026-12-02T10:00:00Z",
            states: {},
            vitals: {},
          },
          key: null,
          latest: { t3: "0.9.2" },
          looping: {},
          machines: [on],
          tailscale: true,
        }}
        status="signed-in"
      />
    );
  });
};

const show = async (...drawn: Parameters<typeof draw>) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);
  await draw(...drawn);
};

const ANSWERED_MS = 20;

const press = async (target: HTMLElement | undefined) => {
  if (target === undefined) {
    throw new Error("there is nothing to press");
  }

  await step(() => {
    target.click();
  });
  await act(async () => {
    await Bun.sleep(ANSWERED_MS);
  });
};

const main = () => document.querySelector("main");

const wordsOf = ({ firstElementChild, textContent }: HTMLElement) =>
  firstElementChild?.textContent ?? textContent;

const named = (scope: ParentNode | null, name: string) =>
  [...(scope?.querySelectorAll("button") ?? [])].find(
    (each) => wordsOf(each) === name
  );

const linked = (name: string) =>
  [...(main()?.querySelectorAll("a") ?? [])]
    .find(({ textContent }) => textContent === name)
    ?.getAttribute("href");

const menuOf = (name: string) =>
  main()?.querySelector<HTMLElement>(
    `button[aria-label="More actions for ${name}"]`
  ) ?? undefined;

const rowCount = () => main()?.querySelectorAll("tbody tr").length;

const items = () => [
  ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
];

const itemNamed = (name: string) =>
  items().find(({ textContent }) => textContent === name);

const question = () =>
  document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  sent.length = 0;
  refusal = null;
  location.hash = "";
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("a row that says something is wrong", () => {
  test.each([
    ["#/", FAILED, "Deploy"],
    ["#/look", FAILED, "Deploy"],
    ["#/", DOWN, "Roll back"],
    ["#/look", DOWN, "Roll back"],
    ["#/", UNSAVED, "Back up now"],
    ["#/look", UNSAVED, "Back up now"],
  ])("at %s offers the act that mends it", async (address, shown, name) => {
    await show(address, [shown]);

    expect(named(main(), name)).toBeDefined();
  });

  test("leads to how to allow what its machine does not let the hub do", async () => {
    await show(
      "#/look",
      [FAILED],
      machine("edge-7", { host: { ...HOST, ops: [] } })
    );

    expect(named(main(), "Deploy")).toBeUndefined();
    expect(linked("Let the hub act")).toBe("#/projects/edge-7/shop");
  });

  test.each(["#/", "#/look"])(
    "at %s leads to the services of a machine where some failed",
    async (address) => {
      await show(
        address,
        [],
        machine("edge-7", {
          host: {
            ...HOST,
            ops: [],
            services: [broken("a.service"), broken("b.service")],
          },
        })
      );

      expect(linked("View services")).toBe("#/machines/edge-7/services");
    }
  );

  test("asks before it deploys, then leads to the project the machine took it for", async () => {
    await show("#/look", [FAILED]);
    await press(named(main(), "Deploy"));

    expect(sent).toEqual([]);
    expect(question()?.textContent).toContain(
      "Deploy the newest commit of main for shop?"
    );

    await press(named(question(), "Deploy"));

    expect(sent).toEqual(['/api/machines/edge-7/deploy {"project":"shop"}']);
    expect(location.hash).toBe("#/projects/edge-7/shop");
  });

  test("goes back to the release its machine kept", async () => {
    await show("#/look", [DOWN]);
    await press(named(main(), "Roll back"));
    await press(named(question(), "Roll back"));

    expect(sent).toEqual([
      '/api/machines/edge-7/deploy {"project":"shop","release":"1"}',
    ]);
  });

  test("backs up at once, since that changes nothing", async () => {
    await show("#/look", [UNSAVED]);
    await press(named(main(), "Back up now"));

    expect(question()).toBeNull();
    expect(sent).toHaveLength(1);
  });

  test("says why its machine refused, and stays", async () => {
    refusal = "edge-7 is busy with another deploy";
    await show("#/look", [FAILED]);
    await press(named(main(), "Deploy"));
    await press(named(question(), "Deploy"));

    expect(main()?.querySelector('li [role="alert"]')?.textContent).toContain(
      "busy with another deploy"
    );
    expect(location.hash).toBe("");
  });
});

describe("the menu at the end of a row", () => {
  test("holds everything that can be done to a project", async () => {
    await show("#/projects", [DOWN]);
    await press(menuOf("shop"));

    expect(items().map(({ textContent }) => textContent)).toEqual([
      "Visit",
      "Deploy",
      "Roll back",
      "Change",
    ]);
  });

  test("leaves out the act the row has a button for", async () => {
    await show("#/look", [DOWN]);
    await press(menuOf("shop"));

    expect(items().map(({ textContent }) => textContent)).toEqual([
      "Visit",
      "Deploy",
      "Change",
    ]);
  });

  test("asks from the row, and shows a refusal under it", async () => {
    refusal = "edge-7 is busy with another deploy";
    await show("#/projects", [DOWN]);
    await press(menuOf("shop"));
    await press(itemNamed("Deploy"));

    expect(sent).toEqual([]);

    await press(named(question(), "Deploy"));

    expect(sent).toEqual(['/api/machines/edge-7/deploy {"project":"shop"}']);
    expect(
      main()?.querySelector('tbody tr + tr [role="alert"]')?.textContent
    ).toContain("busy with another deploy");
  });

  test("says why the last act was refused, not the one before it", async () => {
    const both = { ...DOWN, backup: UNSAVED.backup, data: UNSAVED.data };

    refusal = "edge-7 is busy with another deploy";
    await show("#/projects", [both]);
    await press(menuOf("shop"));
    await press(itemNamed("Deploy"));
    await press(named(question(), "Deploy"));

    refusal = "edge-7 has nowhere to back up to";
    await press(menuOf("shop"));
    await press(itemNamed("Back up now"));

    expect(
      [...(main()?.querySelectorAll('[role="alert"]') ?? [])].map(
        ({ textContent }) => textContent
      )
    ).toEqual(["edge-7 has nowhere to back up to."]);

    await press(menuOf("shop"));
    await press(itemNamed("Deploy"));

    expect(main()?.querySelector('[role="alert"]')).toBeNull();
  });

  test("does not ask again by itself once a machine that went away is back", async () => {
    await show("#/projects", [DOWN]);
    await press(menuOf("shop"));
    await press(itemNamed("Deploy"));

    expect(question()?.textContent).toContain("Deploy the newest commit");

    await draw(
      "#/projects",
      [{ ...DOWN, online: false }],
      machine("edge-7", { state: "offline" })
    );
    await draw("#/projects", [DOWN]);

    expect(question()).toBeNull();
    expect(sent).toEqual([]);
  });

  test("leaves no empty row under a machine once its update is done", async () => {
    const old = machine("edge-7", {
      spoke: "trusted",
      t3: EDGE.t3 && { ...EDGE.t3, version: "0.9.1" },
    });

    await show("#/machines", [], old);
    await press(menuOf("edge-7"));
    await press(itemNamed("Update"));
    await press(named(question(), "Update"));

    expect(rowCount()).toBe(2);

    await draw("#/machines", [], { ...old, t3: EDGE.t3 });

    expect(rowCount()).toBe(1);
  });

  test.each(["#/", "#/machines"])(
    "is there for a machine at %s too",
    async (address) => {
      await show(address, []);
      await press(menuOf("edge-7"));

      expect(items().map(({ textContent }) => textContent)).toEqual([
        "Open T3 Code",
        "View services",
        "View logs",
        "Pair this device",
      ]);
    }
  );
});

describe("the Releases tab of a project", () => {
  test("goes to Overview with focus on its tab once the machine takes a rollback", async () => {
    await show("#/projects/edge-7/shop/releases", [DOWN]);

    const panel = document.querySelector<HTMLElement>(
      '[role="tabpanel"]:not([hidden])'
    );

    await press(named(panel, "Roll back"));
    await press(named(question(), "Roll back"));

    expect(location.hash).toBe("#/projects/edge-7/shop");
    expect(document.activeElement?.getAttribute("role")).toBe("tab");
    expect(document.activeElement?.textContent).toStartWith("Overview");
  });
});
