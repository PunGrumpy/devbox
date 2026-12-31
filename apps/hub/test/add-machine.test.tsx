import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

import {
  AddMachineSheet,
  ArrivalStep,
  CommandStep,
  InstallStep,
} from "@/components/add-machine";
import { addPart } from "@/components/add-own";
import { getsPart } from "@/components/gets-part";
import { InstallProgress } from "@/components/install-log";
import { appendChunk, EMPTY_LOG } from "@/lib/install";
import type { Job } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { INSTALL_URL } from "@/lib/recipe";
import { runOf, sheetReducer, startSheet } from "@/lib/sheet";
import type { Progress, Sheet, SheetEvent } from "@/lib/sheet";
import { refsOf } from "@/lib/skills";

import { machine } from "./support/machine";
import { textOf } from "./support/markup";
import { settle, step } from "./support/step";

const KEY = "-pub-key-123";

const waiting: Machine = machine("edge-7", {
  kind: "computer",
  spoke: null,
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "linux",
  },
});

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

describe("A machine I code on", () => {
  test("a hub on Cloudflare makes a join code before it shows a command, with the first machine waiting filled in", () => {
    const html = sheet(true);

    expect(html).toContain("Make the command");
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

  test("a hub on Cloudflare says what root runs there, that it asks first, and what the hub may ask root for", () => {
    const html = sheet(true);

    expect(html).toContain(
      "On Linux with systemd it then asks whether to install devboxd, which runs as root"
    );
    expect(html).toContain(
      "T3 Code, the agents and the tools run as you, not root"
    );
    expect(html).toContain("On this machine the hub may run projects");
    expect(html).toContain('aria-label="Change what the hub may do there"');
  });

  test("a hub on a machine, which reaches no devboxd, says nothing of root's", () => {
    const html = sheet(false);

    expect(html).not.toContain("devboxd");
    expect(html).not.toContain("On this machine the hub may");
  });

  test("a hub on a machine shows the command at once: install, name, nothing else to install, and trust in its key", () => {
    const html = sheet(false);

    for (const word of [INSTALL_URL, "edge-7", `--trust=${KEY}`]) {
      expect(html).toContain(word);
    }

    expect(textOf(html)).toContain(
      "--agents none --apps none --tools none --skills none"
    );

    expect(html).not.toContain("--join");
    expect(html).toContain("Copy command");
  });

  test("says in one line what the machine gets, and lists nothing that it does not", () => {
    const html = sheet(false);

    expect(html).toContain("devbox alone");
    expect(html).toContain(
      "The machine gets devbox and its shell, and reports to this hub."
    );
    expect(html).not.toContain("T3 Code");
    expect(html).not.toContain("aria-pressed");
    expect(html).not.toContain("Take all out");
  });

  test("never asks for a password", () => {
    expect(sheet(true)).not.toContain('type="password"');
    expect(sheet(false)).not.toContain('type="password"');
  });

  test("without a hub key, no hub offers to make the command", () => {
    expect(sheet(false, null)).not.toContain("Make the command");
    expect(sheet(true, null)).not.toContain("Make the command");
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
  renderToStaticMarkup(
    <ArrivalStep dispatch={nothingDispatched} enroll sheet={at} />
  );

describe("A machine I code on, from one of yours", () => {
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

    const arrival = arrived(installed(at));

    expect(arrival).toContain("Waiting for edge-7 to connect…");
    expect(arrival).not.toContain("Open edge-7");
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
    const arrival = arrived(
      installed({ job: JOB, kind: "waiting", log: LOG, report: "old" })
    );

    expect(arrival).toContain(
      "A machine named edge-7 is connected to this hub already, so this page cannot tell the new one from it."
    );
    expect(arrival).toContain("Open edge-7");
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

    const arrival = arrived(installed(at));

    expect(arrival).toContain("Add another machine");
    expect(arrival).not.toContain("Open edge-7");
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
    const arrival = arrived(installed({ job: JOB, kind: "joined", log: LOG }));

    expect(arrival).toContain("edge-7 is connected");
    expect(arrival).toContain('href="#/machines/edge-7"');
    expect(arrival).toContain("Open edge-7");
  });
});

const play = (...events: SheetEvent[]) => {
  let at = startSheet("edge-7", "edge-1");

  for (const event of events) {
    at = sheetReducer(at, event);
  }

  return at;
};

const NOW = Date.parse("2026-12-03T10:15:00Z");

const MINTED = {
  code: "made-up-code",
  expiresAt: new Date(NOW + 581_000).toISOString(),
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
      <ArrivalStep dispatch={nothingDispatched} enroll={enroll} sheet={at} />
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

describe("A machine I code on, by its command", () => {
  beforeEach(() => {
    setSystemTime(NOW);
  });

  afterEach(() => {
    setSystemTime();
  });

  test("a command with a code says how long the code still works, in steady digits", () => {
    const html = pasted(play(...MINT));

    expect(html).toContain("Run this on edge-7<");
    expect(textOf(html)).toContain(`DEVBOX_JOIN=${MINTED.code} sh -s -- up`);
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
      "Waiting for edge-7 to connect… Keep this open."
    );
    expect(html).toContain("motion-safe:animate-[working");
    expect(textOf(html)).toContain(`DEVBOX_JOIN=${MINTED.code} sh -s -- up`);
    expect(html).toContain('aria-label="Copy command"');
    expect(html).toContain("9:41");
    expect(html).not.toContain("Open edge-7");
  });

  test("a hub on a machine waits the same way, with no code and no clock", () => {
    const html = pasted(play({ machines: [], type: "copied" }), false);

    expect(statusOf(html)).toContain("Waiting for edge-7 to connect…");
    expect(statusOf(html)).toContain("edge-7 has to be on your tailnet");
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

    expect(statusOf(html)).toBe("edge-7 is connected");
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
      "A machine named edge-7 is connected to this hub already, so this page cannot tell the new one from it."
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
      machines={[]}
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

let root: Root | null = null;

const press = async (name: string, isFocused = false) => {
  const target = [...document.querySelectorAll("button")].find((each) =>
    (each.getAttribute("aria-label") ?? each.textContent).startsWith(name)
  );

  await step(() => {
    if (isFocused) {
      target?.focus();
    }

    target?.click();
  });
};

const show = async (machines: readonly Machine[]) => {
  await step(() => {
    root?.render(
      <AddMachineSheet enroll={false} hubKey={KEY} machines={machines} />
    );
  });
};

const mount = async (machines: readonly Machine[]) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);
  await show(machines);
};

const line = () =>
  document.querySelector('p[aria-live="polite"]')?.textContent ?? "";

const command = () => document.querySelector("code")?.textContent ?? "";

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name
  );

const tick = async (name: string) => {
  await step(() => {
    [...document.querySelectorAll<HTMLElement>("dialog label")]
      .find(({ textContent }) => textContent.startsWith(name))
      ?.querySelector("input")
      ?.click();
  });
};

const add = async (name: string) => {
  await press("Add");
  await settle();
  await tick(name);
  await press("Add 1");
};

const chips = () =>
  [...document.querySelectorAll("dd li")].map(({ textContent }) =>
    textContent.trim()
  );

describe("what the machine gets", () => {
  beforeAll(() => {
    GlobalRegistrator.register({
      settings: {
        fetch: {
          interceptor: {
            beforeAsyncRequest: async ({ window }) =>
              await Promise.resolve(new window.Response(null, { status: 503 })),
          },
        },
      },
      url: "https://hub.example.com/",
    });
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  });

  beforeAll(async () => {
    await getsPart.ask();
    await addPart().ask();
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

  test("Add changes the line, the chips and the command, and one press takes a thing out again", async () => {
    await mount([waiting]);

    expect(command()).toContain(" --apps none ");
    expect(chips()).toEqual([]);
    expect(button("Take all out")).toBeUndefined();

    await add("Node.js");

    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(line()).toBe("Node.js");
    expect(chips()).toEqual(["Node.js"]);
    expect(command()).toContain("--tools node ");

    await add("T3 Code");

    expect(document.body.textContent).toContain(
      "T3 Code needs a coding agent, and none is chosen."
    );

    await press("Add");
    await settle();
    await tick("Codex");
    await tick("Zig");
    await press("Add 2");

    expect(document.body.textContent).not.toContain("none is chosen");
    expect(chips()).toEqual(["Codex", "T3 Code", "Node.js", "Zig"]);

    await press("Take Node.js out", true);

    expect(chips()).toEqual(["Codex", "T3 Code", "Zig"]);
    expect(command()).toContain("--agents codex --apps t3 --tools zig ");
    expect(document.activeElement).toBe(button("Take Zig out") ?? null);

    await press("Take all out", true);

    expect(document.activeElement).toBe(button("Add") ?? null);
    expect(line()).toBe("devbox alone");
    expect(command()).toContain("--agents none --apps none --tools none");
    expect(chips()).toEqual([]);
  });

  test("a failed try in one way leaves the other way's fields unmarked", async () => {
    await mount([installer]);
    await press("Make the command");

    expect(document.body.textContent).toContain("A name is letters");

    await press("Over SSH");

    expect(document.body.textContent).not.toContain("A user is letters");
    expect(document.body.textContent).not.toContain("A host is a name");
  });

  test("offers the skills your machines have, with none ticked", async () => {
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
    await press("Add");
    await settle();

    const rows = [...document.querySelectorAll("dialog label")].map(
      ({ textContent }) => textContent.replaceAll(/\s+/gu, " ").trim()
    );

    expect(rows).toContain("turborepo vercel/turborepo on edge-1");
    expect(rows).toContain("skills acme/skills, every skill on edge-1");
    expect(document.querySelectorAll("dialog :checked")).toHaveLength(0);
  });

  test("a skill is a chip too, and the last of its kind to go out leaves the keyboard on Add", async () => {
    await mount([
      waiting,
      {
        ...installer,
        chosen: {
          agents: [],
          apps: [],
          tools: ["node"],
          skills: refsOf(["acme/skills@knots"]),
        },
      },
    ]);
    await add("knots");
    await add("Node.js");

    expect(chips()).toEqual(["Node.js", "knots"]);
    expect(command()).toContain("--skills acme/skills@knots");

    await press("Take knots from acme/skills out", true);

    expect(chips()).toEqual(["Node.js"]);
    expect(command()).toContain("--skills none");
    expect(document.activeElement).toBe(button("Add") ?? null);
  });

  test("Add stands beside the form, and does not offer what the machine gets already", async () => {
    await mount([waiting]);
    await add("Node.js");
    await press("Add");
    await settle();

    expect(document.querySelector("form dialog")).toBeNull();
    expect(document.querySelector("dialog")?.textContent).not.toContain(
      "Node.js"
    );
  });

  test("Add shuts once the machine is there, since nothing can go in its command any more", async () => {
    await mount([waiting]);
    await press("Copy");
    await settle();
    await press("Add");
    await settle();

    expect(document.querySelector("dialog[open]")).not.toBeNull();

    await show([{ ...installer, name: "edge-7" }]);
    await settle();

    expect(document.body.textContent).toContain("edge-7 is connected");
    expect(document.querySelector("dialog[open]")).toBeNull();
  });
});
