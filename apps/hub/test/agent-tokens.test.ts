import { describe, expect, test } from "bun:test";

import {
  agentNameIn,
  choicesFound,
  chosenText,
  deployChoices,
  requestAgentTokens,
  requestDeploys,
  requestMake,
  requestRemoval,
} from "@/lib/agent-tokens";
import type { AgentToken } from "@/lib/agent-tokens";

const WEB = { machine: "edge-7", project: "web" };
const API = { machine: "core-4", project: "api" };

const CODEX: AgentToken = { deploys: [WEB], id: "3", name: "Codex" };

const MADE = { ...CODEX, token: "devbox_made-up-token" };

const hub = (answer: Response) => {
  const asked: unknown[] = [];

  return {
    asked,
    request: async (url: string, init?: RequestInit) => {
      const { body: sent = null, method = "GET" } = init ?? {};

      asked.push([method, url, sent]);
      await Promise.resolve();

      return answer.clone();
    },
  };
};

const late = async () => {
  await Promise.resolve();
  throw new DOMException("late", "TimeoutError");
};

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
  test("reads the list, makes one, changes and removes one by id", async () => {
    const reading = hub(Response.json({ tokens: [CODEX] }));
    const making = hub(Response.json(MADE, { status: 201 }));
    const changing = hub(Response.json(CODEX));

    expect(await requestAgentTokens(reading.request)).toEqual({
      ok: true,
      value: [CODEX],
    });
    expect(await requestMake("Codex", [WEB], making.request)).toEqual({
      ok: true,
      value: MADE,
    });
    expect(await requestDeploys(CODEX, [], changing.request)).toMatchObject({
      ok: true,
    });
    expect(await requestRemoval(CODEX, changing.request)).toMatchObject({
      ok: true,
    });
    expect([...reading.asked, ...making.asked, ...changing.asked]).toEqual([
      ["GET", "/api/agent-tokens", null],
      [
        "POST",
        "/api/agent-tokens",
        '{"deploys":[{"machine":"edge-7","project":"web"}],"name":"Codex"}',
      ],
      ["PUT", "/api/agent-tokens/3", '{"deploys":[]}'],
      ["DELETE", "/api/agent-tokens/3", null],
    ]);
  });

  test("says why the hub refused in the hub's own words", async () => {
    const said = "This hub has a token named Codex already.";
    const { request } = hub(Response.json({ error: said }, { status: 409 }));

    expect(await requestMake("Codex", [], request)).toEqual({
      message: said,
      ok: false,
      signedOut: false,
    });
  });

  test("says what to do about a token that was made and never shown", async () => {
    const cut = hub(
      new Response('{"id":"3","token":"devbox_', { status: 201 })
    );

    const outcomes = await Promise.all([
      requestMake("Codex", [], late),
      requestMake("Codex", [], cut.request),
    ]);

    for (const outcome of outcomes) {
      const answer = JSON.stringify(outcome);

      expect(outcome.ok).toBe(false);
      expect(answer).toContain(
        "If the list shows it, remove it and make another"
      );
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
    expect(chosenText(0)).toBe("With no project, it only reads.");
    expect(chosenText(1)).toBe("1 project chosen.");
    expect(chosenText(2)).toBe("2 projects chosen.");
    expect(chosenText(50)).toContain("the most a token can have");
  });
});
