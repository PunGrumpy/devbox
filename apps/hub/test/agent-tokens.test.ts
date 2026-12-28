import { describe, expect, test } from "bun:test";

import {
  agentNameIn,
  choicesFound,
  chosenText,
  deployChoices,
  endText,
  limited,
  machineChoices,
  machineToggled,
  madeText,
  requestAgentTokens,
  requestLimits,
  requestMake,
  requestRemoval,
  requestReplacement,
  usedText,
} from "@/lib/agent-tokens";
import type { AgentToken } from "@/lib/agent-tokens";

import { hub, late } from "./support/asks";

const WEB = { machine: "edge-7", project: "web" };
const API = { machine: "core-4", project: "api" };

const CODEX: AgentToken = {
  deploys: [WEB],
  ended: false,
  endsAt: "2027-03-02T12:00:00.000Z",
  id: "3",
  machines: ["edge-7"],
  madeAt: "2026-12-02T12:00:00.000Z",
  madeBy: "octocat",
  name: "Codex",
  usedAt: null,
};

const READS_ALL = { deploys: [], machines: "all" } as const;

const MADE = { ...CODEX, token: "devbox_made-up-token" };

const cut = (status: number) =>
  hub(new Response('{"id":"3","token":"devbox_', { status })).request;

const counted = (count: number) =>
  chosenText({
    deploys: Array.from({ length: count }, () => WEB),
    machines: "all",
  });

describe("a name for an agent's token", () => {
  test("is what the hub takes, with spaces around it left out", () => {
    expect(agentNameIn(" Codex on edge-7 ")).toBe("Codex on edge-7");
    expect(agentNameIn("x")).toBe("x");
    expect(agentNameIn("a".repeat(40))).toBe("a".repeat(40));

    for (const typed of ["", " ", "a".repeat(41), "-codex", "codex.", "โค้ด"]) {
      expect(agentNameIn(typed)).toBeNull();
    }
  });
});

describe("what the page asks the hub about agents' tokens", () => {
  test("reads the list, makes one, and changes, replaces and removes one by id", async () => {
    const reading = hub(Response.json({ tokens: [CODEX] }));
    const making = hub(Response.json(MADE, { status: 201 }));
    const changing = hub(Response.json(CODEX));
    const replacing = hub(Response.json(MADE));

    expect(await requestAgentTokens(reading.request)).toEqual({
      ok: true,
      value: [CODEX],
    });
    expect(await requestMake("Codex", CODEX, "none", making.request)).toEqual({
      ok: true,
      value: MADE,
    });
    expect(
      await requestLimits(CODEX, READS_ALL, changing.request)
    ).toMatchObject({ ok: true });
    expect(await requestReplacement(CODEX, "365", replacing.request)).toEqual({
      ok: true,
      value: MADE,
    });
    expect(await requestRemoval(CODEX, changing.request)).toMatchObject({
      ok: true,
    });
    expect([
      ...reading.asked,
      ...making.asked,
      ...changing.asked,
      ...replacing.asked,
    ]).toEqual([
      ["GET", "/api/agent-tokens", null],
      [
        "POST",
        "/api/agent-tokens",
        '{"days":null,"deploys":[{"machine":"edge-7","project":"web"}],"machines":["edge-7"],"name":"Codex"}',
      ],
      ["PUT", "/api/agent-tokens/3", '{"deploys":[],"machines":"all"}'],
      ["DELETE", "/api/agent-tokens/3", null],
      ["POST", "/api/agent-tokens/3/replace", '{"days":365}'],
    ]);
  });

  test("says why the hub refused in the hub's own words", async () => {
    const said = "This hub has a token named Codex already.";
    const { request } = hub(Response.json({ error: said }, { status: 409 }));

    expect(await requestMake("Codex", READS_ALL, "90", request)).toEqual({
      message: said,
      ok: false,
      signedOut: false,
    });
  });

  test("says what to do about a token that was made and never shown", async () => {
    const outcomes = await Promise.all([
      requestMake("Codex", READS_ALL, "90", late),
      requestMake("Codex", READS_ALL, "90", cut(201)),
      requestReplacement(CODEX, "90", late),
      requestReplacement(CODEX, "90", cut(200)),
    ]);

    for (const outcome of outcomes) {
      const answer = JSON.stringify(outcome);

      expect(outcome.ok).toBe(false);
      expect(answer).toMatch(/Replace it (?:to get one|again)/u);
      expect(answer).not.toContain("devbox_");
    }
  });
});

