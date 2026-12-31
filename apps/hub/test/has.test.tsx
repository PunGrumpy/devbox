import { afterEach, describe, expect, test } from "bun:test";

import { act } from "react";

import { addPart } from "@/components/add-own";
import { hasPart } from "@/components/has-part";
import type { Machine, Run } from "@/lib/machines";
import { SEARCH_PAUSE_MS } from "@/lib/skill-search";

import { agree, button, press, question } from "./support/buttons";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { refOf } from "./support/skills";
import { settle, settledStep, step } from "./support/step";
import { typeIn } from "./support/type-in";

const HERE = "#/machines/edge-7/users";

// WARNING: only the first page of a file would show them on their way.
await hasPart.ask();

await addPart().ask();

const FOUND = {
  skills: [
    { installs: 96_100, ref: "marlowe/kit@knots" },
    { installs: 1, ref: "acme/skills@tide-tables" },
  ],
};

const REFUSED = "a run a hub asked for is still going here";

let sent: unknown[] = [];
let isRefused = false;
let held: PromiseWithResolvers<undefined> | null = null;

const runId = (count: number) => `20261202T10200${count}000Z-new000`;

const RUN = {
  endedAt: null,
  id: runId(1),
  startedAt: "2026-12-02T10:20:00.000Z",
  status: "running",
  tail: [],
  what: "apply",
} satisfies Run;

const UNTOLD = { list: null, others: [], state: "untold" };

const { show } = livePage(1280, 900, async (path, { body }) => {
  if (path === "/api/machines/edge-7/apply") {
    sent.push(JSON.parse(body));
    await held?.promise;

    return isRefused
      ? { body: JSON.stringify({ error: REFUSED }), status: 409 }
      : { body: JSON.stringify({ run: runId(sent.length) }), status: 202 };
  }

  if (path === "/api/machines/edge-7/skills") {
    return { body: JSON.stringify(UNTOLD), status: 200 };
  }

  return path === "/api/skills"
    ? { body: JSON.stringify(FOUND), status: 200 }
    : null;
});

afterEach(() => {
  sent = [];
  isRefused = false;
  held = null;
});

const CHOSEN = {
  agents: ["claude"],
  apps: ["t3", "rex"],
  skills: [refOf("acme/skills@tide-tables")],
  tools: ["node", "go"],
} satisfies NonNullable<Machine["chosen"]>;

const has = (over: Partial<Machine> = {}) =>
  machine("edge-7", {
    apps: [{ id: "rex", running: true, version: "0.4.1" }],
    chosen: CHOSEN,
    installed: { agents: ["claude", "codex"], tools: ["node", "go", "rust"] },
    t3: {
      environmentId: "env-1",
      label: "edge-7",
      latencyMs: 12,
      link: null,
      url: null,
      version: "0.9.4",
    },
    ...over,
  });

const panel = () =>
  [...document.querySelectorAll("section")].find(
    (each) => each.querySelector("h2")?.textContent === "What edge-7 has"
  );

const heads = () => [
  ...(panel()?.querySelectorAll<HTMLElement>("button[aria-expanded]") ?? []),
];

const lines = () =>
  heads().flatMap((head) =>
    head.hasAttribute("aria-haspopup") ? [] : [head.textContent]
  );

const said = () => panel()?.textContent ?? "";

const open = async (label: string) => {
  await settledStep(() => {
    heads()
      .find(({ textContent }) => textContent?.startsWith(label))
      ?.click();
  });
};

const listOf = (label: string) =>
  [...(panel()?.querySelectorAll(`ul[aria-label="${label}"] > li`) ?? [])].map(
    ({ textContent }) => textContent
  );

const choose = async (label: string) => {
  await settledStep(() => {
    [...document.querySelectorAll<HTMLElement>("[role=menuitem]")]
      .find(({ textContent }) => textContent === label)
      ?.click();
  });
  await settledStep();
};

const takeOff = async (name: string) => {
  await press(`More actions for ${name}`);
  await choose("Take it off…");
};

const dialog = () => document.querySelector("dialog[open]");

const offers = () =>
  [...(dialog()?.querySelectorAll("label:has([type=checkbox])") ?? [])].map(
    ({ textContent }) => textContent.replaceAll(/\s+/gu, " ").trim()
  );

