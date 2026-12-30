import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { SetupSection, useApply } from "@/components/setup";
import { removalSentence } from "@/lib/drift";
import type { Machine, Run } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import {
  applyLabel,
  applyRequestOf,
  canApply,
  chosenSpec,
  reportOf,
  setupReducer,
  setupStart,
  setupStatus,
  shownDrift,
  ticksOf,
} from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";
import { refsOf } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

import { machine as machineNamed } from "./support/machine";
import { textOf } from "./support/markup";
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

const TAKEN =
  "edge-7 is setting itself up. The boxes here follow within about a minute.";

describe("the Users tab's state", () => {
  test("starts from what the machine has, and a tick changes only the page", () => {
    const state = after([ADD_HERDR]);

    expect(ticksOf(setupStart({ chosen: HAS, runs: null }), HAS)).toEqual(HAS);
    expect(ticksOf(state, HAS)).toEqual(WANTS);
  });

  test("a refusal keeps the ticks and says why", () => {
    const refused = after([
      ADD_HERDR,
      { runs: null, type: "sending" },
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
    expect(
      canApply(machine(), after([ADD_HERDR, { runs: null, type: "sending" }]))
    ).toBe(false);
    expect(
      canApply(
        machine(),
        after([
          ADD_HERDR,
          { runs: null, type: "sending" },
          { ok: true, run: null, sent: WANTS, text: "taken", type: "answered" },
        ])
      )
    ).toBe(false);
  });

  test("an accepted Apply that names its run is running at once", () => {
    const state = after([
      ADD_HERDR,
      { runs: null, type: "sending" },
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
      { runs: null, type: "sending" },
      { ok: true, run: null, sent: WANTS, text: TAKEN, type: "answered" },
    ]);

    expect(state.request).toEqual({
      after: null,
      phase: "sent",
      spec: WANTS,
    });
  });
});

const TICK_PATH = "M2 6.4l2.6 2.6L10 3.4";

const NO_SKILLS: readonly SkillRef[] = [];
const HUB = { key: "k".repeat(43), url: "https://hub.example.com" };

const Section = ({ fleet, m }: { fleet: readonly SkillRef[]; m: Machine }) => (
  <SetupSection
    fleet={fleet}
    hub={HUB}
    hubKey="-pub-key-123"
    machine={m}
    setup={useApply(m)}
  />
);

const render = (m: Machine, fleet = NO_SKILLS) =>
  renderToStaticMarkup(<Section fleet={fleet} m={m} />);

describe("SetupSection", () => {
  test("ticks what the machine has, one button per chip, and Apply off until something changes", () => {
    const html = render(machine());

    expect(html.match(/aria-pressed="true"/gu)?.length).toBe(3);
    expect(html.match(/aria-pressed="false"/gu)?.length).toBe(21);
    expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*type="submit"/u);
    expect(html).toContain("Unticking something removes it from the machine.");
  });

  test("draws a check on each chosen chip and nothing on the others, as Rex's pickers do", () => {
    const chips = [
      ...render(machine()).matchAll(
        /<button aria-pressed="(?<pressed>true|false)"(?:(?!<\/button>)[^])*<\/button>/gu
      ),
    ].map((chip) => `${chip.groups?.pressed} ${chip[0].includes(TICK_PATH)}`);

    expect(chips.filter((chip) => chip === "true true")).toHaveLength(3);
    expect(chips.filter((chip) => chip === "false false")).toHaveLength(21);
  });

  test("T3 Code is the first app, ticked where the machine chose it, and can be unticked", () => {
    const html = render(machine({ chosen: { ...HAS, apps: ["t3"] } }));
    const apps = html.slice(html.indexOf(">Apps<"));

    const first = /<button[^>]*>(?:(?!<\/button>)[^])*<\/button>/u.exec(
      apps
    )?.[0];

    expect(first).toContain('aria-pressed="true"');
    expect(first).toContain("T3 Code");
    expect(first).not.toContain('disabled=""');

    const state = after([{ tick: { id: "t3", kind: "apps" }, type: "tick" }], {
      ...HAS,
      apps: ["t3"],
    });

    expect(ticksOf(state, null)?.apps).toEqual([]);
  });

  test("on a spoke too old to know T3 Code as an app, T3 Code shows ticked and locked, and Apply sends no t3", () => {
    const old = machine({
      t3: {
        environmentId: "env-1",
        label: "edge-7",
        latencyMs: 12,
        link: null,
        url: null,
        version: "0.9.4",
      },
    });

    const html = render(old);

    const chip =
      /<button aria-pressed="true"[^>]*disabled=""[^>]*>(?:(?!<\/button>)[^])*T3 Code(?:(?!<\/button>)[^])*<\/button>/u.exec(
        html
      )?.[0];

    expect(chip).toContain("update devbox first");
    expect(textOf(html)).toContain(
      "edge-7 runs a devbox from before T3 Code was one of its apps. Run devbox update on edge-7, then T3 Code can be unticked here."
    );

    const state = after([ADD_HERDR]);

    expect(ticksOf(state, chosenSpec(old))?.apps).toEqual(["herdr"]);
    expect(canApply(old, state)).toBe(true);
  });

  test("a machine on an older devbox gets a sentence to update it, and no form", () => {
    const html = render(machine({ chosen: null }));

    expect(textOf(html)).toContain(
      "edge-7 runs an older devbox. Run devbox update on edge-7, then its users, and what is installed for them, show here."
    );
    expect(html).not.toContain("--trust");
    expect(html).not.toContain("aria-pressed");
    expect(html).not.toContain("<form");
  });

  test("a machine on an older devbox that does not trust the hub also says how to trust it", () => {
    const text = textOf(render(machine({ chosen: null, spoke: "untrusted" })));

    expect(text).toContain("Run devbox update on edge-7, then");
    expect(text).toContain(
      "Run devbox up --spoke --trust=-pub-key-123 on edge-7 to update it from here."
    );
  });

  test("a machine whose daemon has not answered gets no command, since the hub cannot tell what it lacks", () => {
    const text = textOf(render(machine({ chosen: null, spoke: null })));

    expect(text).toContain("once its daemon answers the hub.");
    expect(text).not.toContain("Run devbox");
  });

  test("a machine that does not trust the hub says how to trust it", () => {
    const html = render(machine({ spoke: "untrusted" }));

    expect(html).toContain("does not trust this hub yet");
    expect(html).toContain("--trust=-pub-key-123");
  });

  test("a machine devboxd carries says the enroll that makes it trust the hub, since devbox up leaves that alone there", () => {
    const carried = machine({
      host: {
        disks: [],
        ops: ["journal"],
        ports: [],
        processes: [],
        receivedAt: "2026-12-09T11:00:00.000Z",
        root: true,
        services: [],
        swap: { total: 0, used: 0 },
        updates: null,
      },
      spoke: "untrusted",
      workspace: { heardAt: null, missing: null, user: "dev" },
    });

    const text = textOf(render(carried));

    expect(text).toContain(
      `Run sudo devboxd enroll --hub ${HUB.url} --trust=${HUB.key} --name edge-7 --ops journal,workspace --workspace dev on edge-7 to update it from here.`
    );
    expect(text).not.toContain("devbox up --spoke");
  });

  test("shows the run log as soon as an accepted Apply names its run", () => {
    let state: SetupState = setupStart({ chosen: HAS, runs: null });
    state = setupReducer(state, { runs: null, type: "sending" });
    state = setupReducer(state, {
      ok: true,
      run: "20261202T102000000Z-new000",
      sent: WANTS,
      text: TAKEN,
      type: "answered",
    });

    const html = renderToStaticMarkup(
      <SetupSection
        fleet={NO_SKILLS}
        hub={HUB}
        hubKey="-pub-key-123"
        machine={machine()}
        setup={{
          apply: async () => {},
          dispatch: () => {},
          state,
        }}
      />
    );

    expect(html).toContain("edge-7 is setting itself up.");
    expect(html).toContain('aria-label="Log of the run"');
    expect(html).toContain("Waiting for the first line…");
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

const skillsOf = (html: string) => html.slice(html.indexOf(">Skills<"));

const rowsOf = (html: string) =>
  skillsOf(html)
    .split("<li")
    .slice(1)
    .map((row) => textOf(`<li${row}`));

const toggleOf = (html: string, name: string) =>
  new RegExp(
    `<button aria-pressed="(?:true|false)"[^>]*>(?:(?!</button>)[^])*>${name}<(?:(?!</button>)[^])*</button>`,
    "u"
  ).exec(skillsOf(html))?.[0] ?? "";

describe("the skills in the Users tab", () => {
  test("come after the tools, one row per repo, from what the machine chose and then the fleet", () => {
    const html = render(
      machine({
        chosen: { ...HAS, skills: refsOf(["vercel/turborepo@turborepo"]) },
      }),
      [
        refOf("acme/skills"),
        GRILL_ME,
        refOf("Vercel/Turborepo@turborepo"),
        refOf("vercel/turborepo"),
      ]
    );

    const skills = skillsOf(html);

    expect(html.indexOf(">Tools<")).toBeLessThan(html.indexOf(">Skills<"));
    const rows = rowsOf(html);

    expect(
      rows.findIndex((row) => row.startsWith("vercel/turborepo"))
    ).toBeLessThan(rows.findIndex((row) => row.startsWith("acme/skills")));
    expect(
      rows.filter((row) => row.startsWith("vercel/turborepo"))
    ).toHaveLength(1);
    expect(skills).toContain('src="https://github.com/vercel.png?size=40"');
    expect(skills).toContain('referrerPolicy="no-referrer"');
    expect(skills).toContain('alt=""');
    expect(toggleOf(html, "turborepo")).toContain('aria-pressed="true"');
    expect(toggleOf(html, "grill-me")).toContain('aria-pressed="false"');
    expect(skills.match(/>Every skill</gu)).toHaveLength(2);
    expect(skills.indexOf(toggleOf(html, "Every skill"))).toBeLessThan(
      skills.indexOf(toggleOf(html, "turborepo"))
    );
  });

  test("while every skill in a repo is ticked, its single skills show ticked and cannot be toggled", () => {
    const html = render(
      machine({ chosen: { ...HAS, skills: refsOf(["acme/skills"]) } }),
      [GRILL_ME]
    );

    expect(toggleOf(html, "grill-me")).toContain('aria-pressed="true"');
    expect(toggleOf(html, "grill-me")).toContain('disabled=""');
    expect(toggleOf(html, "Every skill")).not.toContain('disabled=""');
  });

  test("says how many skills are chosen, and how many of a repo's when it has several", () => {
    const html = render(
      machine({
        chosen: {
          ...HAS,
          skills: refsOf([
            "acme/skills@grill-me",
            "vercel/turborepo@turborepo",
          ]),
        },
      }),
      [refOf("acme/skills@write-tests")]
    );

    const words = textOf(`<legend${skillsOf(html)}`);

    expect(words).toContain("2 chosen");
    expect(words).toContain("1 of 2 skills chosen");
    expect(words.match(/ of \d+ skills chosen/gu)).toHaveLength(1);
  });

  test("says how many the machine has in place of how many are chosen, once it can say", () => {
    const chosen = { ...HAS, skills: refsOf(["acme/skills@tide-tables"]) };

    const skills = {
      broken: 0,
      count: 124,
      repos: 9,
      unlisted: 0,
      unread: 0,
      unseen: {},
      unsourced: 78,
    };

    const older = textOf(`<h2${skillsOf(render(machine({ chosen })))}`);
    const now = textOf(`<h2${skillsOf(render(machine({ chosen, skills })))}`);

    expect(older).toContain("1 chosen");
    expect(older).not.toContain("without a source");
    expect(now).toContain(
      "124 skills, 46 from 9 repos and 78 without a source."
    );
    expect(now).not.toContain("1 chosen");
  });

  test("with no skill anywhere, says so", () => {
    expect(skillsOf(render(machine()))).toContain(
      "No machine has chosen a skill yet."
    );
  });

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

  test("unticking one names it among what Apply removes", () => {
    const m = machine({
      chosen: {
        ...HAS,
        skills: refsOf(["vercel/turborepo", "acme/skills@grill-me"]),
      },
    });

    const state = after([TICK_GRILL_ME], chosenSpec(m));
    const ticks = ticksOf(state, chosenSpec(m));

    expect(ticks?.skills).toEqual(refsOf(["vercel/turborepo"]));
    expect(ticks === null ? null : removalSentence(m, ticks)).toBe(
      "Apply removes acme/skills@grill-me from edge-7. Its settings and data stay."
    );
  });

  test("a machine whose devbox does not name its skills by repo offers none to tick, says why, and keeps its other ticks", () => {
    const html = render(SAYS_NO_SKILLS, [GRILL_ME]);
    const skills = skillsOf(html);

    expect(textOf(`<h2${skills}`)).toContain(
      "edge-7 runs a devbox from before skills were named by repo. Run devbox update on edge-7, then its skills can be chosen here."
    );
    expect(skills).not.toContain("aria-pressed");
    expect(skills).not.toContain("grill-me");
    expect(html.match(/aria-pressed="true"/gu)?.length).toBe(3);
  });

  test("Apply sends such a machine no skills, so it keeps the ones it saved", () => {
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
        { runs: [EARLIER], type: "sending" },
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

const LACKS_SENTENCE =
  "edge-7 chose herdr and Node.js but does not have them. Orca is installed but not running.";

const MARK = /, not (?:installed|running)/u;

const submitOf = (html: string) => {
  const groups =
    /<button(?<attrs>[^>]*)type="submit">(?<inner>.*?)<\/button>/u.exec(
      html
    )?.groups;

  return groups === undefined
    ? undefined
    : { attrs: groups.attrs, label: textOf(groups.inner ?? "") };
};

describe("the Users tab when a machine does not have what it chose", () => {
  test("marks each ticked chip it lacks, says what is missing, and offers to try again", () => {
    const html = render(LACKS);
    const text = textOf(html);

    expect(text).toContain("Node.js, not installed");
    expect(text).toContain("herdr, not installed");
    expect(text).toContain("Orca, not running");
    expect(text).not.toContain("Go, not");
    expect(text).toContain(LACKS_SENTENCE);
    expect(submitOf(html)?.label).toBe("Try again");
    expect(submitOf(html)?.attrs).toContain('aria-disabled="false"');
  });

  test("names what it still has and no longer chose in a quiet line, with no mark and no button for it", () => {
    expect(render(LACKS)).toContain(
      '<p class="text-muted max-w-(--measure) text-sm">Still installed, no longer chosen: Go, Rust.</p>'
    );

    const leftovers = render(
      machine({
        installed: { agents: ["claude", "codex"], tools: ["go", "rust"] },
      })
    );

    expect(textOf(leftovers)).toContain(
      "Still installed, no longer chosen: Rust."
    );
    expect(textOf(leftovers)).not.toContain("does not have");
    expect(submitOf(leftovers)?.label).toBe("Apply");
    expect(submitOf(leftovers)?.attrs).toContain('aria-disabled="true"');
  });

  test("says nothing about it while the machine's newest run still goes", () => {
    const html = render({ ...LACKS, runs: [OURS, EARLIER] });

    expect(textOf(html)).not.toMatch(MARK);
    expect(textOf(html)).not.toContain("does not have");
    expect(textOf(html)).not.toContain("Still installed");
    expect(submitOf(html)?.label).toBe("Apply");
    expect(submitOf(html)?.attrs).toContain('aria-disabled="true"');
  });

  test("says nothing about it while the machine still sets itself up after its run ended, and says so", () => {
    const html = render({
      ...LACKS,
      runs: [done(OURS), EARLIER],
      settingUp: true,
    });

    expect(textOf(html)).not.toMatch(MARK);
    expect(textOf(html)).not.toContain("does not have");
    expect(textOf(html)).toContain("edge-7 is still setting itself up.");
    expect(submitOf(html)?.label).toBe("Apply");
    expect(submitOf(html)?.attrs).toContain('aria-disabled="true"');
  });

  test("on a machine that does not trust this hub, says what is missing and why the button is off", () => {
    const html = render({ ...LACKS, spoke: "untrusted" });

    expect(textOf(html)).toContain(LACKS_SENTENCE);
    expect(textOf(html)).toContain(
      "Apply is off because edge-7 does not trust this hub yet."
    );
    expect(submitOf(html)?.attrs).toContain('aria-disabled="true"');
  });

  test("says nothing about it from the click on Apply until the run ends, then offers to try again", () => {
    const atClick = { ...LACKS, runs: [EARLIER] };
    const atEnd = { ...LACKS, runs: [done(OURS), EARLIER] };

    const sent = applied(setupStart(reportOf(atClick)), [
      { runs: [EARLIER], type: "sending" },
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
    expect(applyLabel(atEnd, ended)).toBe("Try again");
  });

  test("after a failed run, the button that sends the same choice again says so", () => {
    const running = reported(sentWith([EARLIER]), [OURS, EARLIER]);
    const state = reported(running, [failed(OURS), EARLIER]);

    expect(applyLabel(on(WANTS), state)).toBe("Try again");
  });

  test("a machine whose spoke does not say what is installed shows no drift", () => {
    const html = render({ ...LACKS, installed: null });

    expect(textOf(html)).not.toMatch(MARK);
    expect(textOf(html)).not.toContain("does not have");
    expect(submitOf(html)?.label).toBe("Apply");
    expect(submitOf(html)?.attrs).toContain('aria-disabled="true"');
  });

  test("a machine that has what it chose shows no mark, and Apply waits for a change", () => {
    const html = render(
      machine({ installed: { agents: ["claude", "codex"], tools: ["go"] } })
    );

    expect(textOf(html)).not.toMatch(MARK);
    expect(textOf(html)).not.toContain("Still installed");
    expect(submitOf(html)?.label).toBe("Apply");
    expect(submitOf(html)?.attrs).toContain('aria-disabled="true"');
  });
});
