import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { AppMarks } from "@/components/apps";
import type { Machine } from "@/lib/machines";

const machine = (apps: Machine["apps"]) =>
  ({
    apps,
    chosen: null,
    here: false,
    installed: null,
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "t3",
    t3: null,
    tailscale: null,
    tunnel: null,
    vitals: null,
  }) satisfies Machine;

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

  test("a machine with no apps draws nothing", () => {
    expect(renderToStaticMarkup(<AppMarks machine={machine([])} />)).toBe("");
  });
});
