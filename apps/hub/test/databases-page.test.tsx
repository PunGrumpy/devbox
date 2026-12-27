import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";

import {
  database,
  databaseMachine,
  failedAt,
  goingAt,
  withoutBackup,
} from "./support/databases";
import { project } from "./support/projects";
import { step } from "./support/step";

const HUB = { key: "pub-key-123", url: "https://hub.example.com" };
const NOW = Date.parse("2026-12-02T12:00:00Z");
const sent: string[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          if (request.method !== "GET") {
            const { pathname, search } = new URL(request.url);
            const said = await request.text();

            sent.push(`${request.method} ${pathname}${search} ${said}`.trim());
          }

          return new window.Response(JSON.stringify({ error: "Not now." }), {
            headers: { "content-type": "application/json" },
            status: 409,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { Databases } = await import("@/components/databases");
const { isDatabases, router } = await import("@/lib/route");

const PROJECTS = [
  project("shop", { secrets: ["DATABASE_URL"] }),
  project("api"),
];

const Page = ({ machines }: { machines: readonly Machine[] }) => {
  const route = useSyncExternalStore(router.subscribe, router.getRoute);

  return isDatabases(route) ? (
    <Databases
      hub={HUB}
      machines={machines}
      now={NOW}
      onRetry={() => {}}
      route={route}
      state={{ phase: "ready", projects: PROJECTS }}
    />
  ) : null;
};

let root: Root | null = null;

const ANSWERED_MS = 20;

const settle = async () => {
  await act(async () => {
    await Bun.sleep(ANSWERED_MS);
  });
};

const mount = async (hash: string, ...machines: readonly Machine[]) => {
  window.location.hash = hash;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(<Page machines={machines} />);
  });
  await settle();
};

const shown = () =>
  document.querySelector('[role="tabpanel"]:not([hidden])') ?? document.body;

const said = () => shown().textContent;

const button = (name: string) =>
  [...document.querySelectorAll("button")].findLast(
    ({ firstElementChild, textContent }) =>
      (firstElementChild?.textContent ?? textContent) === name
  );

const press = async (name: string) => {
  await step(() => {
    button(name)?.click();
  });
  await settle();
};

const type = async (label: string, text: string) => {
  const field = [...document.querySelectorAll("input")].find(
    ({ id }) =>
      document.querySelector(`label[for="${id}"]`)?.textContent === label
  );

  await step(() => {
    if (field !== undefined) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
};

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  sent.length = 0;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("making a database", () => {
  test("asks for a clear yes before it replaces a name the project set, and says where the address goes", async () => {
    await mount(
      "#/databases/new?machine=edge-7&project=shop",
      databaseMachine("edge-7", [])
    );
    await type("Name", "shop-db");

    expect(said()).toContain("/etc/devbox/projects/shop.env");
    expect(said()).toContain("This hub never sees either.");
    expect(button("Make it")?.disabled).toBe(true);

    await step(() => {
      [...document.querySelectorAll("button")]
        .find(({ textContent }) =>
          textContent.startsWith("Replace the DATABASE_URL")
        )
        ?.click();
    });
    expect(button("Make it")?.disabled).toBe(false);

    await press("Make it");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('"act":"make"');
    expect(sent[0]).toContain('"version":"18"');
    expect(said()).toContain("Not now.");
  });

  test("takes another name instead of the yes", async () => {
    await mount(
      "#/databases/new?machine=edge-7&project=shop",
      databaseMachine("edge-7", [])
    );
    await type("Name", "shop-db");
    await type("Name it gets the address under", "ORDERS_URL");

    expect(button("Make it")?.disabled).toBe(false);
  });

  test("gives the command that allows it, with what the machine allows already", async () => {
    await mount(
      "#/databases/new",
      databaseMachine("edge-7", [], ["deploy", "restart-unit"])
    );

    expect(button("Make it")?.disabled).toBe(true);
    expect(said()).toMatch(/--ops [a-z,-]*deploy/u);
    expect(said()).toMatch(/--ops [a-z,-]*restart-unit/u);
    expect(said()).toMatch(/--ops [a-z,-]*backup-database/u);
  });
});

describe("a database's page", () => {
  test("shows why it failed, and tries again with an update", async () => {
    await mount(
      "#/databases/edge-7/shop-db",
      databaseMachine("edge-7", [
        database("shop-db", {
          image: null,
          last: failedAt("pull", "the registry did not answer"),
          running: false,
        }),
      ])
    );

    expect(said()).toContain("shop-db was not made");
    expect(said()).toContain("The registry did not answer.");

    await press("Try again");
    expect(sent).toEqual([
      'POST /api/machines/edge-7/database {"act":"update","database":"shop-db"}',
    ]);
  });

  test("restores the rest when a project's dump could not be read, under another name", async () => {
    await mount(
      "#/databases/edge-7/shop-two",
      databaseMachine("edge-7", [
        database("shop-db"),
        database("shop-two", {
          backup: { dumps: [], last: { last: "never" }, running: false },
          image: null,
          last: failedAt(
            "restore",
            "devboxd could not read the dumps of docs, so leave them out to get the others: it is damaged"
          ),
          running: false,
        }),
      ])
    );
    await press("Restore without docs");

    expect(sent).toHaveLength(1);
    expect(sent[0]).toStartWith("POST /api/machines/edge-7/backup-database ");
    expect(sent[0]).toContain('"database":"shop-db-restored"');
    expect(sent[0]).toContain('"from":"shop-db"');
    expect(sent[0]).toContain('"without":["docs"]');
  });

  test("does not invent the stop of one that was never made before", async () => {
    await mount(
      "#/databases/edge-7/shop-db",
      databaseMachine("edge-7", [
        database("shop-db", { image: null, last: goingAt("settle") }),
      ])
    );
    await step(() => {
      root?.render(
        <Page
          machines={[
            databaseMachine("edge-7", [
              database("shop-db", {
                last: { ...goingAt("settle"), outcome: "settled" },
              }),
            ]),
          ]}
        />
      );
    });

    expect(said()).toContain("shop-db is up");
    expect(said()).not.toContain("Stop the old one first");
  });

  test.each([
    ["too old", withoutBackup(database("shop-db")), "Update devboxd"],
    [
      "not set up",
      database("shop-db", { backup: null }),
      "backs no database up",
    ],
  ])("says that backups are %s", async (_, one, words) => {
    await mount(
      "#/databases/edge-7/shop-db/backups",
      databaseMachine("edge-7", [one])
    );

    expect(said()).toContain(words);
    expect(button("Back up now")).toBeUndefined();
  });

  test("does not guess why a backup failed", async () => {
    await mount(
      "#/databases/edge-7/shop-db/backups",
      databaseMachine("edge-7", [
        database("shop-db", {
          backup: {
            dumps: [],
            last: {
              at: "2026-12-02T03:40:00Z",
              last: "failed",
              workedAt: null,
            },
            running: false,
          },
        }),
      ])
    );

    expect(said()).toContain("sudo journalctl -u devboxd");
    expect(said()).toContain("None has worked yet.");
  });

  test("cannot be removed while a project is connected, and says what stays", async () => {
    const connected = database("shop-db", {
      projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
    });

    await mount(
      "#/databases/edge-7/shop-db/settings",
      databaseMachine("edge-7", [connected])
    );

    expect(button("Remove")?.disabled).toBe(true);
    expect(said()).toContain("devbox--db-shop-db");
    expect(said()).toContain("its dumps stay in the repository");
  });

  test("is not found on a machine that has none of that name", async () => {
    await mount("#/databases/edge-7/nope", databaseMachine("edge-7", []));

    expect(document.body.textContent).toContain("nope");
    expect(button("Remove")).toBeUndefined();
  });
});
