import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import type { Connections } from "@/lib/connections";
import { connectionsStore } from "@/lib/connections-store";
import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { connection, holder, teller, telling, v4 } from "./support/connections";
import { database, databaseMachine } from "./support/databases";
import { livePage } from "./support/live-page";
import { project } from "./support/projects";
import { settledStep } from "./support/step";

const SHOP = holder("project", "shop");
const SHOP_DB = holder("database", "shop-db");

const [EDGE_IP, LAB_IP] = [v4(100, 64, 0, 1), v4(100, 64, 0, 2)];

const edgeWith = (...ops: readonly string[]) =>
  ({
    ...teller("edge-7", EDGE_IP),
    host: databaseMachine(
      "edge-7",
      [
        database("shop-db", {
          projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
        }),
      ],
      ops
    ).host,
  }) satisfies Machine;

const EDGE = edgeWith("database", "connections");

const LAB = teller("lab-1", LAB_IP);

const ON_EDGE = [
  connection("out", SHOP, { address: LAB_IP }, 5432, { open: 4 }),
  connection("in", holder("proxy", "devbox-proxy"), { visitors: 12 }, 443),
  ...[1, 2, 3, 4, 5].map((last) =>
    connection("out", SHOP, { address: v4(203, 0, 113, last) }, 443, {
      agoMs: 60 * 60 * 1000,
    })
  ),
];

let asked: string[] = [];
let told = new Map<string, Connections>();
let refused = new Map<string, string>();
let onAnswer = Promise.withResolvers<null>();

const release = async () => {
  await settledStep(() => {
    onAnswer.resolve(null);
  });
  await settledStep();
};

const ASKED = /^\/api\/machines\/(?<name>[^/]+)\/connections$/u;

const { leave, show } = livePage(1280, 768, async (path) => {
  const name = ASKED.exec(path)?.groups?.name;

  if (name === undefined) {
    return null;
  }

  asked.push(name);
  await onAnswer.promise;

  const error = refused.get(name);

  return error === undefined
    ? { body: JSON.stringify(told.get(name) ?? telling([])), status: 200 }
    : { body: JSON.stringify({ error }), status: 503 };
});

beforeEach(async () => {
  connectionsStore.keepFor("4242");
  asked = [];
  told = new Map([["edge-7", telling(ON_EDGE)]]);
  refused = new Map();
  onAnswer = Promise.withResolvers<null>();
  await release();
});

afterEach(async () => {
  await leave();
  connectionsStore.forget();
});

const hold = () => {
  onAnswer = Promise.withResolvers<null>();
};

const at = async (
  address: string,
  machines: readonly Machine[] = [EDGE, LAB],
  role: Role = "owner"
) => {
  await show(address, machines, [], "signed-in", role, {
    phase: "ready",
    projects: [project("shop"), project("wiki")],
  });
  await settledStep();
  await settledStep();
};

const siteOf = (name: string) =>
  document
    .querySelector(`main [data-thing="machine/${name}/${name}"]`)
    ?.closest("li");

const why = () =>
  siteOf("edge-7")
    ?.querySelector('a[href="#/topology/machine/edge-7"]:not([data-thing])')
    ?.closest("span");

const panel = () => document.querySelector("main .topology-panel");

const textOf = (element: Element | null | undefined) =>
  element?.textContent.replaceAll(/\s+/gu, " ") ?? "";

const buttonsIn = (element: Element | null | undefined) => [
  ...(element?.querySelectorAll("button") ?? []),
];

const chips = () =>
  buttonsIn(siteOf("edge-7")).filter(
    (button) => button.getAttribute("aria-expanded") !== null
  );

const press = async (button: HTMLElement | undefined) => {
  await settledStep(() => {
    button?.click();
  });
};

const marked = (as: "lit" | "near") =>
  [
    ...document.querySelectorAll<HTMLElement>(`main [data-${as}][data-thing]`),
  ].map(({ dataset }) => dataset.thing);

