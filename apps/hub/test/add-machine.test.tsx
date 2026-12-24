import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AddMachine,
  AddMachineSheet,
  ArrivalStep,
  CommandStep,
  InstallStep,
} from "@/components/add-machine";
import { InstallProgress } from "@/components/install-log";
import { appendChunk, EMPTY_LOG } from "@/lib/install";
import type { Job } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { INSTALL_URL } from "@/lib/recipe";
import { runOf, sheetReducer, startSheet } from "@/lib/sheet";
import type { Progress, Sheet, SheetEvent } from "@/lib/sheet";
import { refsOf } from "@/lib/skills";

const KEY = "-pub-key-123";

const waiting: Machine = {
  apps: [],
  devbox: null,
  here: false,
  rex: null,
  kind: "computer",
  name: "edge-7",
  spoke: null,
  state: "online",
  t3: null,
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "linux",
  },
  chosen: null,
  installed: null,
  runs: null,
  tunnel: null,
  units: null,
  vitals: null,
};

const installer: Machine = {
  ...waiting,
  here: true,
  name: "edge-1",
  spoke: "trusted",
};

const sheet = (
  enroll: boolean,
  hubKey: string | null = KEY,
  machines: readonly Machine[] = [waiting]
) =>
  renderToStaticMarkup(
    <AddMachineSheet enroll={enroll} hubKey={hubKey} machines={machines} />
  );

describe("Add a machine", () => {
  test("a hub on Cloudflare makes a join code before it shows a command, with the first machine waiting filled in", () => {
    const html = sheet(true);

    expect(html).toContain("Make a command");
    expect(html).toContain('value="edge-7"');
    expect(html).not.toContain(INSTALL_URL);
  });

  test("with no machine of yours that can install, there is no choice: the command", () => {
    const html = sheet(false);

    expect(html).toContain("It runs as you, not root");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain("Install over ssh");
    expect(html).not.toContain(">Install<");
  });

  test("a hub on a machine shows the command at once: install, name, devbox's defaults, and trust in its key", () => {
    const html = sheet(false);

    for (const word of [
      INSTALL_URL,
      "edge-7",
      "claude,codex",
      "go,rust",
      `--trust=${KEY}`,
    ]) {
      expect(html).toContain(word);
    }

    expect(html).not.toContain("--join");
    expect(html).toContain("Copy command");
  });

  test("says in one line what the machine gets, with the picker closed", () => {
    const html = sheet(false);

    expect(html).toContain("Claude Code, Codex and 2 more");
    expect(html).not.toContain("T3 Code");
    expect(html).toMatch(/aria-expanded="false"[^>]*>Change</u);
    expect(html).not.toContain("aria-pressed");
    expect(html).not.toContain("Reset to defaults");
  });

  test("never asks for a password", () => {
    expect(sheet(true)).not.toContain('type="password"');
    expect(sheet(false)).not.toContain('type="password"');
  });

  test("without a hub key, each hub says what to do", () => {
    expect(sheet(true, null)).toContain("HUB_KEY");
    expect(sheet(false, null)).toContain("Update devbox on the hub machine");
    expect(sheet(true, null)).not.toContain("Make a command");
  });
});

const JOB: Job = {
  installer: "edge-1",
  name: "edge-7",
  run: "20261203T101500Z-0a1b2c",
  target: "pun@edge-7.example.com",
};

const LOG = appendChunk(EMPTY_LOG, {
  code: null,
  endedAt: null,
  from: 0,
  lines: ["==> devbox", "==> node"],
  live: null,
  more: false,
  next: 20,
  status: "running",
});

const nothingDispatched = (event: SheetEvent) => {
  expect(event).toBeUndefined();
};

const progress = (phase: Progress) =>
  renderToStaticMarkup(
    <InstallProgress dispatch={nothingDispatched} phase={phase} />
  );

const installed = (phase: Sheet["phase"]) =>
  ({
    ...startSheet("edge-7", "edge-1"),
    phase,
    way: "install",
  }) satisfies Sheet;

const arrived = (at: Sheet) =>
  renderToStaticMarkup(<ArrivalStep dispatch={nothingDispatched} sheet={at} />);

