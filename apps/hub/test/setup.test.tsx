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
    ...fields,
  }) satisfies Machine;

const applied = (from: SetupState, events: readonly SetupEvent[]) => {
  let state = from;

  for (const event of events) {
    state = setupReducer(state, event);
  }

  return state;
};

const after = (
  events: readonly SetupEvent[],
  chosen: Spec | null = HAS,
  runs: readonly Run[] | null = null
) => applied(setupStart({ chosen, runs }), events);

const ADD_HERDR: SetupEvent = {
  tick: { id: "herdr", kind: "apps" },
  type: "tick",
};

const WANTS: Chosen = { ...HAS, apps: ["herdr"] };

const TAKEN =
  "edge-7 is setting itself up. The boxes here follow within about a minute.";

describe("the Setup section's state", () => {
  test("starts from what the machine has, and a tick changes only the page", () => {
    const state = after([ADD_HERDR]);

    expect(ticksOf(setupStart({ chosen: HAS, runs: null }), HAS)).toEqual(HAS);
    expect(ticksOf(state, HAS)).toEqual(WANTS);
  });

  test("a template replaces every tick", () => {
    expect(ticksOf(after([{ id: "bare", type: "template" }]), HAS)).toEqual({
      agents: ["claude", "codex"],
      apps: [],
      tools: [],
    });
  });

  test("a refusal keeps the ticks and says why", () => {
    const refused = after([
      ADD_HERDR,
      { runs: null, type: "sending" },
      { ok: false, sent: WANTS, text: "no", type: "answered" },
    ]);

    expect(ticksOf(refused, HAS)).toEqual(WANTS);
    expect(setupStatus(machine(), refused)).toEqual({ ok: false, text: "no" });
    expect(canApply(machine(), refused)).toBe(true);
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
    expect(html.match(/aria-pressed="false"/gu)?.length).toBe(13);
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

const OURS = applyRun({});

const failed = (run: Run) =>
  ({ ...run, endedAt: "2026-12-02T10:21:00Z", status: "failed" }) satisfies Run;

const done = (run: Run) =>
  ({ ...run, endedAt: "2026-12-02T10:21:00Z", status: "ok" }) satisfies Run;

const clicked = (runs: readonly Run[] | null) => [
  { runs, type: "sending" } satisfies SetupEvent,
  { ok: true, sent: WANTS, text: TAKEN, type: "answered" } satisfies SetupEvent,
];

const sentWith = (runs: readonly Run[] | null) =>
  after([ADD_HERDR, ...clicked(runs)], HAS, runs);

const reported = (
  state: SetupState,
  runs: readonly Run[] | null,
  chosen: Spec = WANTS
) => setupReducer(state, { chosen, runs, type: "reported" });

const SETTING_UP = { ok: true, text: "edge-7 is setting itself up." };

const COULD_NOT = {
  ok: false,
  text: "edge-7 could not set itself up. What it printed last is under Activity, and Apply sends the same change again.",
};

const on = (chosen: Chosen) => machine({ chosen });

describe("the Setup section after Apply, as a devbox up runs it", () => {
  test("keeps the hub's sentence when the machine reports the new choice before its run shows", () => {
    const state = reported(sentWith([EARLIER]), [EARLIER]);

    expect(setupStatus(on(WANTS), state)).toEqual({ ok: true, text: TAKEN });
    expect(ticksOf(state, WANTS)).toEqual(WANTS);
    expect(canApply(on(WANTS), state)).toBe(false);
  });

  test("says the machine is setting itself up while its run goes, though it already reports the new choice", () => {
    const state = reported(sentWith([EARLIER]), [OURS, EARLIER]);

    expect(setupStatus(on(WANTS), state)).toEqual(SETTING_UP);
    expect(ticksOf(state, WANTS)).toEqual(WANTS);
    expect(canApply(on(WANTS), state)).toBe(false);
  });

  test("when that run fails, says so, points at Activity, keeps the ticks and lets Apply send the same choice again", () => {
    const running = reported(sentWith([EARLIER]), [OURS, EARLIER]);
    const state = reported(running, [failed(OURS), EARLIER]);

    expect(setupStatus(on(WANTS), state)).toEqual(COULD_NOT);
    expect(ticksOf(state, WANTS)).toEqual(WANTS);
    expect(canApply(on(WANTS), state)).toBe(true);
    expect(canApply(on(WANTS), reported(state, [failed(OURS), EARLIER]))).toBe(
      true
    );
  });

  test("Apply after a failed run follows the new run, and its ok settles the section", () => {
    const runs = [failed(OURS), EARLIER];
    const retry = applyRun({ id: "20261202T103000000Z-new001" });

    const resent = applied(reported(sentWith([EARLIER]), runs), clicked(runs));

    const running = reported(resent, [retry, ...runs]);
    const settled = reported(running, [done(retry), ...runs]);

    expect(setupStatus(on(WANTS), resent)).toEqual({ ok: true, text: TAKEN });
    expect(setupStatus(on(WANTS), running)).toEqual(SETTING_UP);
    expect(setupStatus(on(WANTS), settled)).toBeNull();
    expect(ticksOf(settled, WANTS)).toEqual(WANTS);
    expect(settled.edited).toBeNull();
    expect(canApply(on(WANTS), settled)).toBe(false);
  });

  test("a run that ends ok settles the section, and ticks changed after sending stay", () => {
    const changedSince = setupReducer(
      reported(sentWith([EARLIER]), [OURS, EARLIER]),
      { tick: { id: "go", kind: "tools" }, type: "tick" }
    );

    const settled = reported(changedSince, [done(OURS), EARLIER]);

    expect(setupStatus(on(WANTS), settled)).toBeNull();
    expect(ticksOf(settled, WANTS)).toEqual({ ...WANTS, tools: [] });
    expect(canApply(on(WANTS), settled)).toBe(true);
  });

  test("a run with a status this page does not know ends the request without calling it failed", () => {
    const state = reported(sentWith([EARLIER]), [
      { ...OURS, status: "paused" },
      EARLIER,
    ]);

    expect(setupStatus(on(WANTS), state)).toBeNull();
    expect(canApply(on(WANTS), state)).toBe(false);
  });

  test("another kind of run that starts after the click is not taken for this Apply's", () => {
    const update = applyRun({
      id: "20261202T101000000Z-upd000",
      status: "failed",
      what: "update",
    });

    const state = reported(sentWith([EARLIER]), [update, EARLIER], HAS);

    expect(setupStatus(on(HAS), state)).toEqual({ ok: true, text: TAKEN });
    expect(
      setupStatus(on(WANTS), reported(state, [failed(OURS), update, EARLIER]))
    ).toEqual(COULD_NOT);
  });

  test("an old failed apply that one report left out and the next shows again is not taken for this Apply's", () => {
    const update = done(
      applyRun({ id: "20261202T101000000Z-upd000", what: "update" })
    );

    const state = reported(sentWith([update]), [update, EARLIER], HAS);

    expect(setupStatus(on(HAS), state)).toEqual({ ok: true, text: TAKEN });
    expect(canApply(on(HAS), state)).toBe(false);
  });

  test("with no runs at the click, the first apply run reported is this Apply's", () => {
    const state = reported(sentWith([]), [failed(OURS)]);

    expect(setupStatus(on(WANTS), state)).toEqual(COULD_NOT);
  });

  test("a machine too old to report runs settles once it reports what was sent", () => {
    const stale = reported(sentWith(null), null, HAS);
    const settled = reported(stale, null, WANTS);

    expect(setupStatus(on(HAS), stale)).toEqual({ ok: true, text: TAKEN });
    expect(ticksOf(stale, HAS)).toEqual(WANTS);
    expect(canApply(on(HAS), stale)).toBe(false);
    expect(setupStatus(on(WANTS), settled)).toBeNull();
    expect(settled.edited).toBeNull();
  });

  test("an apply that failed before this page sent anything is left to Activity", () => {
    const html = render(machine({ runs: [failed(OURS)] }));

    expect(html).not.toContain("could not set itself up");
  });
});
