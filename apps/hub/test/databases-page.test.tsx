import { afterAll, afterEach, describe, expect, jest, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";

import { loseFocus } from "./support/focus";
import { machine } from "./support/machine";
import { project } from "./support/projects";
import { settle, settledStep, step } from "./support/step";
import { typeIn } from "./support/type-in";
import { endVisits, visit } from "./support/visit";

const HUB = { key: "pub-key-123", url: "https://hub.example.com" };
const NOW = Date.parse("2026-12-02T12:00:00Z");
const sent: string[] = [];
let reported: readonly Machine[] | null = null;

let takes = false;
let held: Promise<null> | null = null;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          if (request.method !== "GET") {
            const { pathname, search } = new URL(request.url);
            const said = await request.text();

            sent.push(`${request.method} ${pathname}${search} ${said}`.trim());
            await held;
          }

          if (reported !== null && request.url.endsWith("/api/machines")) {
            return new window.Response(
              JSON.stringify({
                cloudflare: null,
                generatedAt: "2026-12-02T12:00:00Z",
                history: {
                  sampleSeconds: 60,
                  startedAt: "2026-12-02T12:00:00Z",
                  states: {},
                },
                machines: reported,
                tailscale: false,
              }),
              { headers: { "content-type": "application/json" } }
            );
          }

          return new window.Response(
            JSON.stringify(takes ? {} : { error: "Not now." }),
            {
              headers: { "content-type": "application/json" },
              status: takes ? 202 : 409,
            }
          );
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
const { refreshAfterChange } = await import("@/lib/store");

const { database, databaseMachine, failedAt, goingAt, withoutBackup } =
  await import("./support/databases");

const PROJECTS = [
  project("shop", { secrets: ["DATABASE_URL"] }),
  project("api"),
];

const UNREAD_WHY =
  "devboxd could not read the dumps of docs, so leave them out to get the others: it is damaged";

const failedRestore = (why: string) =>
  database("main", {
    backup: { dumps: [], last: { last: "never" }, running: false },
    from: { database: "main", dump: "0a1b2c3d", without: [] },
    image: null,
    last: failedAt("restore", why),
    running: false,
  });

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

const backedUp = (at: string, running: boolean) =>
  databaseMachine("edge-7", [
    database("shop-db", {
      backup: { dumps: [], last: { at, last: "ok" }, running },
    }),
  ]);

const show = async (...machines: readonly Machine[]) => {
  await step(() => {
    root?.render(<Page machines={machines} />);
  });
  await settle();
};

const mount = async (hash: string, ...machines: readonly Machine[]) => {
  window.location.hash = hash;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await show(...machines);
};

const shown = () =>
  document.querySelector('section[id^="place-"]:not([hidden])') ??
  document.body;

const said = () => shown().textContent;

const button = (name: string) =>
  [...document.querySelectorAll("button")].findLast(
    ({ firstElementChild, textContent }) =>
      (firstElementChild?.textContent ?? textContent) === name
  );

const press = async (name: string) => {
  await step(() => {
    button(name)?.focus();
    button(name)?.click();
  });
  await settle();
};

const restore = () =>
  document.querySelector<HTMLButtonElement>(
    '[aria-label^="Restore the dump of"]'
  );

const field = (label: string) =>
  [...document.querySelectorAll("input")].find(
    ({ id }) =>
      document.querySelector(`label[for="${id}"]`)?.textContent === label
  );

const follow = async (name: string) => {
  const link = [...document.querySelectorAll("a")].find(
    ({ textContent }) => textContent === name
  );

  await step(() => {
    window.location.hash = link?.hash ?? "";
  });
  await settle();
};

const type = async (label: string, text: string) => {
  const input = field(label);

  await step(() => {
    typeIn(input, text);
  });
};

afterEach(async () => {
  jest.useRealTimers();
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  reported = null;
  held = null;
  endVisits();
  sent.length = 0;
  takes = false;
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
    await type("Name it gets the address under", "DATABASE_URL");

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
    expect(document.activeElement).toBe(button("Make it") ?? null);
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

  test("leads to how devboxd is updated while no machine makes databases", async () => {
    await mount("#/databases", machine("edge-7"));

    expect(said()).toContain("No machine here makes databases yet");
    expect(
      [...document.querySelectorAll("a")].some(({ href }) =>
        href.endsWith("daemon.md#update-it-or-change-what-it-allows")
      )
    ).toBe(true);
  });

  test("says so when the machine it was for has left the hub", async () => {
    const other = databaseMachine("edge-8", []);

    await mount(
      "#/databases/new?machine=edge-7",
      databaseMachine("edge-7", []),
      other
    );
    await show(other);

    expect(said()).toContain("edge-7 is no longer on this hub.");
    expect(button("Make it")?.disabled).toBe(true);
  });

  test("gives the command that allows it, with what the machine allows already", async () => {
    await mount(
      "#/databases/new",
      databaseMachine("edge-7", [], ["deploy", "restart-unit"])
    );

    expect(button("Make it")?.disabled).toBe(true);
    expect(said()).toMatch(/--ops [a-z,-]*deploy/u);
    expect(said()).toMatch(/--ops [a-z,-]*restart-unit/u);
    expect(said()).not.toContain("backup-database");
  });
});

const under = (label: string) => {
  const id = field(label)?.getAttribute("aria-describedby");

  return document.querySelector(`[id="${id}"]`);
};

describe("starting from a dump", () => {
  test("restores a database the machine lost, under its old name", async () => {
    await mount("#/databases/new", databaseMachine("edge-7", []));
    await type("Name", "main");
    await press("Start from a dump");

    expect(said()).toContain("RESTIC_HOST");
    expect(document.activeElement?.id).toBe(
      field("Name the old database had")?.id ?? "no field"
    );
    expect(field("Name of the new database")?.value).toBe("main");

    await press("Restore");
    expect(sent).toEqual([
      'POST /api/machines/edge-7/backup-database {"dump":"latest","from":"main","version":"18","act":"restore","engine":"postgresql","database":"main"}',
    ]);
  });

  test("says what is wrong with the old name where its hint was", async () => {
    await mount("#/databases/new?from=main", databaseMachine("edge-7", []));

    const hint = under("Name the old database had");
    expect(hint?.textContent).toContain("type it as it was");
    expect(hint?.classList.contains("invisible")).toBe(false);

    await type("Name the old database had", "Main!");
    expect(under("Name the old database had")?.textContent).toContain(
      "1 to 32 lowercase letters"
    );
    expect(hint?.classList.contains("invisible")).toBe(true);
  });

  test("has its many dumps found by date, since none has a name", async () => {
    const dumps = Array.from({ length: 12 }, (_, at) => ({
      at: `2026-11-${10 + at}T03:40:00Z`,
      id: `a1b2c3d4e5${10 + at}`,
    }));

    await mount(
      "#/databases/new?machine=edge-7",
      databaseMachine("edge-7", [
        database("shop-db", {
          backup: { dumps, last: { last: "never" }, running: false },
        }),
      ])
    );
    await press("Start from a dump");
    await type("Name the old database had", "shop-db");
    await step(() => {
      [
        ...document.querySelectorAll<HTMLElement>(
          '[role="combobox"], [aria-haspopup]'
        ),
      ]
        .find(({ textContent }) => textContent.includes("2026"))
        ?.click();
    });
    await settle();

    expect(
      document
        .querySelector('input[placeholder^="Find by"]')
        ?.getAttribute("placeholder")
    ).toBe("Find by date");
  });

  test("needs its own op, and not the one that makes an empty one", async () => {
    await mount(
      "#/databases/new?from=main",
      databaseMachine("edge-7", [], ["database"])
    );

    expect(button("Restore")?.disabled).toBe(true);
    expect(said()).toMatch(/--ops [a-z,-]*backup-database/u);
    expect(said()).toContain("not an op devboxd does");
  });

  test("gives no command and promises no update where devboxd is too old", async () => {
    await mount(
      "#/databases/new?from=main",
      databaseMachine(
        "edge-7",
        [withoutBackup(database("shop-db"))],
        ["database", "remove-database"]
      )
    );

    expect(button("Restore")?.disabled).toBe(true);
    expect(said()).toContain("A restore needs a newer one than that.");
    expect(said()).not.toContain("--ops");
    expect(said()).not.toContain("Update devboxd");
  });

  test("asks nothing of a machine that has no backups set up", async () => {
    await mount(
      "#/databases/new?from=main",
      databaseMachine("edge-7", [database("shop-db", { backup: null })])
    );

    expect(button("Restore")?.disabled).toBe(true);
    expect(said()).toContain("Set it up");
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

  test("leads to the same restore again without the project it could not read", async () => {
    await mount(
      "#/databases/edge-7/main",
      databaseMachine("edge-7", [failedRestore(UNREAD_WHY)])
    );

    expect(said()).toContain("main was not restored");

    await follow("Restore without docs");
    expect(said()).toContain("leaves out docs");
    expect(said()).toContain("removes it first");

    await press("Restore without docs");
    expect(sent).toEqual([
      "DELETE /api/machines/edge-7/database?database=main",
    ]);
  });

  test("leads to the name to correct when there is no dump of it", async () => {
    await mount(
      "#/databases/edge-7/main",
      databaseMachine("edge-7", [
        failedRestore("the repository has no dump of main"),
      ])
    );

    expect(said()).toContain("The repository has no dump of main.");
    expect(said()).toContain("RESTIC_HOST");

    await follow("Correct the name");
    await type("Name the old database had", "orders");
    await type("Name of the new database", "orders");
    await press("Restore");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toStartWith("POST /api/machines/edge-7/backup-database ");
    expect(sent[0]).toContain('"dump":"latest"');
    expect(sent[0]).toContain('"from":"orders"');
  });

  test("says which dump it was made from, and what that left out", async () => {
    await mount(
      "#/databases/edge-7/main-2",
      databaseMachine("edge-7", [
        database("main-2", {
          from: { database: "main", dump: "0a1b2c3d", without: ["docs"] },
        }),
      ])
    );

    expect(said()).toContain("Made from");
    expect(said()).toContain("Without docs");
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
    ["too old", withoutBackup(database("shop-db")), "Backups need a newer one"],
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
    expect(said()).not.toContain("Update devboxd");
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

  test("does not say again why a backup was refused once a later one worked", async () => {
    await mount(
      "#/databases/edge-7/shop-db/backups",
      backedUp("2026-12-02T03:40:00Z", false)
    );
    await press("Back up now");
    expect(said()).toContain("Not now.");

    await show(backedUp("2026-12-02T03:40:00Z", true));
    await show(backedUp("2026-12-02T09:40:00Z", false));
    expect(said()).not.toContain("Not now.");
  });

  test("gives the keyboard back to a restore the hub refused", async () => {
    await mount(
      "#/databases/edge-7/shop-db/backups",
      databaseMachine("edge-7", [database("shop-db")])
    );
    await press("Restore");
    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await step(() => {
      document.querySelector<HTMLElement>("[type=submit]")?.focus();
      document.querySelector("form")?.requestSubmit();
    });
    await step(loseFocus);
    resolve(null);
    await settle();

    expect(sent).toHaveLength(1);
    expect(said()).toContain("Not now.");
    expect(document.activeElement?.getAttribute("type")).toBe("submit");
  });

  test("cannot be removed while a project is connected, and says what stays", async () => {
    const connected = database("shop-db", {
      projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
    });

    await mount(
      "#/databases/edge-7/shop-db/settings",
      databaseMachine("edge-7", [connected])
    );

    expect(button("Remove")?.getAttribute("aria-disabled")).toBe("true");
    expect(said()).toContain("devbox--db-shop-db");
    expect(said()).toContain("its dumps stay in the repository");
  });

  test("leaves for the list when someone else removed it first", async () => {
    await mount(
      "#/databases/edge-7/shop-db/settings",
      databaseMachine("edge-7", [database("shop-db")])
    );
    reported = [databaseMachine("edge-7", [])];
    await press("Remove");
    await press("Remove");

    expect(sent).toHaveLength(1);
    expect(window.location.hash).toBe("#/databases");
  });

  test("stays, and says why, when its removal is refused", async () => {
    const page = "#/databases/edge-7/shop-db/settings";
    const holder = databaseMachine("edge-7", [database("shop-db")]);

    await mount(page, holder);
    reported = [holder];
    await press("Remove");
    await press("Remove");

    expect(sent).toHaveLength(1);
    expect(window.location.hash).toBe(page);
    expect(said()).toContain("Not now.");
  });

  test("is not found on a machine that has none of that name, and can come back from a dump", async () => {
    await mount("#/databases/edge-7/nope", databaseMachine("edge-7", []));

    expect(document.body.textContent).toContain("nope");
    expect(button("Remove")).toBeUndefined();

    await follow("bring it back from a dump");
    expect(field("Name the old database had")?.value).toBe("nope");
    expect(field("Name of the new database")?.value).toBe("nope");
  });

  test("gives focus back to the Restore that opened the form, once it is cancelled", async () => {
    await mount(
      "#/databases/edge-7/main/backups",
      databaseMachine("edge-7", [database("main")])
    );

    await step(() => {
      restore()?.focus();
      restore()?.click();
    });
    await step(() => {
      button("Cancel")?.focus();
    });
    await press("Cancel");

    expect(restore()).not.toBeNull();
    expect(document.activeElement).toBe(restore());
  });
});

const comeTo = async (key: string, hash: string) => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  visit(key);
  await mount(hash, databaseMachine("edge-7", []));
};

const FOR_SHOP = "#/databases/new?machine=edge-7&project=shop";
const VARIABLE = "Name it gets the address under";

describe("a database's form that was left, on the way back", () => {
  test("has all that was typed, the variable's name and the restore too", async () => {
    await comeTo("form", FOR_SHOP);
    await type("Name", "orders");
    await type(VARIABLE, "ORDERS_URL");
    await press("Start from a dump");
    await type("Name the old database had", "main");
    await type("Name of the new database", "main-again");
    await comeTo("list", "#/databases");
    await comeTo("form", FOR_SHOP);

    expect(field("Name the old database had")?.value).toBe("main");
    expect(field("Name of the new database")?.value).toBe("main-again");

    await press("Empty");

    expect(field("Name")?.value).toBe("orders");
    expect(field(VARIABLE)?.value).toBe("ORDERS_URL");
  });

  test("has none of it when a field held a login", async () => {
    await comeTo("login", FOR_SHOP);
    await type(VARIABLE, "ORDERS_URL");
    await type("Name", "postgres://made-up:word@db.example.com/shop");
    await comeTo("list", "#/databases");
    await comeTo("login", FOR_SHOP);

    expect(field("Name")?.value).toBe("");
    expect(field(VARIABLE)?.value).toBe("DATABASE_URL_2");
  });

  test("is empty once the machine took the database", async () => {
    takes = true;
    await comeTo("sent", "#/databases/new?machine=edge-7");
    await type("Name", "orders");
    await press("Make it");
    await comeTo("list", "#/databases");
    await comeTo("sent", "#/databases/new?machine=edge-7");

    expect(sent).toHaveLength(1);
    expect(field("Name")?.value).toBe("");
  });
});

test("a database's name that goes in as another is shown before it is sent", async () => {
  await mount("#/databases/new?machine=edge-7", databaseMachine("edge-7", []));
  await type("Name", "Ledger DB");

  expect(said()).toContain("Will be ledger-db");

  await press("Make it");

  expect(sent[0]).toContain('"database":"ledger-db"');
});

describe("what the machine took and does not show yet", () => {
  const forTenSeconds = async (left = 10) => {
    await settledStep(() => {
      jest.advanceTimersByTime(1000);
    });

    if (left > 1) {
      await forTenSeconds(left - 1);
    }
  };

  test.each([
    ["Make it", "#/databases/new?machine=edge-7", "Name"],
    ["Restore", "#/databases/edge-7/main/backups", "Name of the new database"],
  ])(
    "is not asked for again with %s, but another name is",
    async (send, hash, label) => {
      const main = databaseMachine("edge-7", [database("main")]);

      takes = true;
      reported = [main];
      await mount(hash, main);
      await step(() => {
        restore()?.click();
      });
      await type(label, "fresh");
      jest.useFakeTimers();
      await settledStep(() => {
        field(label)?.form?.requestSubmit();
      });
      await forTenSeconds();
      jest.useRealTimers();
      await settle();

      expect(said()).toContain("edge-7 took this and has not reported fresh");
      expect(button(send)?.disabled).toBe(true);

      await step(() => {
        field(label)?.form?.requestSubmit();
      });
      await settle();

      expect(sent).toHaveLength(1);

      await type(label, "other");

      expect(button(send)?.disabled).toBe(false);

      await type(label, "fresh");

      expect(button(send)?.disabled).toBe(true);

      reported = [
        databaseMachine("edge-7", [database("main"), database("fresh")]),
      ];
      await step(() => {
        void refreshAfterChange();
      });
      await settle();

      expect(said()).not.toContain("has not reported fresh");
    }
  );
});
