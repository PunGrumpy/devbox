import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { loadTopology } from "@/components/use-topology-page";
import type { Connections } from "@/lib/connections";
import { connectionsStore } from "@/lib/connections-store";
import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { connection, holder, teller, telling, v4 } from "./support/connections";
import { database, databaseMachine } from "./support/databases";
import { livePage, machine } from "./support/live-page";
import { project } from "./support/projects";
import { settledStep } from "./support/step";
import { socket } from "./support/yours";

const SHOP = holder("project", "shop");
const SPARE = holder("database", "spare");

const EDGE_IP = v4(100, 64, 0, 1);
const LAB_IP = v4(100, 64, 0, 2);
const LAPTOP_IP = v4(100, 64, 0, 3);

const edgeWith = (...ops: readonly string[]) =>
  ({
    ...teller("edge-7", EDGE_IP),
    host: databaseMachine(
      "edge-7",
      [
        database("shop-db", {
          projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
        }),
        database("spare"),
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

beforeAll(loadTopology);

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

const panel = () => document.querySelector("main .topology-panel");

const textOf = (element: Element | null | undefined) =>
  element?.textContent.replaceAll(/\s+/gu, " ") ?? "";

const buttonsIn = (element: Element | null | undefined) => [
  ...(element?.querySelectorAll("button") ?? []),
];

const press = async (button: HTMLElement | undefined) => {
  await settledStep(() => {
    button?.click();
  });
};

const things = () => [
  ...document.querySelectorAll<HTMLElement>("main .topology-map [data-thing]"),
];

const places = () =>
  [
    ...document.querySelectorAll(
      "main .topology-box, main .topology-map [data-thing]"
    ),
  ].map((each) => each.getAttribute("style"));

const lit = () =>
  things()
    .flatMap(({ dataset }) =>
      dataset.lit === undefined ? [] : [dataset.thing ?? ""]
    )
    .toSorted();

const lines = () =>
  [...document.querySelectorAll("main .topology-wires path")]
    .map((path) => path.getAttribute("d"))
    .join(" ").length;

describe("the map of a few machines", () => {
  test("asks each of them, and moves nothing when they answer", async () => {
    hold();
    await at("#/topology");

    const before = things();
    const [stood, drawn] = [places(), lines()];

    expect(asked).toEqual(["edge-7", "lab-1"]);

    await release();

    expect(things()).toEqual(before);
    expect(places()).toEqual(stood);
    expect(lines()).toBeGreaterThan(drawn);
  });

  test("keeps every address out of the page's address and storage", async () => {
    await at("#/topology/project/edge-7/shop");
    await press(
      buttonsIn(panel()).find((button) =>
        textOf(button).startsWith("Internet, 5 addresses")
      )
    );

    expect(textOf(panel())).toContain(v4(203, 0, 113, 5));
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
  test("says whom it talks to and lights it, and leaves what stops as it was", async () => {
    hold();
    await at("#/topology/project/edge-7/shop");

    const [stops] = textOf(panel()).split("Talks with");

    expect(lit()).not.toContain("machine/lab-1/lab-1");

    await release();

    expect(textOf(panel())).toContain(
      "Open now→Connects to lab-1 at port :5432"
    );
    expect(textOf(panel()).split("Talks with")[0]).toBe(stops ?? "");
    expect(textOf(panel())).toContain("It does not say what stops.");
    expect(lit()).toContain("machine/lab-1/lab-1");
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

  test("lights a thing on the same machine that it talked to", async () => {
    told.set(
      "edge-7",
      telling([connection("out", SHOP, { here: SPARE }, 5432)])
    );
    await at("#/topology/project/edge-7/wiki");
    expect(lit()).not.toContain("database/edge-7/spare");

    await at("#/topology/project/edge-7/shop");
    expect(lit()).toContain("database/edge-7/spare");
  });

  test("of a laptop says which service it is connected to", async () => {
    const laptop = machine("laptop", {
      kind: "mac",
      spoke: null,
      tailscale: teller("laptop", LAPTOP_IP).tailscale,
    });

    told.set(
      "edge-7",
      telling([
        connection(
          "in",
          holder("service", "caddy"),
          { address: LAPTOP_IP },
          443
        ),
      ])
    );
    await at("#/topology/machine/laptop/laptop", [EDGE, laptop]);

    expect(asked).toEqual(["edge-7"]);
    expect(textOf(panel())).toContain("Can reach over Tailscale");
    expect(textOf(panel())).toContain("Talks with");
    expect(textOf(panel())).toContain(
      "laptop →to caddy on edge-7 at port :443"
    );
  });

  test("of a machine that talks with more than there is room for says how many lines are not drawn", async () => {
    const many = Array.from({ length: 6 }, (_, nth) =>
      teller(`m-${nth + 1}`, v4(100, 64, 1, nth + 1))
    );

    const ports = Array.from({ length: 14 }, (_, nth) => 4000 + nth);

    const busy = teller("busy-1", v4(100, 64, 1, 100), {
      ports: ports.map((port) => socket(`web-${port}`, port)),
    });

    told.set(
      "busy-1",
      telling(
        many.flatMap((_, nth) =>
          ports.map((port) =>
            connection(
              "in",
              holder("process", `web-${port}`),
              { address: v4(100, 64, 1, nth + 1) },
              port
            )
          )
        )
      )
    );

    await at("#/topology/machine/busy-1", [busy, ...many]);

    expect(textOf(panel())).toMatch(
      /Its lines ?The map has no room for \d+ more lines\. Pick one thing here to see its own\./u
    );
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

    await at("#/topology/project/edge-7/shop", fleet);
    expect(asked).toEqual(["edge-7"]);
    expect(textOf(panel())).toContain(LAB_IP);
  });
});