describe("the map of a few machines", () => {
  test("has room for whom each talks to before any answer, and loses none when it comes", async () => {
    hold();
    await at("#/topology");

    const before = [...document.querySelectorAll("main [data-thing]")];
    const roomOf = () => siteOf("edge-7")?.childElementCount;
    const room = roomOf();

    expect(asked).toEqual(["edge-7", "lab-1"]);
    expect(textOf(siteOf("edge-7"))).toContain("Talks withAsking edge-7");

    await release();

    expect(textOf(siteOf("edge-7"))).not.toContain("Asking");
    expect([...document.querySelectorAll("main [data-thing]")]).toEqual(before);
    expect(roomOf()).toBe(room);
  });

  test("names a machine, counts addresses and visitors, and says which way and what port", async () => {
    await at("#/topology");

    expect(chips().map(textOf)).toEqual([
      "Open now: lab-1, connects to port → :5432",
      "Seen in the last day: Internet 5 addresses, connects to port → :443",
      "Open now: 12 visitors, connected from, at port ← :443",
    ]);
    expect(textOf(siteOf("edge-7"))).not.toContain(LAB_IP);
  });

  test("opens one end at a time, below, with what connected to it", async () => {
    await at("#/topology");
    await press(chips()[0]);

    expect(textOf(siteOf("edge-7"))).toContain(
      "Open nowshop →to lab-1 at port :54324 open"
    );

    await press(chips()[1]);
    expect(textOf(siteOf("edge-7"))).toContain(v4(203, 0, 113, 5));
    expect(textOf(siteOf("edge-7"))).not.toContain("4 open");

    await press(chips()[1]);
    expect(textOf(siteOf("edge-7"))).not.toContain(v4(203, 0, 113, 5));
  });

  test("leads to why a machine does not tell itself", async () => {
    const mute = edgeWith("database");

    await at("#/topology", [mute, teller("lab-1", LAB_IP, { ops: [] })]);
    expect(textOf(why())).toStartWith(
      "Unknown. It does not let the hub ask. Why"
    );

    told.set(
      "lab-1",
      telling([connection("in", null, { address: EDGE_IP }, 22)])
    );
    await at("#/topology", [mute, LAB]);
    expect(textOf(why())).toStartWith("Other machines told this. Why");
  });

  test("keeps every address out of the page's address and storage", async () => {
    await at("#/topology");
    await press(chips()[1]);

    expect(
      JSON.stringify([
        location.href,
        Object.entries(localStorage),
        Object.entries(sessionStorage),
      ])
    ).not.toContain(v4(203, 0, 113, 5));
  });

  test("tells what others said of a machine that does not tell itself", async () => {
    const mute = teller("lab-1", LAB_IP, { ops: ["journal"] });

    await at("#/topology/machine/lab-1/lab-1", [EDGE, mute]);

    expect(asked).toEqual(["edge-7"]);
    expect(textOf(panel())).toContain(
      "Other machines told this of lab-1:Open nowshop on edge-7 →to lab-1 at port :5432"
    );
  });
});

