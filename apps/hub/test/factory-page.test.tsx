import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Factory } from "@/components/factory";
import { AllSaid } from "@/components/factory-bar";
import { factoryPart } from "@/components/factory-part";
import { Nav } from "@/components/sidebar";
import type { AgentStatus } from "@/lib/agents";
import type { Machine } from "@/lib/machines";
import type { Station } from "@/lib/stations";

import { namedAccounts, otherAccounts, otherThreads } from "../dev/t3-work";
import { crowdOn, factsOf, taskOn } from "./support/facts";
import { machine } from "./support/machine";
import { elementsOf, textOf } from "./support/markup";
import { atWork, other, READ_AT, thread } from "./support/work";

await factoryPart.ask();

const NOW = Date.parse(READ_AT);

interface Address {
  readonly at?: Station;
  readonly machine?: string;
  readonly status?: AgentStatus;
}

const page = (machines: readonly Machine[], address: Address = {}) =>
  renderToStaticMarkup(
    <Factory
      machines={machines}
      now={NOW}
      readAt={READ_AT}
      route={{ kind: "agents", machine: null, ...address }}
    />
  );

const partOf = (html: string, start: string, end: string) => {
  const from = html.indexOf(start);

  return from === -1 ? "" : html.slice(from, html.indexOf(end, from));
};

const cardOf = (html: string) => partOf(html, "<article", "</article>");

const titlesOf = (html: string) =>
  elementsOf(html, ".factory-title").map(({ text }) => text);

const inside = (element: string) => element.slice(element.indexOf(">") + 1);

const rowOf = (html: string, title: string) =>
  html
    .split('<li class="factory-row"')
    .slice(1)
    .map((row) => inside(row.split("</li>")[0] ?? ""))
    .find((row) => textOf(row).includes(title)) ?? "";

const TEAM = [
  atWork(
    "edge-1",
    [
      thread("1", {
        status: "waiting",
        title: "Pick a name",
        updatedAt: "2026-12-02T08:00:00Z",
      }),
      thread("2", { title: "Sort the logs" }),
      thread("3", { parent: "2", title: "Read the logs" }),
      thread("4", {
        pullRequest: { number: 7, state: "open" },
        status: "idle",
        title: "Add a retry",
      }),
      thread("5", {
        pullRequest: { number: 6, state: "merged" },
        status: "idle",
        title: "Drop the old job",
      }),
    ],
    [
      other("a", { status: "waiting", title: "Round the totals" }),
      other("b", { app: "tmux", status: "unknown", title: null }),
    ]
  ),
  atWork("edge-2", [
    thread("1", { status: "failed", title: "Move the queue" }),
    thread("2", { status: "idle", title: "Read the notes" }),
  ]),
];

describe("the card on the Factory page", () => {
  test("holds the one that waited longest, and opens its thread in T3 Code", () => {
    const card = cardOf(page(TEAM));

    expect(textOf(card)).toContain("Waiting for you");
    expect(textOf(card)).toContain("Pick a name");
    expect(textOf(card)).toContain(
      "What it asks stays on its machine, so you read it there."
    );
    expect(elementsOf(card, "a")).toHaveLength(1);
    expect(card).toContain('href="https://app.t3.codes/threads/env-edge-1/1"');
    expect(textOf(card)).toContain("Answer in T3 Code");
  });

  test("says where an agent in herdr is, and leads to its machine", () => {
    const card = cardOf(
      page([atWork("edge-1", [], [other("a", { status: "waiting" })])])
    );

    expect(textOf(card)).toContain(
      "Answer it in herdr on edge-1, workspace Checkout."
    );
    expect(
      elementsOf(card, "a, button").map(({ attributes, text }) => [
        text,
        attributes.get("href"),
      ])
    ).toEqual([["See the machine", "#/machines/edge-1"]]);
  });

  test("says that nothing needs a person, and how many agents work", () => {
    const quiet = [atWork("edge-1", [thread("1"), thread("2")])];
    const text = textOf(page(quiet));

    expect(text).toContain("Nothing needs you.");
    expect(text).toContain("2 agents are at work.");
    expect(cardOf(page(quiet))).toBe("");
  });

  test("stays the same whatever status the address shows, and is not there at a place", () => {
    const card = cardOf(page(TEAM));

    expect(cardOf(page(TEAM, { status: "idle" }))).toBe(card);
    expect(cardOf(page(TEAM, { machine: "edge-2" }))).toBe("");
    expect(cardOf(page(TEAM, { at: "merged" }))).toBe("");
  });
});

