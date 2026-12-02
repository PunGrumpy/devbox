import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { SetupSection } from "@/components/setup";
import type { Machine, Run } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import {
  canApply,
  setupReducer,
  setupStart,
  setupStatus,
  ticksOf,
} from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";

type Chosen = NonNullable<Machine["chosen"]>;

const HAS: Chosen = { agents: ["claude", "codex"], apps: [], tools: ["go"] };

const machine = (fields: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: HAS,
    here: false,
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
    ...fields,
  }) satisfies Machine;

const after = (events: readonly SetupEvent[], chosen: Spec | null = HAS) => {
  let state: SetupState = setupStart(chosen);

  for (const event of events) {
    state = setupReducer(state, event);
  }

  return state;
};

const ADD_HERDR: SetupEvent = {
  tick: { id: "herdr", kind: "apps" },
  type: "tick",
};

const WANTS: Chosen = { ...HAS, apps: ["herdr"] };

describe("the Setup section's state", () => {
  test("starts from what the machine has, and a tick changes only the page", () => {
    const state = after([ADD_HERDR]);

    expect(ticksOf(setupStart(HAS), HAS)).toEqual(HAS);
    expect(ticksOf(state, HAS)).toEqual(WANTS);
  });

  test("a template replaces every tick", () => {
    expect(ticksOf(after([{ id: "bare", type: "template" }]), HAS)).toEqual({
      agents: ["claude", "codex"],
      apps: [],
      tools: [],
    });
  });

  test("after the hub takes the change, keeps the ticks until the machine reports them", () => {
    const sent = after([
      ADD_HERDR,
      { runs: null, type: "sending" },
      { ok: true, sent: WANTS, text: "taken", type: "answered" },
    ]);

    const stale = setupReducer(sent, { chosen: HAS, type: "reported" });
    const settled = setupReducer(stale, { chosen: WANTS, type: "reported" });

    expect(ticksOf(stale, HAS)).toEqual(WANTS);
    expect(stale.message?.text).toBe("taken");
    expect(ticksOf(settled, WANTS)).toEqual(WANTS);
    expect(settled.edited).toBeNull();
    expect(settled.message).toBeNull();
  });

  test("a report of what was sent settles the request but keeps ticks changed after sending", () => {
    const changedSince = after([
      ADD_HERDR,
      { runs: null, type: "sending" },
      { ok: true, sent: WANTS, text: "taken", type: "answered" },
      { tick: { id: "go", kind: "tools" }, type: "tick" },
    ]);

    const settled = setupReducer(changedSince, {
      chosen: WANTS,
      type: "reported",
    });

    expect(ticksOf(settled, WANTS)).toEqual({ ...WANTS, tools: [] });
    expect(settled.asked).toBeNull();
    expect(canApply(machine({ chosen: WANTS }), settled)).toBe(true);
  });

  test("a refusal keeps the ticks and says why", () => {
    const refused = after([
      ADD_HERDR,
      { runs: null, type: "sending" },
      { ok: false, sent: WANTS, text: "no", type: "answered" },
    ]);

    expect(ticksOf(refused, HAS)).toEqual(WANTS);
    expect(refused.message).toEqual({ ok: false, text: "no" });
    expect(refused.asked).toBeNull();
    expect(refused.sending).toBe(false);
  });
});

describe("canApply", () => {
  test("only when the ticks differ from what a trusting machine has", () => {
    expect(canApply(machine(), after([]))).toBe(false);
    expect(canApply(machine(), after([ADD_HERDR]))).toBe(true);
    expect(canApply(machine({ spoke: "untrusted" }), after([ADD_HERDR]))).toBe(
      false
    );
    expect(canApply(machine({ chosen: null }), after([ADD_HERDR]))).toBe(false);
  });

  test("not while sending, nor again for what the hub already took", () => {
    expect(
      canApply(machine(), after([ADD_HERDR, { runs: null, type: "sending" }]))
    ).toBe(false);
    expect(
      canApply(
        machine(),
        after([
          ADD_HERDR,
          { runs: null, type: "sending" },
          { ok: true, sent: WANTS, text: "taken", type: "answered" },
        ])
      )
    ).toBe(false);
  });
});