describe("Add a machine from one of yours", () => {
  test("when a machine can install, the way is a choice that starts on the command, with ssh one click away", () => {
    const html = sheet(false, KEY, [waiting, installer]);

    expect(html).toContain('role="radiogroup"');
    expect(html).toMatch(
      /role="radio"[^>]*aria-checked="true"[^>]*>(?:<svg.*?<\/svg>)?One command</u
    );
    expect(html).toMatch(
      /role="radio"[^>]*aria-checked="false"[^>]*>(?:<svg.*?<\/svg>)?Over SSH</u
    );
    expect(html).toContain(INSTALL_URL);
    expect(html).toContain("Copy command");
    expect(html).not.toContain("This works on any machine");
    expect(html).not.toContain(">Install<");
    expect(html).not.toContain("or run this on the machine yourself");
    expect(html).not.toContain("or install it from");
  });

  test("shows the log as it grows, and reads nothing it was not given", () => {
    const html = progress({
      job: JOB,
      kind: "installing",
      log: LOG,
      report: "none",
    });

    expect(html).toContain(
      "edge-1 is installing devbox on pun@edge-7.example.com as edge-7."
    );
    expect(html).toContain('role="log"');
    expect(html.indexOf("==&gt; devbox")).toBeGreaterThan(
      html.indexOf('role="log"')
    );
    expect(html.indexOf("==&gt; node")).toBeGreaterThan(
      html.indexOf("==&gt; devbox")
    );
    expect(html).not.toContain("Open edge-7");
  });

  test("shows a line still being written last, as it stands now", () => {
    const html = progress({
      job: JOB,
      kind: "installing",
      log: { ...LOG, live: "downloading bun 40%" },
      report: "none",
    });

    expect(html.indexOf("downloading bun 40%")).toBeGreaterThan(
      html.indexOf("==&gt; node")
    );
    expect(html.slice(html.indexOf("downloading bun 40%"))).not.toContain(
      "==&gt;"
    );
  });

  test("once devbox is on it, the log says so and the next step waits for the machine, leading nowhere", () => {
    const at: Progress = {
      job: JOB,
      kind: "waiting",
      log: LOG,
      report: "none",
    };

    expect(progress(at)).toContain("devbox is on edge-7.");
    expect(progress(at)).not.toContain("Open edge-7");

    const step = arrived(installed(at));

    expect(step).toContain("Waiting for edge-7 to report…");
    expect(step).not.toContain("Open edge-7");
  });

  test("a machine that never reports after its install does not hold the dialog", () => {
    const at = installed({
      job: JOB,
      kind: "waiting",
      log: LOG,
      report: "none",
    });

    expect(arrived(at)).toContain("Add another machine");
    expect(sheetReducer(at, { type: "back" }).phase.kind).toBe("editing");
  });

  test("a machine of that name that reported all through the install still leads to it, saying the page cannot tell", () => {
    const step = arrived(
      installed({ job: JOB, kind: "waiting", log: LOG, report: "old" })
    );

    expect(step).toContain(
      "A machine named edge-7 already reports to this hub, so this page cannot tell its next report from the last."
    );
    expect(step).toContain("Open edge-7");
  });

  test("an install whose log cannot be read says what is known and where its run shows, and does not hold the dialog", () => {
    const at: Progress = {
      job: JOB,
      kind: "installing",
      log: { ...LOG, misses: 3, trouble: "The hub did not answer in time." },
      report: "none",
    };

    const html = progress(at);

    expect(html).toContain(
      "This page cannot read the install’s log on edge-1, so it cannot say how the install goes. It may still be running. Activity on edge-1’s page shows its run."
    );
    expect(html).not.toContain("is installing devbox");
    expect(html).toContain("The hub did not answer in time.");
    expect(html).toContain("==&gt; node");

    const step = arrived(installed(at));

    expect(step).toContain("Add another machine");
    expect(step).not.toContain("Open edge-7");
    expect(arrived(installed({ ...at, log: LOG }))).not.toContain(
      "Add another machine"
    );
  });

  test("a failed install says why, as an alert, and offers to change and try again", () => {
    const html = progress({
      job: JOB,
      kind: "failed",
      log: LOG,
      reason:
        "The installer on pun@edge-7.example.com stopped with exit code 3.",
    });

    expect(html).toMatch(
      /role="alert"[^>]*>The installer on pun@edge-7.example.com stopped with exit code 3./u
    );
    expect(html).toContain("Change and try again");
  });

  test("once the new machine reports, the dialog leads to it", () => {
    const step = arrived(installed({ job: JOB, kind: "joined", log: LOG }));

    expect(step).toContain("edge-7 reported");
    expect(step).toContain('href="#/machines/edge-7"');
    expect(step).toContain("Open edge-7");
  });
});

const play = (...events: SheetEvent[]) => {
  let at = startSheet("edge-7", "edge-1");

  for (const event of events) {
    at = sheetReducer(at, event);
  }

  return at;
};

const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

const MINTED = {
  code: "made-up-code",
  expiresAt: fromNow(581_000 + 500),
  name: "edge-7",
  url: "https://hub.example.com",
};

const MINT: readonly SheetEvent[] = [
  { ask: 1, type: "minting" },
  { ask: 1, minted: MINTED, type: "minted" },
];