const pick = async (name: string) => {
  await settledStep(() => {
    [...(dialog()?.querySelectorAll<HTMLElement>("label") ?? [])]
      .find(({ textContent }) => textContent?.startsWith(name))
      ?.querySelector("input")
      ?.click();
  });
};

const openAdd = async () => {
  await press("Add");
  await settle();
};

const find = async (text: string) => {
  await step(() => {
    typeIn(dialog()?.querySelector("input[type=text]") ?? null, text);
  });
  await act(async () => {
    await Bun.sleep(SEARCH_PAUSE_MS + 50);
  });
  await settle();
};

describe("what a machine has", () => {
  test("is a line each for its agents, apps, tools and skills, and what it lacks is not there", async () => {
    await show(HERE, [has()]);

    expect(lines()).toEqual([
      "Agents 2 Claude Code and 1 that devbox did not install",
      "Apps 2 T3 Code and Rex",
      "Tools 3 Node.js, Go and 1 that devbox did not install",
      "Skills 1 tide-tables from acme/skills",
    ]);
    expect(said()).not.toContain("Codex");
    expect(said()).not.toContain("Terraform");
  });

  test("opens in place to each thing, and what devbox did not install says so and cannot be taken off", async () => {
    await show(HERE, [has()]);
    await open("Agents");
    await open("Apps");

    expect(listOf("Agents")).toEqual(["Claude Code", "Codexnot by devbox"]);
    expect(listOf("Apps")).toEqual(["T3 Code0.9.4", "Rex0.4.1"]);
    expect(button("More actions for Claude Code")).toBeDefined();
    expect(button("More actions for Codex")).toBeUndefined();
  });

  test("names what is there where devbox installed none of it", async () => {
    await show(HERE, [has({ chosen: { ...CHOSEN, tools: [] } })]);

    expect(lines()[2]).toBe(
      "Tools 3 Node.js and 2 that devbox did not install"
    );

    await show(HERE, [
      has({
        chosen: { ...CHOSEN, tools: [] },
        installed: { agents: ["claude"], tools: ["go", "rust"] },
      }),
    ]);

    expect(lines()[2]).toBe("Tools 2 Go and Rust, not by devbox");
  });

  test("keeps what is shut away from the keyboard and a screen reader", async () => {
    await show(HERE, [has()]);
    await open("Agents");

    const list = panel()?.querySelector('ul[aria-label="Agents"]');

    expect(list?.closest("[inert]")).toBeNull();

    await open("Agents");

    expect(heads()[0]?.getAttribute("aria-expanded")).toBe("false");
    expect(list?.closest("[inert]")).not.toBeNull();
  });

  test("a row with nothing in it is not there, and a machine with nothing says what it is for", async () => {
    const none = { agents: [], apps: [], skills: [], tools: [] };

    const bare = has({
      apps: [],
      installed: { agents: [], tools: [] },
      t3: null,
    });

    await show(HERE, [{ ...bare, chosen: none }]);

    expect(lines()).toEqual([]);
    expect(said()).toContain("Nothing but devbox. edge-7 shows its numbers");
    expect(button("Add")).toBeDefined();
    expect(said()).toContain("Add an agent, a tool or a skill");

    await show(HERE, [{ ...bare, chosen: none, spoke: "untrusted" }]);

    expect(said()).not.toContain("Add an agent");

    await show(HERE, [
      {
        ...bare,
        chosen: { ...none, tools: ["go"] },
        installed: { agents: [], tools: ["go"] },
      },
    ]);

    expect(lines()).toEqual(["Tools 1 Go"]);
  });

  test("Skills counts what is on the machine, and names the chosen ones", async () => {
    await show(HERE, [
      has({
        skills: {
          broken: 0,
          count: 124,
          repos: 9,
          rev: "a1b2c3d4e5f6",
          unlisted: 0,
          unread: 0,
          unseen: {},
          unsourced: 78,
        },
      }),
    ]);
    await open("Skills");

    expect(lines().at(-1)).toBe(
      "Skills 124 46 from 9 repos and 78 without a source."
    );
    expect(said()).toContain(
      "The hub is asking edge-7 for its skills. Until then the page cannot name them."
    );
    expect(listOf("Chosen skills")).toEqual(["tide-tablesacme/skills"]);
  });

  test("an app from a newer devbox goes by its id and is left alone", async () => {
    await show(HERE, [
      has({ apps: [{ id: "tidepool", running: true, version: null }] }),
    ]);
    await open("Apps");

    expect(listOf("Apps")).toEqual(["T3 Code0.9.4", "tidepool"]);
    expect(button("More actions for tidepool")).toBeUndefined();
  });
});