const said = (
  had: AgentToken["deploys"],
  from: Parameters<typeof deployChoices>[1]
) =>
  deployChoices(had, from).map(
    ({ isGone, key }) => `${key}${isGone ? " gone" : ""}`
  );

describe("the projects a token may be let deploy", () => {
  const projects = [
    { machine: "edge-7", name: "web" },
    { machine: "edge-7", name: "blog" },
    { machine: "core-4", name: "api" },
  ];

  test("are what it had, the gone ones first, then the rest by name", () => {
    expect(
      said([WEB, { machine: "edge-7", project: "old" }], projects)
    ).toEqual(["edge-7/old gone", "edge-7/web", "core-4/api", "edge-7/blog"]);
  });

  test("count none as gone while the hub has not said which it has", () => {
    expect(said([WEB], null)).toEqual(["edge-7/web"]);
  });

  test("know a machine by its name in any case, as the hub does", () => {
    expect(said([{ machine: "EDGE-7", project: "web" }], projects)).toEqual([
      "edge-7/web",
      "core-4/api",
      "edge-7/blog",
    ]);
  });

  test("are found by words of the project and its machine", () => {
    const choices = deployChoices([], projects);

    expect(choicesFound(choices, " EDGE we")).toMatchObject([WEB]);
    expect(choicesFound(choices, "core")).toMatchObject([API]);
    expect(choicesFound(choices, "")).toHaveLength(3);
  });

  test("are counted in words", () => {
    expect(counted(0)).toBe("With no project, it only reads.");
    expect(counted(1)).toBe("1 project chosen.");
    expect(counted(2)).toBe("2 projects chosen.");
    expect(counted(50)).toContain("the most a token can have");
    expect(chosenText({ deploys: [], machines: [] })).toBe(
      "Choose a machine for it to read."
    );
  });
});

describe("the machines a token may read", () => {
  test("are what it had, the gone ones first, then the hub's, in any case", () => {
    const hubs = [{ name: "edge-7" }, { name: "core-4" }];

    expect(machineChoices(["EDGE-7", "old-box"], hubs)).toEqual([
      { isGone: true, name: "old-box" },
      { isGone: false, name: "edge-7" },
      { isGone: false, name: "core-4" },
    ]);
    expect(machineChoices(["old-box"], null)).toEqual([
      { isGone: false, name: "old-box" },
    ]);
    expect(machineChoices("all", hubs)).toHaveLength(2);
  });

  test("go from all of them to the one picked, and never back to all by themselves", () => {
    expect(machineToggled("all", "edge-7")).toEqual(["edge-7"]);
    expect(machineToggled(["edge-7"], "core-4")).toEqual(["edge-7", "core-4"]);
    expect(machineToggled(["EDGE-7", "core-4"], "edge-7")).toEqual(["core-4"]);
    expect(machineToggled(["edge-7"], "edge-7")).toEqual([]);
  });

  test("take the projects on a machine with them when it goes", () => {
    const deploys = [WEB, API];

    expect(limited({ deploys, machines: ["EDGE-7"] }).deploys).toEqual([WEB]);
    expect(limited({ deploys, machines: "all" }).deploys).toEqual(deploys);
  });
});

describe("what the page says of a token", () => {
  const now = Date.parse("2026-12-10T12:30:00.000Z");

  test("says who made it and when, or that nobody knows", () => {
    expect(madeText(CODEX)).toBe("Made by octocat on Dec 2, 2026.");
    expect(madeText({ ...CODEX, madeAt: null, madeBy: null })).toBe(
      "Its maker is not known."
    );
  });

  test("says when it ends, and that it has ended", () => {
    expect(endText(CODEX)).toBe("It ends on Mar 2, 2027.");
    expect(endText({ ...CODEX, ended: true })).toBe(
      "It ended on Mar 2, 2027 and opens nothing."
    );
    expect(endText({ ...CODEX, endsAt: null })).toBe("It has no end date.");
  });

  test("says when it was last used, to the hour", () => {
    const usedAt = (at: string) => usedText({ ...CODEX, usedAt: at }, now);

    expect(usedText(CODEX, now)).toBe("No use seen yet.");
    expect(usedAt("2026-12-10T12:00:00.000Z")).toBe("Used within the hour.");
    expect(usedAt("2026-12-10T09:00:00.000Z")).toBe("Last used about 4h ago.");
    expect(usedAt("2026-12-10T13:00:00.000Z")).toBe("Used within the hour.");
  });
});