const pasted = (at: Sheet, enroll = true) => {
  const run = runOf(at, KEY, enroll, ["edge-1"]);

  return renderToStaticMarkup(
    <ol>
      <CommandStep
        copyRef={null}
        enroll={enroll}
        fields={null}
        run={run}
        sheet={at}
      />
      <ArrivalStep dispatch={nothingDispatched} sheet={at} />
    </ol>
  );
};

const statusOf = (html: string) => {
  const inside = html.slice(html.indexOf("<output"), html.indexOf("</output>"));

  return inside
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join(" ")
    .split(" ")
    .filter((word) => word !== "")
    .join(" ");
};

describe("Add a machine by its command", () => {
  test("a command with a code says how long the code still works, in steady digits", () => {
    const html = pasted(play(...MINT));

    expect(html).toContain("Run this on edge-7<");
    expect(html).toContain(`--join=${MINTED.code}`);
    expect(html).toMatch(
      /One use · works for <span class="tabular-nums">9:41<\/span> more/u
    );
    expect(statusOf(html)).toBe("");
  });

  test("once copied, waits for the machine under the command, which stays there to copy", () => {
    const html = pasted(
      play(...MINT, { machines: [installer], type: "copied" })
    );

    expect(statusOf(html)).toBe(
      "Waiting for edge-7 to report… Keep this open."
    );
    expect(html).toContain("motion-safe:animate-[working");
    expect(html).toContain(`--join=${MINTED.code}`);
    expect(html).toContain('aria-label="Copy command"');
    expect(html).toContain("9:41");
    expect(html).not.toContain("Open edge-7");
  });

  test("a hub on a machine waits the same way, with no code and no clock", () => {
    const html = pasted(play({ machines: [], type: "copied" }), false);

    expect(statusOf(html)).toContain("Waiting for edge-7 to report…");
    expect(html).not.toContain("works for");
  });

  test("once the machine reports, says so and leads to it", () => {
    const html = pasted(
      play(
        ...MINT,
        { machines: [installer], type: "copied" },
        {
          machines: [installer, { ...waiting, spoke: "trusted" }],
          type: "listed",
        }
      )
    );

    expect(statusOf(html)).toBe("edge-7 reported");
    expect(html).toContain('href="#/machines/edge-7"');
    expect(html).toContain("Open edge-7");
    expect(html).toContain("Add another machine");
    expect(html).not.toContain('type="submit"');
    expect(html).not.toContain(INSTALL_URL);
    expect(html).not.toContain("works for");
    expect(html).not.toContain("motion-safe:animate-");
  });

  test("a machine of that name that already reports says the page cannot tell, and still leads to it", () => {
    const html = pasted(
      play(...MINT, {
        machines: [{ ...waiting, spoke: "trusted" }],
        type: "copied",
      })
    );

    expect(statusOf(html)).toBe(
      "A machine named edge-7 already reports to this hub, so this page cannot tell its next report from the last."
    );
    expect(html).toContain("Open edge-7");
    expect(html).not.toContain('type="submit"');
    expect(html).not.toContain("motion-safe:animate-");
  });

  test("a code that ran out says the command expired, and makes a new one in one click", () => {
    for (const at of [
      play(...MINT, { code: MINTED.code, type: "expired" }),
      play(
        ...MINT,
        { machines: [], type: "copied" },
        { code: MINTED.code, type: "expired" }
      ),
    ]) {
      const html = pasted(at);

      expect(html).toMatch(
        /role="alert">This command expired. Each code works once, for ten minutes./u
      );
      expect(html).toMatch(/type="submit">Make a new command</u);
      expect(html).not.toContain(INSTALL_URL);
      expect(html).not.toContain(MINTED.code);
    }
  });
});

const installing = (phase: Sheet["phase"]) =>
  renderToStaticMarkup(
    <InstallStep
      dispatch={nothingDispatched}
      fields={null}
      installers={["edge-1"]}
      run={{ kind: "fix", problems: {} }}
      sheet={installed(phase)}
    />
  );

describe("the install step", () => {
  test("offers to install until the install starts, then shows its log in the button's place", () => {
    expect(installing({ failure: null, kind: "editing" })).toMatch(
      /type="submit">Install</u
    );

    for (const html of [
      installing({ job: JOB, kind: "installing", log: LOG, report: "none" }),
      installing({ job: JOB, kind: "joined", log: LOG }),
    ]) {
      expect(html).not.toContain('type="submit"');
      expect(html).toContain('role="log"');
    }
  });
});

