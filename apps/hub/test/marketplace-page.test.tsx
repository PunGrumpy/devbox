import "@/components/add-dialog";
import "@/components/market-page";
import { afterEach, describe, expect, test } from "bun:test";

import type { AgentToken } from "@/lib/agent-tokens";
import type { Machine } from "@/lib/machines";
import { addTitle, ENTRY_IDS, entryName, MARKET_SHOWS } from "@/lib/market-ids";
import type { NoticePlace } from "@/lib/notice-places";
import type { Role } from "@/lib/roles";
import { hrefOf } from "@/lib/route";

import { account, setUp } from "./support/copying";
import { livePage } from "./support/live-page";
import { brokenPlace, placeOf } from "./support/places";
import { settle, step } from "./support/step";
import { typeIn } from "./support/type-in";

const SETTINGS = {
  address: "https://hub.example.com",
  notices: null,
  people: [],
  problems: { notices: [], tokens: [] },
  runsOn: "cloudflare",
};

const ENDED = {
  deploys: [],
  ended: true,
  endsAt: "2026-12-01T12:00:00.000Z",
  id: "4",
  machines: "all",
  madeAt: null,
  madeBy: null,
  name: "Reader",
  usedAt: null,
} satisfies AgentToken;

let places: readonly NoticePlace[] = [];
let tokens: readonly AgentToken[] = [];
let held = new Map<string, Promise<null>>();

const READS = new Map<string, () => object>([
  ["/api/agent-tokens", () => ({ tokens })],
  ["/api/notice-places", () => ({ places, canSave: true })],
  ["/api/settings", () => SETTINGS],
]);

const { leave, show } = livePage(1440, 900, async (path) => {
  await held.get(path);

  const body = READS.get(path)?.();

  return body === undefined
    ? null
    : { body: JSON.stringify(body), status: 200 };
});

afterEach(() => {
  held = new Map();
  places = [];
  tokens = [];
});

const main = () => document.querySelector("main");
const said = () => main()?.textContent ?? "";

const open = async (
  address: string,
  machines: readonly Machine[],
  role: Role = "owner"
) => {
  await leave();
  await show(address, machines, [], "signed-in", role);
  await settle();
};

const under = (title: string) => {
  const heading = [...(main()?.querySelectorAll("h2") ?? [])].find(
    ({ textContent }) => textContent.startsWith(title)
  );

  return [...(heading?.closest("section")?.querySelectorAll("li") ?? [])];
};

const acts = (row: Element) =>
  [...row.querySelectorAll("button, a")]
    .map((each) => each.getAttribute("aria-label") ?? each.textContent)
    .slice(1);

const titles = () =>
  [...(main()?.querySelectorAll("h2") ?? [])].map(
    ({ textContent }) => textContent
  );

const cards = () =>
  [...(main()?.querySelectorAll("h3") ?? [])].map(
    ({ textContent }) => textContent
  );

const filters = () => [
  ...(main()?.querySelectorAll("nav[aria-label=Show] a") ?? []),
];

const search = async (typed: string) => {
  await step(() => {
    typeIn(document.querySelector("main [type=search]"), typed);
  });
  await settle();
};

const FLEET = [
  setUp("edge-7", { agents: ["claude"] }),
  setUp("edge-8", { apps: ["t3"] }),
];

describe("the Marketplace", () => {
  test.each(MARKET_SHOWS.map(({ key, label }) => [label, key] as const))(
    "shows %s at an address of its own, marked in one row of filters",
    async (_, key) => {
      const address =
        key === "all"
          ? hrefOf({ kind: "marketplace" })
          : hrefOf({ kind: "marketplace", show: key });

      await open(address, FLEET);

      expect(filters().map(({ textContent }) => textContent)).toHaveLength(
        MARKET_SHOWS.length
      );
      expect(
        filters().flatMap((link) =>
          link.hasAttribute("aria-current") ? [link.getAttribute("href")] : []
        )
      ).toEqual([address]);
      expect(cards().length).toBeGreaterThan(0);
    }
  );

  test("finds an entry by its words, and says once that nothing has them", async () => {
    await open("#/marketplace", FLEET);
    await search("postgres");
    expect(cards()).toEqual(["PostgreSQL"]);

    await search("no such thing");
    expect(cards()).toEqual([]);
    expect(said().split("no such thing")).toHaveLength(2);

    await search("");
    expect(cards().length).toBeGreaterThan(20);
  });
});