const isShut = () => {
  expect(button("Add")).toBeUndefined();
  expect(button("More actions for Claude Code")).toBeUndefined();
};

describe("a machine that cannot be changed now", () => {
  test("says since when it is off, and shows what it had", async () => {
    await show(HERE, [
      has({
        lastHeard: new Date(Date.now() - 2 * 3_600_000).toISOString(),
        state: "offline",
        t3: null,
      }),
    ]);
    await open("Agents");

    expect(said()).toContain("As it was 2h ago");
    expect(lines()[1]).toBe("Apps 2 T3 Code and Rex");
    isShut();
  });

  test("says that it does not trust the hub, and what makes it", async () => {
    await show(HERE, [has({ spoke: "untrusted" })]);
    await open("Agents");

    expect(said()).toContain("edge-7 does not trust this hub yet");
    expect(said()).toContain("--trust=pub-key-123");
    isShut();
  });

  test("says which devbox it runs when that one is too old to say anything", async () => {
    await show(HERE, [has({ chosen: null })]);

    expect(document.body.textContent).toContain(
      "edge-7 runs an older devbox. Run devbox update on edge-7, then its users, and what is installed for them, show here."
    );

    await show(HERE, [has({ chosen: null, spoke: null })]);

    expect(document.body.textContent).toContain(
      "once its daemon answers the hub."
    );
    isShut();
  });
});

describe("an older devbox", () => {
  test("that says only what was chosen shows that, and says so", async () => {
    await show(HERE, [has({ installed: null })]);

    expect(lines()[0]).toBe("Agents 1 Claude Code");
    expect(said()).toContain(
      "edge-7 runs an older devbox. Run devbox update on edge-7, then what is installed shows here and every skill on it shows here."
    );
  });

  test("from before T3 Code was an app keeps it, and is sent no word of it", async () => {
    await show(HERE, [has({ chosen: { ...CHOSEN, apps: ["rex"] } })]);
    await open("Apps");

    expect(listOf("Apps")).toEqual(["T3 Code0.9.4", "Rex0.4.1"]);
    expect(button("More actions for T3 Code")).toBeUndefined();
    expect(said()).toContain(
      "then T3 Code can be taken off here and every skill on it shows here."
    );
  });

  test("from before skills had repos offers none", async () => {
    await show(HERE, [has({ chosen: { ...CHOSEN, skills: null } })]);

    expect(lines()).toHaveLength(3);
    expect(said()).toContain(
      "Run devbox update on edge-7, then skills can be added here and every skill on it shows here."
    );

    await openAdd();

    expect(dialog()?.textContent).not.toContain("skills.sh");
  });
});

describe("Take it off", () => {
  test("asks first, sends the rest of what was chosen, and says how it goes", async () => {
    await show(HERE, [has()]);
    await open("Tools");
    await takeOff("Go");

    expect(question()?.textContent).toContain(
      "Take Go off edge-7? Its settings and data stay."
    );
    expect(sent).toEqual([]);

    await agree();

    expect(sent).toEqual([{ ...CHOSEN, tools: ["node"] }]);
    expect(said()).toContain("edge-7 is setting itself up.Go is coming off.");
    expect(listOf("Tools")).toContain("Gocoming off");
    expect(document.activeElement?.textContent).toStartWith("Tools");
  });

  test("a refusal keeps the change in the page, to try again or to drop", async () => {
    isRefused = true;
    await show(HERE, [has()]);
    await open("Skills");
    await takeOff("tide-tables");
    await agree();

    expect(said()).toContain(REFUSED);
    expect(said()).toContain(
      "tide-tables from acme/skills is not taken off yet."
    );

    await press("Try again");

    expect(sent).toHaveLength(2);

    await press("More actions for what is missing");
    await choose("Drop the change");

    expect(said()).not.toContain("not taken off yet");
    expect(button("Try again")).toBeUndefined();
    expect(sent).toHaveLength(2);
  });
});

