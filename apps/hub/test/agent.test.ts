import { describe, expect, test } from "bun:test";

import { agentTools } from "@ui-sdk/react/agent";
import type { AgentAction } from "@ui-sdk/react/agent";

import { readOnly } from "@/lib/agent";

const step = (overrides: Partial<AgentAction>) =>
  ({
    action: "press",
    args: [],
    component: "button",
    ref: "c1",
    ...overrides,
  }) satisfies AgentAction;

describe("the tools a browser's agent gets", () => {
  test("are a snapshot, a query and an act, and no tool that writes", () => {
    expect(agentTools.map(({ name }) => name).toSorted()).toEqual([
      "act",
      "query",
      "snapshot",
    ]);
  });
});

describe("what a browser's agent may do", () => {
  test("changes the view, the grouping and the tab", () => {
    expect(
      readOnly(
        step({
          action: "setValue",
          args: ["cards"],
          component: "segmented-control",
        })
      )
    ).toBe(true);
    expect(
      readOnly(step({ action: "setValue", args: ["setup"], component: "tabs" }))
    ).toBe(true);
  });

  test("follows a link to a page", () => {
    expect(readOnly(step({ label: "Machines" }))).toBe(true);
  });

  test.each(["Update", "Pair", "Publish", "Apply", "Install", "Sign out"])(
    "never presses %s inside a component",
    (button) => {
      expect(readOnly(step({ args: [button], component: "tabs" }))).toBe(false);
      expect(readOnly(step({ args: [button] }))).toBe(false);
    }
  );

  test("never takes a step the page keeps for a person", () => {
    expect(readOnly(step({ confirm: "Restarts T3 Code on edge-7" }))).toBe(
      false
    );
  });

  test("never types into a field, ticks a box or picks an option", () => {
    expect(
      readOnly(
        step({ action: "setValue", args: ["edge-7"], component: "input" })
      )
    ).toBe(false);
    expect(
      readOnly(
        step({ action: "setChecked", args: [true], component: "checkbox" })
      )
    ).toBe(false);
    expect(
      readOnly(step({ action: "setValue", args: ["vm"], component: "select" }))
    ).toBe(false);
  });
});

describe("the ui-sdk Buttons an agent may press", () => {
  test("are only the page links, so no button that changes a machine or a setting", async () => {
    const root = new URL("..", import.meta.url).pathname;
    const files = [...new Bun.Glob("{app,components}/**/*.tsx").scanSync(root)];

    const texts = await Promise.all(
      files.map(async (file) => await Bun.file(`${root}${file}`).text())
    );

    expect(
      files.filter(
        (_, at) => texts[at]?.includes("@ui-sdk/react/button") === true
      )
    ).toEqual(["components/page-link.tsx"]);
  });
});