const threads = (count: number, status: "idle" | "waiting") =>
  Array.from({ length: count }, (_, at) =>
    thread(`${status}-${at}`, { status, title: `Work ${at}` })
  );

describe("the list on the Factory page", () => {
  test("has what needs a person first, then what is worked at, in a pull request, at rest, and merged last", () => {
    expect(titlesOf(page(TEAM))).toEqual([
      "Pick a name",
      "Round the totals",
      "Move the queue",
      "Sort the logs",
      "Add a retry",
      "Read the notes",
      "Claude Code",
      "Drop the old job",
    ]);
  });

  test("a row says its state, its agent and its place in words, and opens its thread from a link of its own", () => {
    const row = rowOf(page(TEAM), "Add a retry");

    expect(textOf(row)).toBe(
      "Add a retry, Pull request, An agent in T3 Code, devbox on edge-1, pull request #7 open, changed 1h ago"
    );
    expect(
      elementsOf(row, "a").map(({ attributes }) => [
        attributes.get("aria-label"),
        attributes.get("href"),
      ])
    ).toEqual([
      [
        "Open Add a retry in T3 Code",
        "https://app.t3.codes/threads/env-edge-1/4",
      ],
    ]);
  });

  test("a row names the account an agent runs on", () => {
    const html = page([
      atWork("edge-1", [], [other("a", { account: "nights", title: "Sort" })]),
    ]);

    expect(textOf(rowOf(html, "Sort"))).toContain(
      "on edge-1, account nights, changed"
    );
  });

  test("a row of an agent with no address has no link", () => {
    expect(elementsOf(rowOf(page(TEAM), "Round the totals"), "a")).toEqual([]);
  });

  test("folds a helper into the thread that started it, and names it once it is shown on its own", () => {
    const html = page(TEAM);

    expect(titlesOf(html)).not.toContain("Read the logs");
    expect(textOf(rowOf(html, "Sort the logs"))).toContain("1 helper");
  });

  test("an address of a station, a status or a machine shows that part, with a way back to all of it", () => {
    const shown = (address: Address) => titlesOf(page(TEAM, address));

    expect(shown({ at: "pull-request" })).toEqual(["Add a retry"]);
    expect(shown({ at: "merged" })).toEqual(["Drop the old job"]);
    expect(shown({ status: "idle" })).toEqual([
      "Add a retry",
      "Read the notes",
      "Drop the old job",
    ]);
    expect(shown({ machine: "edge-2" })).toEqual([
      "Move the queue",
      "Read the notes",
    ]);
    expect(
      elementsOf(page(TEAM, { status: "idle" }), ".factory-chips a").map(
        ({ attributes }) => attributes.get("href")
      )
    ).toEqual(["#/agents"]);
  });

  test("says so when the part an address shows is empty", () => {
    expect(
      textOf(page(TEAM, { machine: "edge-2", status: "blocked" }))
    ).toContain("No agent is waiting for you.");
    expect(textOf(page(TEAM, { at: "board" }))).toContain(
      "Nothing is on a Board."
    );
  });

  test("names a machine the hub does not know, and shows every machine", () => {
    const html = page(TEAM, { machine: "edge-99" });

    expect(textOf(html)).toContain(
      "The hub knows no machine called “edge-99”, so this shows every machine."
    );
    expect(titlesOf(html)).toHaveLength(8);
  });

  test("shows the first 14 rows of a long list, and all that need a person however many they are", () => {
    const rows = (waiting: number) =>
      titlesOf(
        page([
          atWork("edge-1", [
            ...threads(waiting, "waiting"),
            ...threads(20, "idle"),
          ]),
        ])
      ).length;

    expect(rows(3)).toBe(14);
    expect(rows(17)).toBe(17);
    expect(textOf(page([atWork("edge-1", threads(20, "idle"))]))).toContain(
      "Show all 20"
    );
  });

  test("says how many agents a machine left out, and which machines show none and why", () => {
    const html = page([
      atWork("edge-1", [thread("1")], [], {
        otherAgents: { agents: [], more: 4 },
      }),
      machine("edge-3", { state: "offline" }),
      machine("edge-6", { installed: { agents: ["claude"], tools: null } }),
    ]);

    const silent = textOf(partOf(html, "<details", "</details>"));

    expect(textOf(html)).toContain("Not listed here: 4 on edge-1.");
    expect(silent).toContain("No agents from edge-3 and edge-6");
    expect(silent).toContain(
      "edge-3 is offline, and the hub has no agents for a machine it cannot reach."
    );
    expect(silent).toContain("an older devbox that does not say");
  });
});

const barOf = (html: string) =>
  elementsOf(html, ".list-bar").map(({ text }) => text);