const NO_GO = { ...CHOSEN, tools: ["node"] } satisfies Machine["chosen"];

const NOR_REX = { ...NO_GO, apps: ["t3"] } satisfies Machine["chosen"];

const WITHOUT_GO = {
  agents: ["claude", "codex"],
  tools: ["node", "rust"],
} satisfies Machine["installed"];

const goes = (over: Partial<Machine> = {}) => has({ runs: [RUN], ...over });

const ended = (status: string, over: Partial<Machine> = {}) =>
  has({
    chosen: NO_GO,
    installed: WITHOUT_GO,
    runs: [{ ...RUN, endedAt: RUN.startedAt, status }],
    ...over,
  });

const takeBoth = async () => {
  await show(HERE, [has()]);
  await open("Tools");
  await open("Apps");
  await takeOff("Go");
  await agree();
  await takeOff("Rex");
  await agree();
};

const NEXT =
  "Go is coming off. Rex comes off next. Stay on edge-7's page until then, or what waits is lost.";

describe("a change pressed while one is on its way", () => {
  test("while the hub is asked, waits, and goes by itself once the first ended well", async () => {
    held = Promise.withResolvers<undefined>();
    await takeBoth();

    expect(sent).toEqual([NO_GO]);
    expect(said()).toContain(NEXT);
    expect(button("Try again")).toBeUndefined();

    held.resolve(undefined);
    await settle();
    await show(HERE, [goes()]);

    expect(sent).toHaveLength(1);
    expect(said()).toContain(NEXT);

    await show(HERE, [ended("ok")]);
    await settle();

    expect(sent).toEqual([NO_GO, NOR_REX]);
    expect(said()).toContain("edge-7 is setting itself up.Rex is coming off.");
  });

  test("while the machine works, waits too, and the first keeps its log", async () => {
    await takeBoth();

    expect(sent).toEqual([NO_GO]);
    expect(said()).toContain(`edge-7 is setting itself up.${NEXT}`);
    expect(said()).toContain("Log of the run");
    expect(listOf("Tools")).toContain("Gocoming off");
    expect(listOf("Apps")).toContain("Rex0.4.1, comes off next");

    await show(HERE, [ended("ok")]);
    await settle();

    expect(sent).toEqual([NO_GO, NOR_REX]);
  });

  test("three presses make one request for the last two, whether they add or take off", async () => {
    await takeBoth();
    await openAdd();
    await pick("Zig");
    await press("Add 1");

    expect(said()).toContain("Go is coming off. Zig is added next. Rex comes");
    expect(sent).toHaveLength(1);

    await show(HERE, [ended("ok")]);
    await settle();

    expect(sent).toEqual([NO_GO, { ...NOR_REX, tools: ["node", "zig"] }]);
  });

  test("does not go by itself after a run that failed, and all of it can be tried again or dropped", async () => {
    await takeBoth();
    await show(HERE, [ended("failed", { installed: has().installed })]);
    await settle();

    expect(sent).toEqual([NO_GO]);
    expect(said()).toContain("edge-7 could not set itself up.");
    expect(said()).toContain("Rex and Go are not taken off yet.");

    await press("More actions for what is missing");

    expect(document.body.textContent).toContain("Drop the change");

    await press("Try again");

    expect(sent).toEqual([NO_GO, NOR_REX]);
    expect(said()).toContain("Rex and Go are coming off.");
  });

  test("does not go by itself when the first was refused", async () => {
    held = Promise.withResolvers<undefined>();
    isRefused = true;
    await takeBoth();
    held.resolve(undefined);
    await settle();

    expect(sent).toEqual([NO_GO]);
    expect(said()).toContain(REFUSED);
    expect(said()).toContain("Rex and Go are not taken off yet.");
    expect(button("Try again")).toBeDefined();
  });

  test("can be dropped, and the one that goes still goes", async () => {
    await takeBoth();
    await press("Drop what waits");

    expect(said()).toContain("edge-7 is setting itself up.Go is coming off.");
    expect(said()).not.toContain("next");
    expect(listOf("Apps")).toContain("Rex0.4.1");
    expect(document.activeElement).toBe(button("Add") ?? null);

    await show(HERE, [ended("ok")]);
    await settle();

    expect(sent).toEqual([NO_GO]);
    expect(said()).not.toContain("yet");
  });

  test("can be dropped while the hub is asked, and the keyboard ends up on Add", async () => {
    held = Promise.withResolvers<undefined>();
    await takeBoth();
    await press("Drop what waits");

    expect(document.activeElement?.textContent).toContain("Applying…");

    held.resolve(undefined);
    await settle();

    expect(sent).toEqual([NO_GO]);
    expect(said()).not.toContain("next");
    expect(document.activeElement).toBe(button("Add") ?? null);
  });

  test("can be a skill, which keeps its place until it is off", async () => {
    await show(HERE, [has()]);
    await open("Tools");
    await open("Skills");
    await takeOff("Go");
    await agree();
    await takeOff("tide-tables");
    await agree();

    expect(sent).toHaveLength(1);
    expect(said()).toContain(
      "Go is coming off. tide-tables from acme/skills comes off next."
    );

    await show(HERE, [ended("ok")]);
    await settle();
    await show(HERE, [goes({ chosen: { ...NO_GO, skills: [] } })]);

    expect(sent).toEqual([NO_GO, { ...NO_GO, skills: [] }]);
    expect(listOf("Chosen skills").join(" ")).toContain("coming off");
    expect(said()).toContain("tide-tables from acme/skills is coming off.");
  });

  test("says before it is agreed to that it waits", async () => {
    await show(HERE, [has()]);
    await open("Tools");
    await open("Apps");
    await takeOff("Go");
    await agree();
    await takeOff("Rex");

    expect(document.body.textContent).toContain(
      "It waits until the change on its way is done."
    );
  });

  test("is left to the person when the machine is off by then", async () => {
    await takeBoth();
    await show(HERE, [ended("ok", { state: "offline" })]);
    await settle();
    await show(HERE, [ended("ok")]);
    await settle();

    expect(sent).toHaveLength(1);
    expect(said()).toContain("Rex is not taken off yet.");
    expect(button("Try again")).toBeDefined();
  });

  test("holds while the machine still sets itself up after the run", async () => {
    await takeBoth();
    await show(HERE, [ended("ok", { settingUp: true })]);
    await settle();

    expect(sent).toHaveLength(1);
    expect(said()).toContain("Rex comes off next.");

    await show(HERE, [ended("ok")]);
    await settle();

    expect(sent).toHaveLength(2);
  });

  test("is left to the person when somebody else changed the machine meanwhile", async () => {
    await takeBoth();
    await show(HERE, [
      ended("ok", { chosen: { ...NO_GO, tools: ["node", "zig"] } }),
    ]);
    await settle();

    expect(sent).toHaveLength(1);
    expect(said()).toContain("not taken off yet.");
    expect(button("Try again")).toBeDefined();
  });
});

