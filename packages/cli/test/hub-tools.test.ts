import { describe, expect, test } from "bun:test";

import { choicesOf } from "@devbox/daemon/apply.ts";
import { AGENT_IDS } from "@devbox/machine/agent-list.ts";
import { APP_IDS } from "@devbox/machine/app-list.ts";
import { newNonce, signRequest } from "@devbox/machine/signed.ts";
import { MAX_OTHER_TOOLS_CHARS } from "@devbox/machine/tool-id.ts";
import { TOOL_IDS } from "@devbox/machine/tool-list.ts";
import { Result } from "effect";
import type { Schema } from "effect";

import {
  fieldsFor,
  MAX_APPLY_BYTES,
  MAX_SKILLS_CHARS,
} from "../src/hub/act.ts";
import { SIGNED_IN } from "./support/callers.ts";
import { machineOver, workerOver } from "./support/devboxd.ts";
import { KNOWN_MACHINE, TAKES_ANY } from "./support/hubs.ts";
import { dashedHubKey } from "./support/keys.ts";
import { NOT_NAMES, TAKEN_ELSEWHERE } from "./support/not-tools.ts";
import { asked, SETUP_HUBS, setupHub } from "./support/setup-hub.ts";

const NEW = { name: "edge-7", chosen: TAKES_ANY } as const;
const { anyTool: _, ...SAYS_NOTHING_OF_IT } = TAKES_ANY;

const OLD = [
  { name: "edge-7", chosen: SAYS_NOTHING_OF_IT },
  { name: "edge-7", chosen: { ...TAKES_ANY, anyTool: false } },
  { name: "edge-7", chosen: null },
] as const;

const LISTS = { agents: ["claude"], apps: [], skills: [] } as const;

const BODIES = {
  apply: LISTS,
  copy: { ...LISTS, accounts: [] },
  install: {
    ...LISTS,
    name: "edge-8",
    user: "root",
    host: "edge-8.example.com",
    port: 22,
    jump: null,
  },
} as const;

type Doing = keyof typeof BODIES;

const DOINGS = ["apply", "copy", "install"] as const satisfies readonly Doing[];

const fieldsOf = (
  what: Doing,
  tools: readonly string[],
  machine: Parameters<typeof fieldsFor>[2] = NEW,
  more: Readonly<Record<string, Schema.Json>> = {}
) =>
  Result.match(
    fieldsFor(
      what,
      {
        body: JSON.stringify({ ...BODIES[what], tools, ...more }),
        caller: SIGNED_IN,
        url: `/api/machines/edge-7/${what}`,
      },
      machine
    ),
    {
      onFailure: ({ body, status }) => ({
        status,
        says: String(body),
        fields: null,
      }),
      onSuccess: (fields) => ({ status: 200, says: "", fields }),
    }
  );

describe.each(DOINGS)("the tools of an %s", (what) => {
  test("may be any name mise has, each once, for a machine that takes any", () => {
    expect(fieldsOf(what, ["ripgrep", "node", "ripgrep"])).toMatchObject({
      status: 200,
      fields: { tools: "ripgrep,node" },
    });
  });

  test("are devbox's own for a machine that does not say it takes any", () => {
    for (const machine of OLD) {
      const refused = fieldsOf(what, ["node", "ripgrep"], machine);
      expect(refused.status).toBe(409);
      expect(refused.says).toContain(
        "The devbox on edge-7 is too old to take ripgrep, so nothing was done. Update devbox on edge-7, then try again."
      );
      expect(fieldsOf(what, TOOL_IDS, machine)).toMatchObject({ status: 200 });
    }
  });

  test.each(NOT_NAMES)("are refused with %p among them", (word) => {
    for (const machine of [NEW, ...OLD]) {
      expect(fieldsOf(what, ["node", word], machine).status).toBe(400);
    }
  });

  test.each(TAKEN_ELSEWHERE)(
    "are refused with %s, and it says %s",
    (id, says) => {
      const refused = fieldsOf(what, [id]);
      expect(refused.status).toBe(400);
      expect(refused.says).toContain(says);
    }
  );

  test("have a bound", () => {
    const many = Array.from({ length: 200 }, (__, i) => `tool-${1000 + i}`);
    expect(fieldsOf(what, many).says).toContain("Name fewer tools");
    expect(fieldsOf(what, many.slice(0, 100)).status).toBe(200);
  });
});

const FULL_TOOLS = Array.from(
  { length: Math.floor((MAX_OTHER_TOOLS_CHARS + 1) / 10) },
  (__, i) => `tool-${1000 + i}`
);