describe("a pick", () => {
  test("says whom it talks to, and leaves what stops as it was", async () => {
    hold();
    await at("#/topology/project/edge-7/shop");

    const lit = marked("lit");
    const [stops] = textOf(panel()).split("Talks with");

    expect(marked("near")).toEqual([]);

    await release();

    expect(textOf(panel())).toContain(
      "Open now→Connects to lab-1 at port :5432"
    );
    expect(textOf(panel()).split("Talks with")[0]).toBe(stops ?? "");
    expect(textOf(panel())).toContain("It does not say what stops.");
    expect(marked("lit")).toEqual(lit);
    expect(marked("near")).toEqual(["machine/lab-1/lab-1"]);
    expect(lit).not.toContain("machine/lab-1/lab-1");
  });

  test("folds many addresses into their count, which opens", async () => {
    await at("#/topology/project/edge-7/shop");

    const fold = buttonsIn(panel()).find((button) =>
      textOf(button).startsWith("Internet, 5 addresses")
    );

    expect(textOf(panel())).not.toContain(v4(203, 0, 113, 5));
    expect(fold?.getAttribute("aria-expanded")).toBe("false");

    await press(fold);
    expect(textOf(panel())).toContain(v4(203, 0, 113, 5));
  });

  test("marks a thing on the same machine that it talked to", async () => {
    told.set(
      "edge-7",
      telling([connection("out", SHOP, { here: SHOP_DB }, 5432)])
    );
    await at("#/topology/project/edge-7/wiki");
    expect(marked("near")).toEqual([]);

    await at("#/topology/project/edge-7/shop");
    expect(marked("near")).toContain("database/edge-7/shop-db");
  });

  test("shows the names processes gave themselves as text", async () => {
    const names = ["<img src=x>", "__proto__", "%E0%A4%A", "../../a", " "];

    told.set(
      "edge-7",
      telling(
        names.map((name, i) =>
          connection(
            "out",
            holder("process", name),
            { address: LAB_IP },
            1000 + i
          )
        )
      )
    );
    await at("#/topology/machine/edge-7/edge-7");

    expect(
      names.filter((name) => panel()?.textContent.includes(name) !== true)
    ).toEqual([]);

    expect(document.querySelector("main img[src=x]")).toBeNull();
  });
});

describe("why it is not known", () => {
  const PICKED = "#/topology/machine/lab-1/lab-1";

  test("a devboxd too old says which one it needs, and is not asked", async () => {
    await at(PICKED, [
      EDGE,
      teller("lab-1", LAB_IP, { ops: ["journal"], version: "0.2.0" }),
    ]);

    expect(asked).toEqual(["edge-7"]);
    expect(textOf(panel())).toContain(
      "devboxd 0.2.0 on lab-1 cannot tell what it talks to, and a newer one can."
    );
    expect(textOf(panel())).not.toContain("--ops");
  });

  test("one that does not allow it shows how to, with what it allows now", async () => {
    await at(PICKED, [
      EDGE,
      teller("lab-1", LAB_IP, { ops: ["journal", "deploy"] }),
    ]);

    expect(asked).toEqual(["edge-7"]);

    expect(textOf(panel())).toContain(
      "lab-1 does not let the hub ask what it talks to."
    );
    expect(textOf(panel())).toContain("--ops journal,deploy,connections");
  });

  test("a refusal is told in the hub's words", async () => {
    refused.set("lab-1", "lab-1 has not looked at its connections yet.");
    await at(PICKED);

    expect(textOf(panel())).toContain(
      "lab-1 has not looked at its connections yet."
    );
  });

  test("what a machine left out or could not read is told", async () => {
    told.set("edge-7", telling(ON_EDGE, { cut: true, unread: ["containers"] }));
    await at("#/topology/machine/edge-7/edge-7");

    expect(textOf(panel())).toContain(
      "edge-7 left some out for the space they take and could not read the connections of some containers."
    );
  });

  test.each(["member", "viewer"] as const)(
    "a %s asks nothing, and reads that an owner sees it",
    async (role) => {
      await at("#/topology", [EDGE, LAB], role);
      expect(textOf(document.querySelector("main"))).toContain(
        "An owner of this hub also sees what talks to what."
      );
      expect(textOf(document.querySelector("main"))).not.toContain(
        "Talks with"
      );

      await at(PICKED, [EDGE, LAB], role);
      expect(textOf(panel())).toContain(
        "Talks withAn owner of this hub also sees what talks to what."
      );
      expect(asked).toEqual([]);
    }
  );
});

describe("the map of many machines", () => {
  const fleet = [
    EDGE,
    ...Array.from({ length: 8 }, (_, i) =>
      teller(`node-${i}`, v4(100, 64, 1, i))
    ),
  ];

  test("asks only the one that is picked", async () => {
    await at("#/topology", fleet);
    expect(asked).toEqual([]);
    expect(textOf(siteOf("edge-7"))).not.toContain("Talks with");

    await at("#/topology/project/edge-7/shop", fleet);
    expect(asked).toEqual(["edge-7"]);
    expect(textOf(panel())).toContain(LAB_IP);
  });
});