const barLinks = (html: string) =>
  elementsOf(html, ".list-bar a").map(({ attributes }) =>
    attributes.get("href")
  );

describe("the bar over the Factory page", () => {
  test("says how many agents there are and on how many machines", () => {
    expect(barOf(page(TEAM))[0]).toStartWith("9 agents on 2 machines");
    expect(barOf(page([atWork("edge-1", [thread("1")])]))[0]).toStartWith(
      "1 agent on 1 machine"
    );
    expect(barOf(page([machine("edge-1")]))[0]).toStartWith("No agents");
  });

  test("counts the tasks apart from the agents, so that both are what the list counts", () => {
    const { pieces } = factsOf(crowdOn(2, 6), [
      taskOn("edge-1", "1"),
      taskOn("edge-1", "2"),
    ]);

    expect(pieces).toHaveLength(8);
    expect(renderToStaticMarkup(<AllSaid pieces={pieces} />)).toContain(
      "6 agents, 2 tasks<span"
    );
    expect(renderToStaticMarkup(<AllSaid pieces={[]} />)).toBe("No agents");
  });

  test("names a place and what is there, with the way back and the places beside it, round the floor", () => {
    const html = page(TEAM, { machine: "edge-2" });

    expect(barOf(html)[0]).toStartWith("Floor2 agents, 1 needs you2 / 4");
    expect(barLinks(html)).toEqual([
      "#/agents",
      "#/agents?machine=edge-1",
      "#/agents?at=pull-request",
    ]);
    expect(barLinks(page(TEAM, { at: "merged" })).slice(1)).toEqual([
      "#/agents?at=pull-request",
      "#/agents?machine=edge-1",
    ]);
  });

  test("counts at a place what the list has there", () => {
    const html = page(TEAM, { machine: "edge-1" });

    expect(barOf(html)[0]).toStartWith("Floor7 agents, 2 need you1 / 4");
    expect(titlesOf(html)).toHaveLength(6);
  });
});

describe("the accounts on the Factory page", () => {
  const cloud = atWork("cloud-2", [], [], {
    accounts: otherAccounts(NOW),
    t3Work: { ...otherThreads(NOW), more: 0, unread: null },
  });

  const box = machine("box-1", { accounts: namedAccounts(NOW) });

  test("stand below the work, those of the machine the address names, and not at a place", () => {
    const html = page([box, cloud]);
    const one = page([box, cloud], { machine: "cloud-2", status: "idle" });

    expect(page([box, cloud], { machine: "cloud-2" })).not.toContain(
      "Accounts</h2>"
    );

    expect(html.indexOf("Accounts</h2>")).toBeGreaterThan(
      html.lastIndexOf('class="factory-row"')
    );
    expect(textOf(html)).toContain("Show all 15");
    expect(textOf(one)).not.toContain("Show all");
  });

  test("show one that both machines are signed in to once, with what the newest reading leaves", () => {
    const one = page([box, cloud], { machine: "cloud-2", status: "idle" });

    expect(textOf(one)).toContain("On box-1 and cloud-2");
    expect(textOf(one).match(/On cloud-2/gu)).toHaveLength(3);
  });

  test("are there though no agent is", () => {
    expect(page([box])).toContain("Accounts</h2>");
  });
});

const nav = (machines: readonly Machine[]) =>
  renderToStaticMarkup(
    <Nav machines={machines} route={{ kind: "overview" }} />
  );

const factoryLink = (html: string) => {
  const start = html.lastIndexOf("<a ", html.indexOf('href="#/agents"'));

  return textOf(html.slice(start, html.indexOf("</a>", start)));
};

describe("the sidebar's Factory link", () => {
  test("counts what the card has to bring up, and nothing where that is nothing", () => {
    expect(factoryLink(nav(TEAM))).toBe("Factory3 waiting");
    expect(textOf(page(TEAM))).toContain("1 of 3");
    expect(factoryLink(nav([atWork("edge-1", [thread("1")])]))).toBe("Factory");
  });

  test("counts nothing from an offline machine", () => {
    const [first] = TEAM;

    expect(
      factoryLink(
        nav([
          atWork("edge-1", [thread("1", { status: "waiting" })], [], {
            state: "offline",
          }),
        ])
      )
    ).toBe("Factory");
    expect(first?.state).toBe("online");
  });

  test("is the current page on the Factory page, whatever part of it shows", () => {
    const html = renderToStaticMarkup(
      <Nav
        machines={[]}
        route={{ at: "merged", kind: "agents", machine: "edge-7" }}
      />
    );

    expect(html).toMatch(/aria-current="page"[^>]*href="#\/agents"/u);
  });
});
