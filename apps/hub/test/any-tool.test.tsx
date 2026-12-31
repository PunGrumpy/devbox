import { afterEach, describe, expect, test } from "bun:test";

import { hasPart } from "@/components/has-part";
import { setupCopy } from "@/lib/copy-setup";
import { driftOf, lackingWords } from "@/lib/drift";
import { specLike } from "@/lib/like";
import { snapshotSchema } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { toggled, toolName } from "@/lib/recipe";
import { applyRequestOf, chosenSpec } from "@/lib/setup";
import { asksFor } from "@/lib/setups-give";
import { linkingOf } from "@/lib/setups-link";
import { tell } from "@/lib/setups-takers";
import { cannotWords, viewOf } from "@/lib/setups-view";
import { getsOf, runOf, startSheet } from "@/lib/sheet";

import {
  item,
  setupOf,
  thing,
} from "../../../packages/cli/test/support/setups";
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

const KEY = "pub-key-123";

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

describe("such a tool on another machine", () => {
  const laptop = setUp("laptop", { tools: [NODE, RIPGREP] });
  const older = setUp("older", { tools: [NODE] });
  const newer = setUp("newer", { tools: [NODE] });

  const { chosen } = newer;

  const taking = {
    ...newer,
    chosen: chosen === null ? null : { ...chosen, anyTool: true },
  } satisfies Machine;

  test("comes to a new one that is like the first", () => {
    expect(specLike(laptop)?.tools).toEqual([NODE, RIPGREP]);
    expect(getsOf({ ...LISTS, tools: [RIPGREP, NODE] })).toBe(
      "Node.js and ripgrep"
    );
  });

  test("comes with a copy where the machine takes it, and else says why it does not", () => {
    const standOn = (to: Machine) =>
      setupCopy(laptop, to)
        .groups.flatMap(({ rows }) => rows)
        .find(({ key }) => key === "tools/ripgrep")?.stand;

    expect(standOn(taking)).toMatchObject({ kind: "gets" });
    expect(standOn(older)).toEqual({
      kind: "cannot",
      why: "older runs an older devbox, which takes only the tools on devbox's own list. Update devbox there first.",
    });
    expect(setupCopy(taking, laptop).stays).toEqual(["ripgrep"]);
  });

  test("goes into a setup, which gives it to the machines that take it and names the others", () => {
    const machines = [laptop, older, taking];
    const names = machines.map(({ name }) => name);
    const setup = setupOf(names, [item("tool", "ripgrep")]);

    expect(linkingOf(machines, [], null).map((row) => row.thing.id)).toEqual([
      "node",
      "ripgrep",
    ]);
    expect(
      viewOf(setupOf(names, []), machines).found.map((row) => row.thing.id)
    ).toContain("ripgrep");
    expect(viewOf(setup, machines).rows.map(cannotWords)).toEqual([
      "needs a newer devbox on older",
    ]);

    const told = tell(setup, machines);

    expect(told.now.map(({ machine: name }) => name)).toEqual(["newer"]);
    expect(told.unable).toEqual(["older"]);
    expect(told.words).toBe(
      "newer gets it now. older runs an older devbox and lacks ripgrep until devbox is updated there."
    );
    expect(asksFor([thing("tool", "ripgrep")], false)).toMatchObject([
      { tools: ["ripgrep"] },
    ]);
  });

  test("is asked of no older devbox that would install another machine", () => {
    const { target, ...sheet } = startSheet("edge-8", "older");

    const asks = {
      ...sheet,
      target: { ...target, host: "edge-8", user: "pun" },
      tools: [NODE, RIPGREP],
      way: "install" as const,
    };

    expect(runOf(asks, KEY, false, ["older"], "older")).toEqual({
      kind: "fix",
      problems: {
        hub: "older runs an older devbox, which cannot give another machine ripgrep. Update devbox on older, choose another machine, or use One command.",
      },
    });
    expect(runOf(asks, KEY, false, ["older"]).kind).toBe("install");
    expect(
      runOf({ ...asks, tools: [NODE] }, KEY, false, ["older"], "older").kind
    ).toBe("install");

    const pasted = runOf({ ...asks, way: "paste" }, KEY, false, ["older"]);

    expect(pasted.kind === "ready" ? pasted.command : null).toContain(
      "--tools node,ripgrep"
    );
  });
});
