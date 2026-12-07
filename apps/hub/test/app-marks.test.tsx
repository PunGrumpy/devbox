import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AppMarks } from "@/components/apps";
import type { Machine } from "@/lib/machines";

const machine = (apps: Machine["apps"], over: Partial<Machine> = {}) =>
  ({
    apps,
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const t3 = {
  environmentId: "env-1",
  label: "T3 Code",
  latencyMs: 40,
  link: null,
  url: null,
  version: "0.9.4",
};

const chose = (
  apps: Machine["apps"],
  picked: NonNullable<Machine["chosen"]>["apps"]
) =>
  machine(apps, {
    chosen: { agents: [], apps: picked, tools: [], skills: [] },
    state: "online",
  });

const heard = (html: string) =>
  html
    .split("<")
    .map((piece) => piece.slice(piece.indexOf(">") + 1).trim())
    .filter((text) => text !== "");

describe("the apps on a machine, as round marks", () => {
  test("each app is named once with its state, where a screen reader hears it", () => {
    const html = renderToStaticMarkup(
      <AppMarks
        machine={machine([
          { id: "rex", running: true, version: "0.4.0" },
          { id: "agent-browser", running: false, version: "0.9.1" },
          { id: "board", running: false, version: null },
        ])}
      />
    );

    expect(heard(html)).toEqual([
      "Rex, running",
      "agent-browser, installed",
      "Board, not running",
    ]);
  });

  test("T3 Code comes first, running, on a machine where it answers", () => {
    const html = renderToStaticMarkup(
      <AppMarks
        machine={machine([{ id: "rex", running: true, version: "0.4.0" }], {
          t3,
        })}
      />
    );

    expect(heard(html)).toEqual(["T3 Code, running", "Rex, running"]);
  });

  test("T3 Code is not running on a machine that chose it where it does not answer", () => {
    expect(
      heard(renderToStaticMarkup(<AppMarks machine={chose([], ["t3"])} />))
    ).toEqual(["T3 Code, not running"]);
  });

  test("a machine set up without T3 Code has no mark for it", () => {
    const html = renderToStaticMarkup(
      <AppMarks
        machine={chose(
          [{ id: "rex", running: true, version: "0.4.0" }],
          ["rex"]
        )}
      />
    );

    expect(heard(html)).toEqual(["Rex, running"]);
  });

  test("an offline machine has no mark for T3 Code, since nothing says whether it runs there", () => {
    expect(
      renderToStaticMarkup(
        <AppMarks machine={machine([], { state: "offline", t3 })} />
      )
    ).toBe("");
  });

  test("a machine with no apps draws nothing", () => {
    expect(renderToStaticMarkup(<AppMarks machine={machine([])} />)).toBe("");
  });

  test("apps that share a mark are drawn in one circle, and both are still named", () => {
    const html = renderToStaticMarkup(
      <AppMarks
        machine={machine(
          [
            { id: "capy", running: true, version: null },
            { id: "agent-browser", running: false, version: "0.9.1" },
            { id: "board", running: true, version: null },
          ],
          { t3 }
        )}
      />
    );

    expect(html.match(/<svg/gu)).toHaveLength(3);
    expect(heard(html)).toEqual([
      "T3 Code, running",
      "agent-browser, installed",
      "Board, running",
      "Capy, running",
    ]);
  });

  test("past three circles the rest are a count of apps, and a screen reader still hears every one", () => {
    const html = renderToStaticMarkup(
      <AppMarks
        machine={machine(
          [
            { id: "rex", running: true, version: "0.4.0" },
            { id: "herdr", running: false, version: null },
            { id: "orca", running: true, version: null },
            { id: "capy", running: true, version: null },
          ],
          { t3 }
        )}
      />
    );

    expect(html.match(/<svg/gu)).toHaveLength(3);
    expect(html).toContain('data-more="+2"');
    expect(heard(html)).toEqual([
      "T3 Code, running",
      "Rex, running",
      "herdr, installed",
      "Orca, running",
      "Capy, running",
    ]);
  });

  test("no count follows three circles or fewer", () => {
    const html = renderToStaticMarkup(
      <AppMarks
        machine={machine([{ id: "rex", running: true, version: "0.4.0" }], {
          t3,
        })}
      />
    );

    expect(html).not.toContain("data-more");
  });
});