const FULL_SKILLS = Array.from(
  { length: Math.floor((MAX_SKILLS_CHARS + 1) / 33) },
  (__, i) => `acme/agent-skills@writing-gui-${10 + i}`
);

const FULL = {
  agents: AGENT_IDS,
  apps: APP_IDS,
  skills: FULL_SKILLS,
  anyTool: true,
};

test("an apply with every list full fits what a machine reads", () => {
  const { fields } = fieldsOf("apply", [...TOOL_IDS, ...FULL_TOOLS], NEW, FULL);

  if (fields === null) {
    throw new Error("the hub refused it");
  }

  const { body } = signRequest(
    dashedHubKey(),
    new Date(),
    newNonce(),
    "apply",
    fields
  );

  expect(Buffer.byteLength(body)).toBeLessThanOrEqual(MAX_APPLY_BYTES);
  expect(Result.isSuccess(choicesOf(fields))).toBe(true);
});

test("an install that would not fit is refused in words, and one that is taken fits with a join code", () => {
  const hop = `${"u".repeat(32)}@${"b".repeat(200)}:65535`;
  const { anyTool: __, ...lists } = FULL;

  const sizes = [0, 1, 2, 3, 4].map((hops) => {
    const { fields, says } = fieldsOf(
      "install",
      [...TOOL_IDS, ...FULL_TOOLS],
      NEW,
      {
        ...lists,
        jump:
          hops === 0 ? null : Array.from({ length: hops }, () => hop).join(","),
      }
    );

    return fields === null
      ? says
      : Buffer.byteLength(
          signRequest(dashedHubKey(), new Date(), newNonce(), "install", {
            ...fields,
            join: "j".repeat(128),
          }).body
        );
  });

  expect(sizes[0]).toBeLessThanOrEqual(MAX_APPLY_BYTES);
  const says = sizes[4] ?? "";
  expect(says).toContain("Choose fewer tools or skills now");

  expect(
    sizes.filter((size) => size !== says && Number(size) > MAX_APPLY_BYTES)
  ).toEqual([]);
});

test("only a page that shows every tool a machine has says so, and only a machine that takes any is told", () => {
  expect(fieldsOf("apply", ["jq"]).fields?.anyTool).toBeUndefined();
  expect(
    fieldsOf("apply", ["jq"], NEW, { anyTool: true }).fields?.anyTool
  ).toBe("yes");

  for (const machine of OLD) {
    expect(
      fieldsOf("apply", ["go"], machine, { anyTool: true }).fields?.anyTool
    ).toBeUndefined();
  }
});

describe.each([
  ["the hub on Cloudflare", workerOver],
  ["devbox hub", machineOver],
] as const)("%s", (__, over) => {
  test("signs nothing for an older machine that a page asks to take such a tool", async () => {
    const old = over({ chosen: SAYS_NOTHING_OF_IT });
    const body = JSON.stringify({ ...LISTS, tools: ["ripgrep"] });
    const url = `/api/machines/${KNOWN_MACHINE}/apply`;
    const refused = await old.ask("POST", url, { body });
    expect(refused.status).toBe(409);
    expect(old.asked).toEqual([]);

    const now = over({ chosen: TAKES_ANY });
    await now.ask("POST", url, { body });
    expect(now.asked).toMatchObject([{ do: "apply", tools: "ripgrep" }]);
  });
});

describe.each(SETUP_HUBS)("a setup on %s", (__, over, sealer) => {
  test("holds a tool outside devbox's own list, by its name", async () => {
    const { listOf, make, one } = setupHub(over, sealer);
    const id = await make({ things: [asked("tool", "ripgrep")] });
    expect(Object.fromEntries(await listOf(id))).toEqual({ ripgrep: "in" });
    const { things } = await one(id);
    expect(things).toMatchObject([
      { kind: "tool", id: "ripgrep", name: "ripgrep" },
    ]);
  });

  test("refuses what is no name of a tool, new and by a change", async () => {
    const { added, edited, make } = setupHub(over, sealer);
    const id = await make({});

    const words = [...NOT_NAMES, ...TAKEN_ELSEWHERE.map(([word]) => word)];

    const statuses = await Promise.all(
      words.flatMap((word) => [
        added({ things: [asked("tool", word)] }),
        edited(id, { add: [asked("tool", word)] }),
        edited(id, {
          keep: [
            { ...asked("tool", word), machine: KNOWN_MACHINE, want: "has" },
          ],
        }),
      ])
    );

    expect(
      statuses.filter((status) => status !== 400 && status !== 422)
    ).toEqual([]);
  });
});