const render = (m: Machine) =>
  renderToStaticMarkup(<SetupSection hubKey="-pub-key-123" machine={m} />);

describe("SetupSection", () => {
  test("ticks what the machine has, one button per chip, and Apply off until something changes", () => {
    const html = render(machine());

    expect(html.match(/aria-pressed="true"/gu)?.length).toBe(3);
    expect(html.match(/aria-pressed="false"/gu)?.length).toBe(12);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*type="submit"/u);
    expect(html).toContain(
      "Dropping something leaves it installed on the machine."
    );
  });

  test("a machine on an older devbox gets a sentence to update it, and no form", () => {
    const html = render(machine({ chosen: null }));

    expect(html).toContain("edge-7 runs an older devbox. Update it");
    expect(html).not.toContain("aria-pressed");
    expect(html).not.toContain("<form");
  });

  test("a machine that does not trust the hub says how to trust it", () => {
    const html = render(machine({ spoke: "untrusted" }));

    expect(html).toContain("does not trust this hub yet");
    expect(html).toContain("--trust=-pub-key-123");
  });
});

const applyRun = (fields: Partial<Run>) =>
  ({
    endedAt: null,
    id: "20261202T102000000Z-new000",
    startedAt: "2026-12-02T10:20:00.000Z",
    status: "running",
    tail: [],
    what: "apply",
    ...fields,
  }) satisfies Run;

const EARLIER = applyRun({
  endedAt: "2026-12-02T09:01:00Z",
  id: "20261202T090000000Z-old000",
  status: "failed",
});

const sentWith = (runs: readonly Run[]) =>
  after([
    ADD_HERDR,
    { runs, type: "sending" },
    { ok: true, sent: WANTS, text: "taken", type: "answered" },
  ]);

describe("the Setup section after Apply, from the machine's runs", () => {
  test("says the machine is setting itself up while its apply runs", () => {
    const state = sentWith([EARLIER]);
    const m = machine({ runs: [applyRun({}), EARLIER] });

    expect(setupStatus(m, state)).toEqual({
      ok: true,
      text: "edge-7 is setting itself up.",
    });
  });

  test("when the apply after the click failed, says so, points at Activity, keeps the ticks and lets Apply send again", () => {
    const state = sentWith([EARLIER]);

    const m = machine({
      runs: [
        applyRun({ endedAt: "2026-12-02T10:21:00Z", status: "failed" }),
        EARLIER,
      ],
    });

    const stale = setupReducer(state, { chosen: HAS, type: "reported" });

    expect(setupStatus(m, stale)).toEqual({
      ok: false,
      text: "edge-7 could not set itself up. What it printed last is under Activity.",
    });
    expect(ticksOf(stale, HAS)).toEqual(WANTS);
    expect(canApply(m, stale)).toBe(true);
  });

  test("a run that failed before the click, or another kind of run, says nothing about this apply", () => {
    const state = sentWith([EARLIER]);

    expect(setupStatus(machine({ runs: [EARLIER] }), state)?.text).toBe(
      "taken"
    );
    expect(
      setupStatus(
        machine({
          runs: [applyRun({ status: "failed", what: "update" }), EARLIER],
        }),
        state
      )?.text
    ).toBe("taken");
    expect(canApply(machine({ runs: [EARLIER] }), state)).toBe(false);
  });

  test("a machine too old to report runs keeps the hub's answer", () => {
    expect(setupStatus(machine(), sentWith([]))?.text).toBe("taken");
  });

  test("an apply that failed before this page sent anything is left to Activity", () => {
    const html = render(machine({ runs: [applyRun({ status: "failed" })] }));

    expect(html).not.toContain("could not set itself up");
  });
});