const besideTools = () => [lines()[0], lines()[1], lines()[3]];

describe("the rows a change does not touch", () => {
  const stopped = {
    apps: [{ id: "rex", running: false, version: "0.4.1" }],
    t3: null,
  };

  test("read the same before it, while it goes and after it", async () => {
    await show(HERE, [has(stopped)]);
    await open("Tools");
    await open("Apps");

    const before = besideTools();
    const apps = listOf("Apps");

    expect(before[0]).toBe(
      "Agents 2 Claude Code and 1 that devbox did not install"
    );

    held = Promise.withResolvers<undefined>();
    await takeOff("Go");
    await agree();

    expect(besideTools()).toEqual(before);
    expect(lines()[2]).toBe(
      "Tools 3 Node.js, Go and 1 that devbox did not install"
    );

    held.resolve(undefined);
    await settle();

    await show(HERE, [goes({ ...stopped, chosen: NO_GO, settingUp: true })]);

    expect(besideTools()).toEqual(before);
    expect(listOf("Apps")).toEqual(apps);

    await show(HERE, [ended("ok", { ...stopped, settingUp: true })]);

    expect(besideTools()).toEqual(before);
    expect(listOf("Apps")).toEqual(apps);

    await show(HERE, [ended("ok", stopped)]);

    expect(besideTools()).toEqual(before);
    expect(listOf("Apps")).toEqual(apps);
  });

  test("say no more than before of whose a thing is, while somebody else's run goes or after a failed one", async () => {
    await show(HERE, [goes()]);

    expect(lines()[0]).toBe("Agents 2 Claude Code and Codex");

    await show(HERE, [ended("failed")]);
    await openAdd();
    await pick("Zig");
    await press("Add 1");

    expect(lines()[0]).toBe("Agents 2 Claude Code and Codex");
  });
});