describe("Installed", () => {
  test("puts what needs a person first, each with the one act that mends it", async () => {
    places = [brokenPlace("1", "Slack said no.")];
    tokens = [ENDED];

    await open("#/marketplace/installed", [
      setUp(
        "edge-7",
        { agents: ["claude"] },
        {
          accounts: [account("claudeAgent_2", "Work", { signedIn: false })],
          copying: { off: [], unlisted: 0 },
        }
      ),
      setUp(
        "edge-8",
        { tools: ["go"] },
        { installed: { agents: [], tools: [] } }
      ),
      setUp("edge-9", { tools: ["node"] }),
    ]);

    expect(titles()).toEqual(["Needs you4", "Works1"]);
    expect(under("Needs you").map(acts)).toEqual([
      ["Sign in, Claude Code"],
      ["Replace address, Slack"],
      ["Replace, This hub, for your agents"],
      ["Try again, Go on edge-8"],
    ]);
    expect(under("Works").map(({ textContent }) => textContent)).toEqual([
      "Node.jsedge-9",
    ]);
  });

  test("says so while nothing is added, with a way to what there is", async () => {
    await open("#/marketplace/installed", [setUp("edge-7")]);

    expect(said()).toContain("Nothing is added yet.");
    expect(
      [...(main()?.querySelectorAll("a") ?? [])].at(-1)?.getAttribute("href")
    ).toBe("#/marketplace");
  });
});

const buttons = () =>
  [...(main()?.querySelectorAll("button") ?? [])].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent
  );

describe.each(["member", "viewer"] as const)("a %s", (role) => {
  test.each(ENTRY_IDS)(
    "reads the page of %s, and is offered nothing they may not do",
    async (id) => {
      await open(`#/marketplace/${id}`, FLEET, role);

      expect(main()?.querySelector("h1")?.textContent).toBe(entryName(id));
      expect(said()).toContain(
        ` takes the role of owner, and yours is ${role}.`
      );

      for (const act of [addTitle(id), "Install", "Remove", "More actions"]) {
        expect(buttons().filter((each) => each.startsWith(act))).toEqual([]);
      }
    }
  );

  test("reads where an entry is and where it is not, with no reason that is of no use to them", async () => {
    await open(
      "#/marketplace/claude",
      [...FLEET, setUp("away-1", {}, { state: "offline" })],
      role
    );

    expect(
      under("Your machines").map(({ textContent }) => textContent)
    ).toEqual(["edge-7Installed", "edge-8Not there", "away-1Not there"]);
  });
});

const waiting = () => [...(main()?.querySelectorAll("div.h-80") ?? [])];

test("a large picture that still waits keeps its place when the one before it is known", async () => {
  const { promise, resolve } = Promise.withResolvers<null>();

  places = [placeOf("1")];
  held = new Map([
    ["/api/agent-tokens", Promise.withResolvers<null>().promise],
    ["/api/notice-places", promise],
  ]);
  await open("#/marketplace", []);

  const [, second] = waiting();

  expect(second).toBeDefined();

  await step(() => {
    resolve(null);
  });
  await settle();

  expect(titles()).toContain("Cloudflare");
  expect(waiting()).toHaveLength(1);
  expect(waiting()[0]).toBe(second);
});

describe("an entry's page before the hub has said how it stands", () => {
  test.each([
    ["mcp", "/api/agent-tokens"],
    ["slack", "/api/notice-places"],
    ["webhook", "/api/settings"],
  ] as const)(
    "%s has nothing that %s could move once it answers",
    async (entry, path) => {
      const { promise, resolve } = Promise.withResolvers<null>();

      held = new Map([[path, promise]]);
      await open(hrefOf({ entry, kind: "marketplace" }), FLEET);

      expect(said()).toContain(entryName(entry));
      expect(titles()).toEqual([]);
      expect(main()?.querySelector("header button")).toBeNull();

      await step(() => {
        resolve(null);
      });
      await settle();

      expect(titles()).toContain("What you get");
      expect(main()?.querySelector("header button")?.textContent).toBe(
        addTitle(entry)
      );
    }
  );
});