const openSheet = (machines: readonly Machine[]) => {
  const page = new DOMParser().parseFromString(
    renderToStaticMarkup(
      <AddMachine enroll hubKey={KEY} machines={machines} />
    ),
    "text/html"
  );

  const form = page.querySelector("form");

  const close = [...page.querySelectorAll("button")].find(
    ({ textContent }) => textContent === "Close"
  );

  return {
    close,
    form,
    dialog: page.querySelector("dialog"),
    steps: [...page.querySelectorAll("h3")].map(
      ({ textContent }) => textContent
    ),
    submit: page.querySelector<HTMLButtonElement>('button[type="submit"]'),
    title: page.querySelector("h2"),
  };
};

describe("the open dialog", () => {
  beforeAll(() => {
    GlobalRegistrator.register({ url: "https://hub.example.com/" });
  });

  afterAll(async () => {
    await GlobalRegistrator.unregister();
  });

  test("is named by its title, with two numbered steps, a button that submits the form, and Close outside it", () => {
    const { close, dialog, form, steps, submit, title } = openSheet([
      waiting,
      installer,
    ]);

    expect(title?.textContent).toBe("Add a machine");
    expect(dialog?.getAttribute("aria-labelledby")).toBe(title?.id ?? "");
    expect(steps).toEqual(["Run this on edge-7", "It reports to this hub"]);
    expect(submit?.textContent).toBe("Make a command");
    expect(submit?.form).toBe(form);
    expect(form?.contains(title ?? null)).toBe(false);
    expect(close?.type).toBe("button");
    expect(form?.contains(close ?? null)).toBe(false);
  });
});

let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

const press = async (name: string) => {
  const button = [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent?.startsWith(name)
  );

  await step(() => {
    button?.click();
  });
};

const mount = async (machines: readonly Machine[]) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(
      <AddMachineSheet enroll={false} hubKey={KEY} machines={machines} />
    );
  });
};

const line = () =>
  document.querySelector('p[aria-live="polite"]')?.textContent ?? "";

const command = () => document.querySelector("code")?.textContent ?? "";

describe("what the machine gets", () => {
  beforeAll(() => {
    GlobalRegistrator.register({ url: "https://hub.example.com/" });
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  });

  afterEach(async () => {
    await step(() => {
      root?.unmount();
    });
    root = null;
    document.body.replaceChildren();
  });

  afterAll(async () => {
    await GlobalRegistrator.unregister();
  });

  test("Change opens every agent, app and tool in place, devbox's defaults pressed, and a tick changes the line and the command", async () => {
    await mount([waiting]);
    await press("Change");

    expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(4);
    expect(document.querySelectorAll('[aria-pressed="false"]')).toHaveLength(
      20
    );
    expect(
      [...document.querySelectorAll('[aria-pressed="true"]')].some(
        ({ textContent }) => textContent?.startsWith("T3 Code")
      )
    ).toBe(false);
    expect(command()).toContain(" --apps none ");
    expect(document.body.textContent).toContain(
      "No machine has chosen a skill yet."
    );
    expect(document.body.textContent).not.toContain("Reset to defaults");

    await press("Node.js");

    expect(line()).toBe("Claude Code, Codex and 3 more");
    expect(command()).toContain("--tools node,go,rust");
    expect(document.body.textContent).toContain("Reset to defaults");

    await press("Reset to defaults");

    expect(line()).toBe("Claude Code, Codex and 2 more");
    expect(command()).toContain("--apps none --tools go,rust");

    await press("Done");

    expect(document.querySelector('[aria-pressed="true"]')).toBeNull();
  });

  test("a failed try in one way leaves the other way's fields unmarked", async () => {
    await mount([installer]);
    await press("Make a command");

    expect(document.body.textContent).toContain("A name is letters");

    await press("Over SSH");

    expect(document.body.textContent).not.toContain("A user is letters");
    expect(document.body.textContent).not.toContain("A host is a name");
  });

  test("offers the skills the fleet chose, with none ticked", async () => {
    await mount([
      waiting,
      {
        ...installer,
        chosen: {
          agents: [],
          apps: [],
          tools: [],
          skills: refsOf(["vercel/turborepo@turborepo", "acme/skills"]),
        },
      },
    ]);
    await press("Change");

    const skills = [...document.querySelectorAll("fieldset")].find(
      (group) => group.querySelector("legend")?.textContent === "Skills"
    );

    const rows = [...(skills?.querySelectorAll("li") ?? [])].map(
      ({ textContent }) => textContent ?? ""
    );

    expect(rows.some((row) => row.startsWith("vercel/turborepo"))).toBe(true);
    expect(rows.some((row) => row.startsWith("acme/skills"))).toBe(true);
    expect(skills?.querySelectorAll('[aria-pressed="false"]')).toHaveLength(2);
    expect(skills?.querySelector('[aria-pressed="true"]')).toBeNull();
  });
});