describe("a machine that lacks what it chose", () => {
  const lacks = has({
    apps: [{ id: "rex", running: false, version: null }],
    installed: { agents: ["claude"], tools: ["go"] },
  });

  test("says so under the rows, tries again, and can stop asking for it", async () => {
    await show(HERE, [lacks]);
    await open("Apps");

    expect(lines()[2]).toBe("Tools 1 Go");
    expect(listOf("Apps")).toContain("Rexnot running");
    expect(said()).toContain(
      "edge-7 chose Node.js but does not have it. Rex is installed but not running."
    );

    await press("More actions for what is missing");
    await choose("Stop asking for Node.js");

    expect(sent).toEqual([{ ...CHOSEN, tools: ["go"] }]);
  });

  test("is not marked while it still sets itself up", async () => {
    await show(HERE, [{ ...lacks, settingUp: true }]);
    await open("Apps");

    expect(said()).toContain("edge-7 is still setting itself up.");
    expect(said()).not.toContain("does not have");
    expect(listOf("Apps")).toContain("Rex");
    expect(button("Try again")).toBeUndefined();
  });
});

describe("Add", () => {
  test("offers what is not there with nothing ticked, and one press sends all that was picked", async () => {
    await show(HERE, [has()]);
    await openAdd();

    expect(offers()).toHaveLength(4 + 5 + 8);
    expect(offers().join(" ")).not.toMatch(/Claude Code|Codex|Rex|Rust/u);
    expect(dialog()?.querySelectorAll(":checked")).toHaveLength(0);
    expect(button("Close")).toBeDefined();

    await pick("OpenCode");
    await pick("herdr");
    await pick("Zig");
    await pick("Zig");
    await press("Add 2");

    expect(dialog()).toBeNull();
    expect(sent).toEqual([
      {
        ...CHOSEN,
        agents: ["claude", "opencode"],
        apps: ["t3", "rex", "herdr"],
      },
    ]);
    expect(said()).toContain("OpenCode and herdr are on the way.");
    expect(document.activeElement).toBe(button("Add") ?? null);
  });

  test("closes when a person leaves the tab, and comes back empty", async () => {
    await show(HERE, [has()]);
    await openAdd();
    await pick("Zig");
    await settledStep(() => {
      location.hash = "#/machines/edge-7/network";
    });
    await settle();

    expect(dialog()).toBeNull();

    await settledStep(() => {
      location.hash = HERE;
    });
    await settle();

    expect(dialog()).toBeNull();

    await openAdd();

    expect(dialog()?.querySelectorAll(":checked")).toHaveLength(0);
  });

  test("finds skills on skills.sh, says where they are from, and which ones are there already", async () => {
    await show(HERE, [has()]);
    await openAdd();
    await find("tables");

    expect(offers().filter((row) => / installs?$/u.test(row))).toEqual([
      "knots marlowe/kit 96k installs",
    ]);
    expect(dialog()?.textContent).toContain(
      "edge-7 has tide-tables from acme/skills already."
    );

    await pick("knots");

    expect(dialog()?.textContent).toContain(
      "Your agents do what a skill says. This one is from marlowe/kit."
    );

    await press("Add 1");

    expect(sent).toEqual([
      {
        ...CHOSEN,
        skills: ["acme/skills@tide-tables", "marlowe/kit@knots"],
      },
    ]);
  });

  test("offers a skill that is named in full, and the ones chosen on other machines", async () => {
    await show(HERE, [
      has(),
      machine("edge-8", {
        chosen: { ...CHOSEN, skills: [refOf("ostrand/ink@margins")] },
      }),
    ]);
    await openAdd();

    expect(offers()).toContain("margins ostrand/ink on edge-8");

    await find("fennel/craft@seams");

    expect(offers()[0]).toBe("seams fennel/craft");
  });

  test("keeps what was picked while something else is looked for", async () => {
    await show(HERE, [has()]);
    await openAdd();
    await pick("Zig");
    await find("deno");

    expect(offers()[0]).toStartWith("Deno");
    expect(dialog()?.textContent).toContain("Zig");
    expect(button("Add 1")).toBeDefined();
  });
});
