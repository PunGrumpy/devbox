import { describe, expect, test } from "bun:test";

import type { Machine, Run } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import {
  applyRequestOf,
  canApply,
  chosenSpec,
  isWaiting,
  reportOf,
  setupReducer,
  setupStart,
  setupStatus,
  shownDrift,
  ticksOf,
} from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";

import { machine as machineNamed } from "./support/machine";
import { refOf } from "./support/skills";

type Chosen = NonNullable<Machine["chosen"]> & Spec;

const HAS: Chosen = {
  agents: ["claude", "codex"],
  apps: [],
  tools: ["go"],
  skills: [],
};

const machine = (fields: Partial<Machine> = {}) =>
  machineNamed("edge-7", { chosen: HAS, ...fields });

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

const sending = (runs: readonly Run[] | null, spec: Spec = WANTS) =>
  ({ runs, spec, isSure: true, type: "sending" }) satisfies SetupEvent;

const TAKEN =
  "edge-7 is setting itself up. This page follows within about a minute.";

describe("the Users tab's state", () => {
  test("starts from what the machine has, and a tick changes only the page", () => {
    const state = after([ADD_HERDR]);

    expect(ticksOf(setupStart({ chosen: HAS, runs: null }), HAS)).toEqual(HAS);
    expect(ticksOf(state, HAS)).toEqual(WANTS);
  });

  test("a refusal keeps the ticks and says why", () => {
    const refused = after([
      ADD_HERDR,
      sending(null),
      { ok: false, run: null, sent: WANTS, text: "no", type: "answered" },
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

  test("not for a person whose role may not", () => {
    expect(canApply(machine({ role: "member" }), after([ADD_HERDR]))).toBe(
      false
    );
  });

  test("not while sending, nor again for what the hub already took", () => {
    expect(canApply(machine(), after([ADD_HERDR, sending(null)]))).toBe(false);
    expect(
      canApply(
        machine(),
        after([
          ADD_HERDR,
          sending(null),
          { ok: true, run: null, sent: WANTS, text: "taken", type: "answered" },
        ])
      )
    ).toBe(false);
  });

  test("an accepted Apply that names its run is running at once", () => {
    const state = after([
      ADD_HERDR,
      sending(null),
      {
        ok: true,
        run: "20261202T102000000Z-new000",
        sent: WANTS,
        text: TAKEN,
        type: "answered",
      },
    ]);

    expect(state.request).toEqual({
      phase: "running",
      run: "20261202T102000000Z-new000",
      spec: WANTS,
    });
  });

  test("an older spoke without a run id leaves Apply sent until a report", () => {
    const state = after([
      ADD_HERDR,
      sending(null),
      { ok: true, run: null, sent: WANTS, text: TAKEN, type: "answered" },
    ]);

    expect(state.request).toEqual({
      after: null,
      phase: "sent",
      spec: WANTS,
    });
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
  sending(runs),
  {
    ok: true,
    run: null,
    sent: WANTS,
    text: TAKEN,
    type: "answered",
  } satisfies SetupEvent,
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
  text: "edge-7 could not set itself up. What it printed last is under Activity, and Try again sends the same change.",
};

const on = (chosen: Chosen) => machine({ chosen });

const GRILL_ME = refOf("acme/skills@grill-me");

const TICK_GRILL_ME: SetupEvent = {
  tick: { id: GRILL_ME, kind: "skills" },
  type: "tick",
};

const SAYS_NO_SKILLS = machine({ chosen: { ...HAS, skills: null } });

describe("the skills a machine chose", () => {
  test("ticking one lets Apply send it, with the agents, apps and tools as they were", () => {
    const m = machine();
    const state = after([TICK_GRILL_ME]);
    const ticks = ticksOf(state, chosenSpec(m));

    expect(canApply(m, state)).toBe(true);
    expect(ticks === null ? null : applyRequestOf(m, ticks)).toEqual({
      ...HAS,
      skills: [GRILL_ME],
    });
  });

  test("a machine that does not name its skills by repo is sent none, so it keeps the ones it saved", () => {
    const state = after([ADD_HERDR], chosenSpec(SAYS_NO_SKILLS));
    const ticks = ticksOf(state, chosenSpec(SAYS_NO_SKILLS));

    expect(canApply(SAYS_NO_SKILLS, state)).toBe(true);
    expect(
      ticks === null ? null : applyRequestOf(SAYS_NO_SKILLS, ticks)
    ).toEqual({ agents: HAS.agents, apps: ["herdr"], tools: HAS.tools });
  });
});

describe("the Users tab after Apply, as a devbox up runs it", () => {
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

  test("a run the machine has not reported yet is still on its way, whatever older runs it reports", () => {
    const state = reported(
      applied(after([ADD_HERDR], HAS, [EARLIER]), [
        sending([EARLIER]),
        { ok: true, run: OURS.id, sent: WANTS, text: TAKEN, type: "answered" },
      ]),
      [EARLIER]
    );

    expect(setupStatus(on(WANTS), state)).toEqual(SETTING_UP);
    expect(canApply(on(WANTS), state)).toBe(false);
  });

  test("a run that is older than every run reported has ended, so the section lets go of it", () => {
    const running = reported(sentWith([EARLIER]), [OURS, EARLIER]);

    const newer = [1, 2, 3, 4, 5].map((minute) =>
      done(
        applyRun({ id: `20261202T110${minute}00000Z-upd000`, what: "update" })
      )
    );

    const taken = reported(running, newer);

    expect(setupStatus(on(WANTS), taken)).toBeNull();
    expect(ticksOf(taken, WANTS)).toEqual(WANTS);

    const lost = reported(running, newer, HAS);

    expect(setupStatus(on(HAS), lost)).toBeNull();
    expect(ticksOf(lost, HAS)).toEqual(WANTS);
    expect(canApply(on(HAS), lost)).toBe(true);
  });

  test("a run that ends ok settles the section, and ticks changed after sending stay and go next", () => {
    const changedSince = setupReducer(
      reported(sentWith([EARLIER]), [OURS, EARLIER]),
      { tick: { id: "go", kind: "tools" }, type: "tick" }
    );

    const settled = reported(changedSince, [done(OURS), EARLIER]);

    expect(setupStatus(on(WANTS), settled)).toBeNull();
    expect(ticksOf(settled, WANTS)).toEqual({ ...WANTS, tools: [] });
    expect(settled.request.phase).toBe("due");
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
});

const TICK_GO: SetupEvent = {
  tick: { id: "go", kind: "tools" },
  type: "tick",
};

const NEXT: Chosen = { ...WANTS, tools: [] };

const ELSE: Chosen = { ...WANTS, tools: ["go", "zig"] };

const waiting = () =>
  setupReducer(reported(sentWith([EARLIER]), [OURS, EARLIER]), TICK_GO);

const isHeld = (state: SetupState) => {
  expect(state.request.phase).toBe("idle");
  expect(state.edited).toEqual(NEXT);
  expect(canApply(on(WANTS), state)).toBe(true);
};

describe("a change that waits for the one on its way", () => {
  test("cannot be sent before that ended, and is due once it ended well", () => {
    const state = waiting();

    expect(isWaiting(state)).toBe(true);
    expect(canApply(on(WANTS), state)).toBe(false);

    const due = reported(state, [done(OURS), EARLIER]);

    expect(due.request).toEqual({ phase: "due", spec: WANTS });
    expect(due.edited).toEqual(NEXT);
    expect(canApply(on(WANTS), due)).toBe(false);
  });

  test("is due though the report still has the choice from before", () => {
    expect(reported(waiting(), [done(OURS), EARLIER], HAS).request.phase).toBe(
      "due"
    );
  });

  test("is left to the person when nobody can say that the first ended well, or the machine chose something else", () => {
    const newer = done(applyRun({ id: "20261202T110000000Z-upd000" }));

    isHeld(reported(waiting(), [{ ...OURS, status: "paused" }, EARLIER]));
    isHeld(reported(waiting(), [newer]));
    isHeld(reported(waiting(), [done(OURS), EARLIER], ELSE));
    isHeld(
      reported(reported(waiting(), [done(OURS)]), [done(OURS), EARLIER], ELSE)
    );
    isHeld(
      setupReducer(reported(waiting(), [done(OURS), EARLIER]), { type: "held" })
    );
    isHeld(reported(setupReducer(sentWith(null), TICK_GO), null));
  });

  test("ticked back is no change, and nothing is due", () => {
    const state = reported(setupReducer(waiting(), TICK_GO), [done(OURS)]);

    expect(state.request.phase).toBe("idle");
    expect(state.edited).toBeNull();
  });

  test("dropped leaves the first on its way, and settles once that is done", () => {
    const state = setupReducer(waiting(), { type: "dropped" });

    expect(state.request.phase).toBe("running");
    expect(ticksOf(state, HAS)).toEqual(WANTS);

    const due = reported(waiting(), [done(OURS)]);
    const dropped = setupReducer(due, { type: "dropped" });

    expect(dropped.request.phase).toBe("idle");
    expect(dropped.edited).toBeNull();
  });

  test("all of it goes with Try again after a run that failed", () => {
    const state = reported(waiting(), [failed(OURS)]);

    expect(setupStatus(on(WANTS), state)?.text).toEndWith(
      "Try again sends all of it."
    );
    expect(ticksOf(state, WANTS)).toEqual(NEXT);
    expect(canApply(on(WANTS), state)).toBe(true);
  });

  test("Needs a look sends what the machine chose, and no older change waits behind it", () => {
    const state = reported(sentWith([EARLIER]), [failed(OURS)], ELSE);
    const again = setupReducer(state, sending([failed(OURS)], ELSE));

    expect(isWaiting(again)).toBe(false);
  });
});

const LACKS_CHOSEN: Chosen = {
  ...HAS,
  apps: ["herdr", "orca"],
  tools: ["node"],
};

const LACKS = machine({
  apps: [{ id: "orca", running: false, version: null }],
  chosen: LACKS_CHOSEN,
  installed: { agents: ["claude", "codex"], tools: ["go", "rust"] },
});

describe("a machine that does not have what it chose", () => {
  test("is marked with nothing from the press until the run ends, then can be asked again", () => {
    const atClick = { ...LACKS, runs: [EARLIER] };
    const atEnd = { ...LACKS, runs: [done(OURS), EARLIER] };

    const sent = applied(setupStart(reportOf(atClick)), [
      sending([EARLIER], LACKS_CHOSEN),
      {
        ok: true,
        run: null,
        sent: LACKS_CHOSEN,
        text: TAKEN,
        type: "answered",
      },
    ]);

    const running = reported(sent, [OURS, EARLIER], LACKS_CHOSEN);
    const ended = reported(running, atEnd.runs, LACKS_CHOSEN);

    for (const state of [sent, running]) {
      expect(shownDrift(atClick, state)).toBeNull();
      expect(canApply(atClick, state)).toBe(false);
    }

    expect(shownDrift(atEnd, ended)?.missing.tools).toEqual(["node"]);
    expect(canApply(atEnd, ended)).toBe(true);
  });
});
