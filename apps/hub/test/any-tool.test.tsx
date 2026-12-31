import { afterEach, describe, expect, test } from "bun:test";

import { hasPart } from "@/components/has-part";
import { fleetOf } from "@/lib/add-fleet";
import { setupCopy } from "@/lib/copy-setup";
import { driftOf, lackingWords } from "@/lib/drift";
import { specLike } from "@/lib/like";
import { snapshotSchema } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { toggled, toolName } from "@/lib/recipe";
import { applyRequestOf, chosenSpec } from "@/lib/setup";
import { linkingOf } from "@/lib/setups-link";
import { viewOf } from "@/lib/setups-view";

import { item, setupOf } from "../../../packages/cli/test/support/setups";
import { button, press, question, agree } from "./support/buttons";
import { setUp } from "./support/copying";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { settledStep } from "./support/step";
import { toolOf } from "./support/tools";

// WARNING: only the first page of a file would show it on its way.
await hasPart.ask();

const CADDY = toolOf("caddy");
const NODE = toolOf("node");
const RIPGREP = toolOf("ripgrep");

const LISTS = { agents: [], apps: [], skills: [] };

const has = (over: Partial<Machine> = {}) =>
  machine("edge-7", {
    chosen: { ...LISTS, anyTool: true, tools: [NODE, RIPGREP] },
    installed: { agents: [], tools: [NODE, CADDY, RIPGREP] },
    runs: [],
    ...over,
  });

interface Said {
  readonly agents: readonly string[];
  readonly anyTool?: boolean;
  readonly tools: readonly (number | string)[];
}

const read = (said: Record<"chosen" | "installed", Said>) =>
  snapshotSchema.parse({
    generatedAt: "2026-12-02T02:49:48Z",
    history: {
      sampleSeconds: 60,
      startedAt: "2026-12-01T02:50:00Z",
      states: {},
    },
    latest: { t3: null },
    machines: [{ ...machine("edge-7"), ...said }],
    tailscale: true,
  }).machines[0];

let sent: unknown[] = [];

const { show } = livePage(1280, 900, async (path, { body }) => {
  if (path !== "/api/machines/edge-7/apply") {
    return null;
  }

  sent.push(JSON.parse(body));

  return await Promise.resolve({
    body: JSON.stringify({ run: "20261202T102001000Z-new000" }),
    status: 202,
  });
});

afterEach(() => {
  sent = [];
});

const panel = () =>
  [...document.querySelectorAll("section")].find(
    (each) => each.querySelector("h2")?.textContent === "What edge-7 has"
  );

const openTools = async () => {
  await settledStep(() => {
    [...(panel()?.querySelectorAll("button[aria-expanded]") ?? [])]
      .find(({ textContent }) => textContent?.startsWith("Tools"))
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
};

describe("a tool outside devbox's own list, on the hub's page", () => {
  test("is read by any name mise may have, and no other word is", () => {
    const tools = ["ripgrep", "7zip", "a.b_c-d", "npm:x", "a b", "-x", "@a", 7];

    const seen = read({
      chosen: { ...LISTS, anyTool: true, tools },
      installed: { agents: [], tools },
    });

    expect<readonly string[] | undefined>(seen?.chosen?.tools).toEqual([
      "ripgrep",
      "7zip",
      "a.b_c-d",
    ]);
    expect<readonly string[] | null | undefined>(
      seen?.installed?.tools
    ).toEqual(["ripgrep", "7zip", "a.b_c-d"]);
    expect(seen?.chosen?.anyTool).toBe(true);
  });

  test("stays where another one is ticked or unticked, after devbox's own", () => {
    const spec = { ...LISTS, tools: [RIPGREP, NODE] };

    const without = toggled(spec, { id: NODE, kind: "tools" });
    const more = toggled(spec, { id: CADDY, kind: "tools" });

    expect(without.tools).toEqual([RIPGREP]);
    expect(more.tools).toEqual([NODE, CADDY, RIPGREP]);
    expect<readonly string[]>(more.tools.map(toolName)).toEqual([
      "Node.js",
      "caddy",
      "ripgrep",
    ]);
  });

  test("goes back in a change, and a machine that takes any is told that the list is whole", () => {
    const spec = { ...LISTS, tools: [NODE, RIPGREP] };

    expect(applyRequestOf(has(), spec)).toEqual({ ...spec, anyTool: true });
    expect(chosenSpec(has())).toEqual(spec);

    const older = has({ chosen: { ...LISTS, tools: [NODE] } });

    expect(applyRequestOf(older, spec)).toEqual(spec);
  });

  test("is missing where the machine chose it and has it not", () => {
    const lacks = has({ installed: { agents: [], tools: [NODE] } });
    const drift = driftOf(lacks);

    expect(drift?.missing.tools).toEqual([RIPGREP]);
    expect(drift === null ? null : lackingWords(lacks, drift)).toBe(
      "edge-7 chose ripgrep but does not have it."
    );
  });

  test("shows on the Users tab by its name and a letter, and only devbox's can be taken off", async () => {
    await show("#/machines/edge-7/users", [has()]);
    await openTools();

    const rows = [
      ...(panel()?.querySelectorAll('ul[aria-label="Tools"] > li') ?? []),
    ];

    expect(rows.map(({ textContent }) => textContent)).toEqual([
      "Node.js",
      "caddynot by devbox",
      "ripgrep",
    ]);
    expect(
      rows.map(
        (row) =>
          row.querySelector<HTMLElement>("[data-monogram]")?.dataset.monogram
      )
    ).toEqual([undefined, "C", "R"]);
    expect(button("More actions for caddy")).toBeUndefined();

    await press("More actions for ripgrep");
    await settledStep(() => {
      [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
        .find(({ textContent }) => textContent === "Take it off…")
        ?.click();
    });
    await settledStep();

    expect(question()?.textContent).toContain("Take ripgrep off edge-7?");

    await agree();

    expect(sent).toEqual([{ ...LISTS, anyTool: true, tools: ["node"] }]);
  });
});

describe("no page puts such a tool on another machine yet", () => {
  const laptop = setUp("laptop", { tools: ["node", "ripgrep"].map(toolOf) });
  const studio = setUp("studio", { tools: [NODE] });
  const both = ["laptop", "studio"];

  test("not Add", () => {
    expect(
      fleetOf([laptop], new Map()).things.map((each) => each.thing.id)
    ).toEqual(["node"]);
  });

  test("not New machine, by being like another", () => {
    expect(specLike(laptop)?.tools).toEqual([NODE]);
  });

  test("not a copy", () => {
    const { groups } = setupCopy(laptop, setUp("empty"));

    expect(groups.flatMap(({ rows }) => rows.map(({ key }) => key))).toEqual([
      "tools/node",
    ]);
  });

  test("not a setup, which shows one it holds all the same", () => {
    const machines = [laptop, studio];

    expect(linkingOf(machines, [], null).map((row) => row.thing.id)).toEqual([
      "node",
    ]);

    const setup = setupOf(both, []);

    expect(viewOf(setup, machines).found.map((row) => row.thing.id)).toEqual([
      "node",
      "node",
    ]);

    expect(
      viewOf(setupOf(both, [item("tool", "ripgrep")]), machines).rows.map(
        (row) => row.thing.id
      )
    ).toEqual(["ripgrep"]);
  });
});
