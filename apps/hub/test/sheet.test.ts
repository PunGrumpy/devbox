import { describe, expect, test } from "bun:test";

import { EMPTY_LOG } from "@/lib/install";
import type { Job } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { INSTALL_URL, NOTHING, sameSpec } from "@/lib/recipe";
import type { Spec } from "@/lib/recipe";
import {
  arrivalOf,
  failureOf,
  getsOf,
  installerOf,
  meansOf,
  mintedOf,
  runOf,
  sheetReducer,
  startSheet,
  timeLeft,
  wayOf,
} from "@/lib/sheet";
import type { Sheet, SheetEvent } from "@/lib/sheet";

import { machine as machineNamed } from "./support/machine";
import { chunk } from "./support/reports";
import { refOf } from "./support/skills";

const KEY = "-pub-key-123";

const MINTED = {
  code: "made-up-code",
  expiresAt: "2026-12-02T10:10:00.000Z",
  name: "edge-7",
  url: "https://hub.example.com",
};

const MINT: readonly SheetEvent[] = [
  { ask: 1, type: "minting" },
  { ask: 1, minted: MINTED, type: "minted" },
];

const play = (start: Sheet, events: readonly SheetEvent[]) => {
  let sheet = start;

  for (const event of events) {
    sheet = sheetReducer(sheet, event);
  }

  return sheet;
};

const after = (...events: SheetEvent[]) => play(startSheet("edge-7"), events);

const JOB: Job = {
  installer: "edge-1",
  name: "edge-8",
  run: "20261203T101500Z-0a1b2c",
  target: "pun@edge-8.example.com",
};

const machine = (fields: Partial<Machine>) =>
  machineNamed("edge-8", { kind: "computer", ...fields });

const INSTALLER = machine({ here: true, name: "edge-1" });

const commandOf = (sheet: Sheet, enroll = false) => {
  const run = runOf(sheet, KEY, enroll);

  return run.kind === "ready" ? run.command : run.kind;
};

const opsIn = (sheet: Sheet) =>
  commandOf(sheet, true).split(" --ops ").at(-1)?.split(",");

describe("the sheet", () => {
  test("starts with nothing ticked", () => {
    expect(startSheet("edge-7")).toMatchObject({
      agents: [],
      apps: [],
      name: "edge-7",
      skills: [],
      tools: [],
    });
  });

  test("its command names no app until one is ticked", () => {
    expect(commandOf(after())).toContain(" --apps none ");
    expect(
      commandOf(after({ tick: { id: "t3", kind: "apps" }, type: "tick" }))
    ).toContain(" --apps t3 ");
  });

  test("with no machine of yours that can install, the way is a command pasted on the machine", () => {
    expect(wayOf(startSheet("edge-7"), [])).toBe("paste");
    expect(commandOf(after())).toStartWith("curl");
  });

  test("a chip makes the choice the person's own, and Untick all takes each away", () => {
    const edited = after(
      { tick: { id: "node", kind: "tools" }, type: "tick" },
      { tick: { id: "herdr", kind: "apps" }, type: "tick" }
    );

    expect(sameSpec(edited, NOTHING)).toBe(false);

    const back = sheetReducer(edited, {
      like: null,
      spec: NOTHING,
      type: "like",
    });

    expect(back).toMatchObject({ agents: [], apps: [], tools: [] });
  });

  test("with nothing ticked the command says none of each list, so an older devbox gives no defaults either", () => {
    const go = { tick: { id: "go", kind: "tools" }, type: "tick" } as const;

    for (const bare of [after(), after(go, go)]) {
      expect(commandOf(bare)).toContain(
        " --agents none --apps none --tools none --skills none "
      );
    }
  });

  test("a chip toggles, and the list keeps the catalog's order", () => {
    const sheet = after(
      { tick: { id: "grok", kind: "agents" }, type: "tick" },
      { tick: { id: "claude", kind: "agents" }, type: "tick" },
      { tick: { id: "claude", kind: "agents" }, type: "tick" },
      { tick: { id: "agy", kind: "agents" }, type: "tick" },
      { tick: { id: "codex", kind: "agents" }, type: "tick" },
      { tick: { id: "orca", kind: "apps" }, type: "tick" },
      { tick: { id: "rex", kind: "apps" }, type: "tick" },
      { tick: { id: "go", kind: "tools" }, type: "tick" },
      { tick: { id: "node", kind: "tools" }, type: "tick" }
    );

    expect(sheet.agents).toEqual(["codex", "agy", "grok"]);
    expect(sheet.apps).toEqual(["rex", "orca"]);
    expect(sheet.tools).toEqual(["node", "go"]);
    expect(commandOf(sheet)).toContain(
      "--agents codex,agy,grok --apps rex,orca --tools node,go"
    );
  });

  test("starts with no skill ticked, and the ticked refs go into the command in the order ticked", () => {
    expect(commandOf(startSheet("edge-7"))).toContain(
      "--tools none --skills none --spoke"
    );

    const sheet = after(
      { tick: { id: refOf("vercel/turborepo"), kind: "skills" }, type: "tick" },
      {
        tick: { id: refOf("acme/skills@grill-me"), kind: "skills" },
        type: "tick",
      }
    );

    expect(commandOf(sheet)).toContain(
      "--tools none --skills vercel/turborepo,acme/skills@grill-me --spoke"
    );
  });

  test("a hub on a machine has a command at once, which trusts its key and joins nothing", () => {
    expect(commandOf(after())).toBe(
      `curl -fsSL ${INSTALL_URL} | sh -s -- up --name edge-7 --agents none --apps none --tools none --skills none --spoke --trust=${KEY}`
    );
  });

  test("a hub on Cloudflare first makes a code, then the command carries it and says until when", () => {
    expect(runOf(after(), KEY, true)).toEqual({ kind: "mint" });

    const run = runOf(after(...MINT), KEY, true);

    expect(run).toMatchObject({ expiresAt: MINTED.expiresAt, kind: "ready" });
    expect(commandOf(after(...MINT), true)).toContain(
      `| DEVBOX_JOIN=${MINTED.code} sh -s -- up --name edge-7 `
    );
    expect(commandOf(after(...MINT), true)).toContain(
      ` --hub-url ${MINTED.url} --ops `
    );
  });

  test("the hub may ask root for all but a reboot until the person unticks it, and the code stays", () => {
    const usual = opsIn(after(...MINT));
    const fewer = opsIn(after(...MINT, { op: "project", type: "op" }));

    expect(usual).toContain("project");
    expect(usual).not.toContain("reboot");
    expect(fewer).toEqual(usual?.filter((op) => op !== "project"));
    expect(opsIn(after(...MINT, { op: "reboot", type: "op" }))).toContain(
      "reboot"
    );
  });

  test("a code is for one name: renaming drops it, and a code for an older name is not kept", () => {
    expect(
      runOf(after(...MINT, { type: "name", value: "edge-8" }), KEY, true)
    ).toEqual({ kind: "mint" });
    expect(
      mintedOf(after({ type: "name", value: "edge-8" }, ...MINT))
    ).toBeNull();
  });

  test("a late answer for an older name leaves the code still being made to arrive", () => {
    const asked = after(
      { ask: 1, type: "minting" },
      { type: "name", value: "edge-8" },
      { ask: 2, type: "minting" }
    );

    for (const late of [
      { ask: 1, minted: MINTED, type: "minted" },
      { ask: 1, message: "late", type: "failed" },
    ] as const) {
      const answered = play(asked, [
        late,
        { ask: 2, minted: { ...MINTED, name: "edge-8" }, type: "minted" },
      ]);

      expect(mintedOf(answered)?.name).toBe("edge-8");
    }
  });

  test("an older try that failed says nothing while a newer one for the same name goes", () => {
    const again = after(
      { ask: 1, type: "minting" },
      { type: "name", value: "edge-" },
      { type: "name", value: "edge-7" },
      { ask: 2, type: "minting" },
      { ask: 1, message: "late", type: "failed" }
    );

    expect(failureOf(again)).toBeNull();
    expect(
      mintedOf(sheetReducer(again, { ask: 2, minted: MINTED, type: "minted" }))
    ).toEqual(MINTED);
  });

  test("a name typed with spaces around it keeps the code made for it", () => {
    expect(
      commandOf(after({ type: "name", value: " edge-7 " }, ...MINT), true)
    ).toContain(`DEVBOX_JOIN=${MINTED.code} `);
  });

  test("once its code expires, the sheet says so and asks for a new one", () => {
    const expired = after(...MINT, { code: MINTED.code, type: "expired" });

    expect(expired.phase).toEqual({ kind: "expired", watch: null });
    expect(runOf(expired, KEY, true)).toEqual({ kind: "mint" });
    expect(sheetReducer(expired, { ask: 1, type: "minting" }).phase.kind).toBe(
      "minting"
    );
    expect(
      mintedOf(after(...MINT, { code: "an-older-code", type: "expired" }))
    ).toEqual(MINTED);
  });

  test("changing agents after the code keeps the code", () => {
    expect(
      commandOf(
        after(...MINT, {
          tick: { id: "devin", kind: "agents" },
          type: "tick",
        }),
        true
      )
    ).toContain("--agents devin --apps");
  });

  test("a failure shows until the next try", () => {
    const failed = after(
      { ask: 1, type: "minting" },
      { ask: 1, message: "The hub is not answering.", type: "failed" }
    );

    expect(failureOf(failed)).toBe("The hub is not answering.");

    const again = sheetReducer(failed, { ask: 1, type: "minting" });

    expect(failureOf(again)).toBeNull();
    expect(again.phase.kind).toBe("minting");
  });

  test("an answer to a request it no longer waits for changes nothing", () => {
    const editing = after();

    for (const event of [
      { ask: 1, minted: MINTED, type: "minted" },
      { ask: 1, message: "late", type: "failed" },
      { job: JOB, machines: [], type: "started" },
      { message: "late", type: "refused" },
      { chunk: chunk({ lines: ["late"] }), type: "logged" },
      { machines: [machine({})], type: "listed" },
    ] as const) {
      expect(sheetReducer(editing, event)).toBe(editing);
    }
  });
});

const fromAMachine = (...events: SheetEvent[]) =>
  play(startSheet("edge-8", "edge-1"), [
    { type: "way", value: "install" },
    { field: "user", type: "target", value: " pun " },
    { field: "host", type: "target", value: "edge-8.example.com" },
    ...events,
  ]);

const runningAmong = (machines: readonly Machine[], ...events: SheetEvent[]) =>
  fromAMachine(
    { type: "starting" },
    { job: JOB, type: "started", machines },
    ...events
  );

const running = (...events: SheetEvent[]) =>
  runningAmong([INSTALLER], ...events);

const ENDED_WELL = chunk({
  code: 0,
  endedAt: "2026-12-03T10:20:00.000Z",
  lines: ["devbox is ready"],
  next: 16,
  status: "ok",
});

describe("installing from one of your machines", () => {
  test("is one choice away: the sheet starts on the command even when a machine can install", () => {
    const sheet = startSheet("edge-8", "edge-1");

    expect(sheet.installer).toBe("edge-1");
    expect(wayOf(sheet, ["edge-1"])).toBe("paste");
    expect(runOf(sheet, KEY, false, ["edge-1"]).kind).toBe("ready");

    const ssh = sheetReducer(sheet, { type: "way", value: "install" });

    expect(wayOf(ssh, ["edge-1"])).toBe("install");
    expect(runOf(ssh, KEY, false, ["edge-1"]).kind).toBe("fix");
  });

  test("an install from a machine asks for the skills ticked", () => {
    const sheet = fromAMachine({
      tick: { id: refOf("acme/skills@grill-me"), kind: "skills" },
      type: "tick",
    });

    const run = runOf(sheet, KEY, true, ["edge-1"]);

    expect(run.kind === "install" ? run.request.skills : null).toEqual([
      refOf("acme/skills@grill-me"),
    ]);
  });

  test("asks the hub for exactly what the sheet says: no command, port 22 when empty", () => {
    const sheet = fromAMachine(
      { field: "jump", type: "target", value: "bastion.example.com" },
      { tick: { id: "codex", kind: "agents" }, type: "tick" }
    );

    expect(runOf(sheet, KEY, true, ["edge-1", "edge-2"])).toEqual({
      kind: "install",
      request: {
        agents: ["codex"],
        apps: [],
        host: "edge-8.example.com",
        installer: "edge-1",
        jump: "bastion.example.com",
        name: "edge-8",
        port: 22,
        skills: [],
        tools: [],
        user: "pun",
      },
    });
  });

  test("or run this on the machine yourself gives the command, and going back keeps what was typed", () => {
    const pasted = fromAMachine({ type: "way", value: "paste" });

    expect(wayOf(pasted, ["edge-1"])).toBe("paste");
    expect(runOf(pasted, KEY, false, ["edge-1"]).kind).toBe("ready");
    expect(runOf(pasted, KEY, true, ["edge-1"]).kind).toBe("mint");

    const back = sheetReducer(pasted, { type: "way", value: "install" });

    expect(runOf(back, KEY, false, ["edge-1"])).toMatchObject({
      kind: "install",
      request: { host: "edge-8.example.com", user: "pun" },
    });
  });

  test("needs a user and a host, and takes the first that can install when the one picked went away", () => {
    const empty = play(startSheet("edge-8", "edge-1"), [
      { type: "way", value: "install" },
    ]);

    const none = runOf(empty, KEY, false, ["edge-1"]);

    expect(
      none.kind === "fix" ? Object.keys(none.problems).toSorted() : []
    ).toEqual(["host", "user"]);

    const gone = fromAMachine({ type: "installer", value: "edge-9" });
    const run = runOf(gone, KEY, false, ["edge-2"]);

    expect(run.kind === "install" ? run.request.installer : run.kind).toBe(
      "edge-2"
    );
  });

  test("refuses a host or user that carries a shell word or an ssh option, as the command does", () => {
    for (const [field, value] of [
      ["host", "-oProxyCommand=sh"],
      ["host", "edge-8;reboot"],
      ["user", "pun$(id)"],
      ["jump", "a,b,c,d,e"],
    ] as const) {
      const run = runOf(
        fromAMachine({ type: "target", field, value }),
        KEY,
        false,
        ["edge-1"]
      );

      expect(run.kind === "fix" ? Object.keys(run.problems) : []).toEqual([
        field,
      ]);
    }
  });

  test("starts, runs while its log grows, then waits for the new machine and leads to it", () => {
    const started = running();

    expect(started.phase).toEqual({
      job: JOB,
      kind: "installing",
      log: EMPTY_LOG,
      report: "none",
    });

    const growing = sheetReducer(started, {
      chunk: chunk({ lines: ["==> devbox"], next: 11 }),
      type: "logged",
    });

    expect(growing.phase.kind).toBe("installing");

    const done = sheetReducer(growing, {
      chunk: chunk({
        code: 0,
        endedAt: "2026-12-03T10:20:00.000Z",
        from: 11,
        lines: ["devbox is ready"],
        next: 27,
        status: "ok",
      }),
      type: "logged",
    });

    expect(done.phase).toMatchObject({
      kind: "waiting",
      log: { lines: ["==> devbox", "devbox is ready"], next: 27 },
    });
    expect(
      sheetReducer(done, { machines: [INSTALLER, machine({})], type: "listed" })
        .phase.kind
    ).toBe("joined");
  });

  test("joins only on a report from after the install began, never on a machine of that name that is offline", () => {
    const offline = machine({ state: "offline" });

    const done = runningAmong([INSTALLER, offline], {
      chunk: ENDED_WELL,
      type: "logged",
    });

    expect(done.phase).toMatchObject({ kind: "waiting", report: "none" });

    const listed = (machines: readonly Machine[]) =>
      sheetReducer(done, { machines, type: "listed" }).phase.kind;

    expect(listed([INSTALLER, offline])).toBe("waiting");
    expect(listed([INSTALLER, machine({ spoke: "untrusted" })])).toBe(
      "waiting"
    );
    expect(listed([INSTALLER, machine({ name: "EDGE-8" })])).toBe("joined");
  });

  test("a machine of that name that reported all through a reinstall joins once it reports again", () => {
    const before = machine({});

    const done = runningAmong([INSTALLER, before], {
      chunk: ENDED_WELL,
      type: "logged",
    });

    expect(done.phase).toMatchObject({ kind: "waiting", report: "old" });
    expect(
      sheetReducer(done, { machines: [INSTALLER, before], type: "listed" })
        .phase
    ).toMatchObject({ kind: "waiting", report: "old" });

    const restarted = play(done, [
      { machines: [INSTALLER, machine({ state: "offline" })], type: "listed" },
      { machines: [INSTALLER, before], type: "listed" },
    ]);

    expect(restarted.phase.kind).toBe("joined");
  });

  test("a report seen while it still installs joins as soon as the install ends well", () => {
    const done = runningAmong(
      [INSTALLER],
      { machines: [INSTALLER, machine({})], type: "listed" },
      { chunk: ENDED_WELL, type: "logged" }
    );

    expect(done.phase.kind).toBe("joined");
  });

  test("a run that ended keeps reading while the log holds more", () => {
    const ended = running({
      chunk: chunk({ code: 0, more: true, next: 9000, status: "ok" }),
      type: "logged",
    });

    expect(ended.phase.kind).toBe("installing");
  });

  test("fails with the reason: ssh that could not get in, or the installer's exit code and last line", () => {
    const ssh = running({
      chunk: chunk({
        code: 255,
        lines: ["pun@edge-8.example.com: Permission denied (publickey)."],
        next: 60,
        status: "failed",
      }),
      type: "logged",
    });

    expect(ssh.phase.kind === "failed" ? ssh.phase.reason : "").toBe(
      "edge-1 could not reach pun@edge-8.example.com over ssh, or could not sign in there without a password. Its last line: “pun@edge-8.example.com: Permission denied (publickey).”"
    );

    const exit = running({
      chunk: chunk({ code: 3, status: "failed" }),
      type: "logged",
    });

    expect(exit.phase.kind === "failed" ? exit.phase.reason : "").toBe(
      "The installer on pun@edge-8.example.com stopped with exit code 3."
    );
  });

  test("an install whose log cannot be read can be left after three reads, and still hears of the new machine", () => {
    const unread: SheetEvent = {
      message: "edge-1 did not answer in time. Try again.",
      type: "unread",
    };

    const twice = running(unread, unread);

    expect(sheetReducer(twice, { type: "back" })).toBe(twice);

    const lost = running(unread, unread, unread);

    expect(lost.phase.kind).toBe("installing");
    expect(arrivalOf(lost)).toEqual({ kind: "waiting", name: "edge-8" });
    expect(sheetReducer(lost, { type: "back" }).phase).toEqual({
      failure: null,
      kind: "editing",
    });

    const reported = sheetReducer(lost, {
      machines: [INSTALLER, machine({})],
      type: "listed",
    });

    expect(arrivalOf(reported)).toEqual({ kind: "arrived", name: "edge-8" });
  });

  test("an unread log of an install on a name that already reports cannot tell its next report from the last", () => {
    const unread: SheetEvent = { message: "no", type: "unread" };

    const lost = runningAmong([INSTALLER, machine({})], unread, unread, unread);

    expect(arrivalOf(lost)).toEqual({ kind: "unsure", name: "edge-8" });
  });

  test("a read that works takes the page back to following the install", () => {
    const unread: SheetEvent = { message: "no", type: "unread" };

    const read = running(unread, unread, unread, {
      chunk: chunk({ lines: ["==> devbox"], next: 11 }),
      type: "logged",
    });

    expect(sheetReducer(read, { type: "back" })).toBe(read);
    expect(
      sheetReducer(read, { chunk: { ...ENDED_WELL, from: 11 }, type: "logged" })
        .phase.kind
    ).toBe("waiting");
  });

  test("a refused start shows why and lets the person try again", () => {
    const refused = fromAMachine(
      { type: "starting" },
      {
        message: "edge-1 runs an older devbox. Update it, then try again.",
        type: "refused",
      }
    );

    expect(failureOf(refused)).toBe(
      "edge-1 runs an older devbox. Update it, then try again."
    );
    expect(sheetReducer(refused, { type: "starting" }).phase.kind).toBe(
      "starting"
    );
  });

  test("an install starts from a sheet that made a code for the other way, or is still making one", () => {
    for (const mint of [MINT, MINT.slice(0, 1)]) {
      const sheet = play(startSheet("edge-7", "edge-1"), [
        ...mint,
        { type: "way", value: "install" },
        { field: "user", type: "target", value: "pun" },
        { field: "host", type: "target", value: "edge-7.example.com" },
      ]);

      expect(runOf(sheet, KEY, true, ["edge-1"]).kind).toBe("install");

      const starting = sheetReducer(sheet, { type: "starting" });

      expect(starting.phase.kind).toBe("starting");
      expect(
        play(starting, [{ ask: 1, minted: MINTED, type: "minted" }]).phase.kind
      ).toBe("starting");
      expect(
        play(starting, [{ job: JOB, machines: [], type: "started" }]).phase.kind
      ).toBe("installing");
      expect(
        failureOf(play(starting, [{ message: "busy", type: "refused" }]))
      ).toBe("busy");
    }
  });

  test("nothing on the sheet changes while an install starts or runs", () => {
    for (const sheet of [fromAMachine({ type: "starting" }), running()]) {
      for (const event of [
        { type: "name", value: "edge-9" },
        { type: "way", value: "paste" },
        { field: "host", type: "target", value: "edge-9" },
        { type: "installer", value: "edge-2" },
        { tick: { id: "go", kind: "tools" }, type: "tick" },
        { like: null, spec: NOTHING, type: "like" },
        { type: "starting" },
        { type: "back" },
      ] as const) {
        expect(sheetReducer(sheet, event)).toBe(sheet);
      }
    }
  });

  test("an install keeps its way and its installer while that machine is out of the list", () => {
    for (const sheet of [fromAMachine({ type: "starting" }), running()]) {
      expect(wayOf(sheet, [])).toBe("install");
      expect(installerOf(sheet, [])).toBe("edge-1");
    }

    expect(installerOf(running(), ["edge-2"])).toBe("edge-1");
  });

  test("a read that failed is counted and said, and the next one that works clears it", () => {
    const missed = running(
      { message: "The hub is not answering.", type: "unread" },
      { message: "The hub is not answering.", type: "unread" }
    );

    expect(missed.phase).toMatchObject({
      log: { misses: 2, trouble: "The hub is not answering." },
    });

    const read = sheetReducer(missed, {
      chunk: chunk({ lines: ["back"], next: 5 }),
      type: "logged",
    });

    expect(read.phase).toMatchObject({ log: { misses: 0, trouble: null } });
  });

  test("an answer to an older read, which starts elsewhere in the log, is dropped", () => {
    const once = running({
      chunk: chunk({ lines: ["one"], next: 4 }),
      type: "logged",
    });

    expect(
      sheetReducer(once, {
        chunk: chunk({ lines: ["one"], next: 4 }),
        type: "logged",
      })
    ).toBe(once);
  });

  test("after it fails, or once the machine joined, the sheet is the person's to change again", () => {
    const failed = running({
      chunk: chunk({ code: 255, status: "failed" }),
      type: "logged",
    });

    const back = sheetReducer(failed, { type: "back" });

    expect(back.phase).toEqual({ failure: null, kind: "editing" });
    expect(sheetReducer(back, { type: "name", value: "edge-9" }).name).toBe(
      "edge-9"
    );
  });
});

const EDGE_7 = machine({ name: "edge-7" });

const copied = (...events: SheetEvent[]) =>
  after(...MINT, { machines: [INSTALLER], type: "copied" }, ...events);

describe("watching for a pasted machine", () => {
  test("copying the command watches for the machine by its name, holding the command and its code", () => {
    const sheet = copied();

    expect(sheet.phase).toEqual({
      kind: "watching",
      minted: MINTED,
      watch: { name: "edge-7", report: "none" },
    });
    expect(commandOf(sheet, true)).toContain(`DEVBOX_JOIN=${MINTED.code} `);
    expect(runOf(sheet, KEY, true)).toMatchObject({
      expiresAt: MINTED.expiresAt,
    });
  });

  test("a hub on a machine watches too, with no code to run out", () => {
    const sheet = after({ machines: [], type: "copied" });

    expect(sheet.phase).toEqual({
      kind: "watching",
      minted: null,
      watch: { name: "edge-7", report: "none" },
    });
    expect(commandOf(sheet)).toStartWith("curl");
  });

  test("copying again while it watches changes nothing", () => {
    const sheet = copied();

    expect(sheetReducer(sheet, { machines: [EDGE_7], type: "copied" })).toBe(
      sheet
    );
  });

  test("an op unticked after the command was copied makes it a new one to copy, with the same code", () => {
    const sheet = copied({ op: "project", type: "op" });

    expect(sheet.phase).toEqual({ kind: "minted", minted: MINTED });
  });

  test("there is nothing to watch for while the code is still being made", () => {
    const minting = after({ ask: 1, type: "minting" });

    expect(sheetReducer(minting, { machines: [], type: "copied" })).toBe(
      minting
    );
  });

  test("waits through lists without the machine, then leads to it once it reports", () => {
    const waiting = copied(
      { machines: [INSTALLER], type: "listed" },
      {
        machines: [INSTALLER, machine({ name: "edge-7", state: "offline" })],
        type: "listed",
      },
      {
        machines: [INSTALLER, machine({ name: "edge-7", spoke: "untrusted" })],
        type: "listed",
      }
    );

    expect(waiting.phase).toMatchObject({
      kind: "watching",
      watch: { report: "none" },
    });

    const arrived = sheetReducer(waiting, {
      machines: [INSTALLER, machine({ name: "EDGE-7" })],
      type: "listed",
    });

    expect(arrived.phase).toEqual({ kind: "arrived", name: "edge-7" });
    expect(sheetReducer(arrived, { type: "name", value: "edge-9" })).toBe(
      arrived
    );
    expect(sheetReducer(arrived, { type: "back" }).phase).toEqual({
      failure: null,
      kind: "editing",
    });
  });

  test("a machine of that name that already reported when the command was copied arrives only once it reports again", () => {
    const sheet = after(...MINT, { machines: [EDGE_7], type: "copied" });

    expect(sheet.phase).toMatchObject({ watch: { report: "old" } });
    expect(
      sheetReducer(sheet, { machines: [EDGE_7], type: "listed" }).phase.kind
    ).toBe("watching");

    const again = play(sheet, [
      {
        machines: [machine({ name: "edge-7", state: "offline" })],
        type: "listed",
      },
      { machines: [EDGE_7], type: "listed" },
    ]);

    expect(again.phase).toEqual({ kind: "arrived", name: "edge-7" });
    expect(sheetReducer(sheet, { type: "back" }).phase.kind).toBe("editing");
  });

  test("a code that runs out while it watches says the command expired, and a new one is a click away", () => {
    const expired = copied({ code: MINTED.code, type: "expired" });

    expect(expired.phase).toEqual({
      kind: "expired",
      watch: { name: "edge-7", report: "none" },
    });
    expect(runOf(expired, KEY, true)).toEqual({ kind: "mint" });
    expect(sheetReducer(expired, { ask: 1, type: "minting" }).phase.kind).toBe(
      "minting"
    );
    expect(copied({ code: "an-older-code", type: "expired" }).phase.kind).toBe(
      "watching"
    );
  });

  test("a machine that redeemed the code in time and reports after it ran out still arrives", () => {
    const late = copied(
      { code: MINTED.code, type: "expired" },
      { machines: [INSTALLER, EDGE_7], type: "listed" }
    );

    expect(late.phase).toEqual({ kind: "arrived", name: "edge-7" });
    expect(
      sheetReducer(after(...MINT, { code: MINTED.code, type: "expired" }), {
        machines: [EDGE_7],
        type: "listed",
      }).phase
    ).toEqual({ kind: "expired", watch: null });
  });

  test("the command stays on show when a machine that could install comes back, and once the new one arrives", () => {
    const pasted = after({ type: "way", value: "install" }, ...MINT);
    const watching = sheetReducer(pasted, { machines: [], type: "copied" });

    const arrived = sheetReducer(watching, {
      machines: [EDGE_7],
      type: "listed",
    });

    expect(arrived.phase.kind).toBe("arrived");

    for (const sheet of [pasted, watching, arrived]) {
      expect(wayOf(sheet, [])).toBe("paste");
      expect(wayOf(sheet, ["edge-7"])).toBe("paste");
    }
  });

  test("a pasted machine that arrives while the person looks at Over SSH leaves no Install to press", () => {
    const looking = copied(
      { code: MINTED.code, type: "expired" },
      { type: "way", value: "install" }
    );

    expect(wayOf(looking, ["edge-1"])).toBe("install");

    const arrived = sheetReducer(looking, {
      machines: [INSTALLER, EDGE_7],
      type: "listed",
    });

    expect(arrived.phase.kind).toBe("arrived");
    expect(wayOf(arrived, ["edge-1", "edge-7"])).toBe("paste");
  });

  test("Add another machine still starts over once the code ran out", () => {
    const expired = after(
      ...MINT,
      { machines: [EDGE_7], type: "copied" },
      { code: MINTED.code, type: "expired" }
    );

    expect(arrivalOf(expired).kind).toBe("unsure");
    expect(sheetReducer(expired, { type: "back" }).phase).toEqual({
      failure: null,
      kind: "editing",
    });
  });

  test("changing the command while it watches stops watching: a new name drops the code, new ticks keep it", () => {
    expect(copied({ type: "name", value: "edge-8" }).phase).toEqual({
      failure: null,
      kind: "editing",
    });

    for (const event of [
      { tick: { id: "node", kind: "tools" }, type: "tick" },
      { like: null, spec: NOTHING, type: "like" },
      { type: "way", value: "install" },
    ] as const) {
      expect(copied(event).phase).toEqual({ kind: "minted", minted: MINTED });
    }

    expect(
      play(after({ machines: [], type: "copied" }), [
        { tick: { id: "node", kind: "tools" }, type: "tick" },
      ]).phase
    ).toEqual({ failure: null, kind: "editing" });
  });

  test("a later list after the machine was left behind changes nothing", () => {
    const edited = copied({ type: "name", value: "edge-8" });

    expect(
      sheetReducer(edited, { machines: [INSTALLER, EDGE_7], type: "listed" })
    ).toBe(edited);
  });

  test("says how long a code still works, in minutes and seconds, and never less than nothing", () => {
    const at = Date.parse(MINTED.expiresAt);

    expect(timeLeft(MINTED.expiresAt, at - 581_400)).toBe("9:41");
    expect(timeLeft(MINTED.expiresAt, at - 5000)).toBe("0:05");
    expect(timeLeft(MINTED.expiresAt, at + 5000)).toBe("0:00");
  });
});

describe("what the machine gets, in one line", () => {
  const FOUR = {
    ...NOTHING,
    agents: ["claude", "codex"],
    tools: ["go", "rust"],
  } satisfies Spec;

  test("names four by their first two, then counts the rest", () => {
    expect(getsOf(FOUR)).toBe("Claude Code, Codex and 2 more");
  });

  test("names up to three in full, and says when nothing is ticked", () => {
    expect(getsOf(NOTHING)).toBe("devbox alone");
    expect(getsOf({ ...NOTHING, tools: ["go"] })).toBe("Go");
    expect(getsOf({ ...NOTHING, agents: ["codex"], tools: ["go"] })).toBe(
      "Codex and Go"
    );
    expect(
      getsOf({ ...NOTHING, apps: ["rex"], agents: ["codex"], tools: ["go"] })
    ).toBe("Rex, Codex and Go");
  });

  test("counts single skills, and names a whole repo", () => {
    const spec = {
      ...FOUR,
      skills: [
        refOf("vercel/turborepo@turborepo"),
        refOf("acme-tools/agent-skills@grill-me"),
      ],
    };

    expect(getsOf(spec)).toBe("Claude Code, Codex and 2 more, 2 skills");
    expect(getsOf({ ...FOUR, skills: [refOf("acme/skills")] })).toBe(
      "Claude Code, Codex and 2 more, every skill in acme/skills"
    );
  });
});

describe("what comes of what is ticked", () => {
  test("nothing leaves devbox and its reports, and more can be added any time", () => {
    expect(meansOf(NOTHING)).toBe(
      "The machine gets devbox and its shell, and reports to this hub. You can add agents, apps, tools and skills from here at any time."
    );
  });

  test("an app or a skill that waits for an agent says so, until one is ticked", () => {
    const means = (spec: Partial<Spec>) => meansOf({ ...NOTHING, ...spec });
    const skills = [refOf("acme/skills")];
    const rest =
      " a coding agent, and none is ticked. Tick one under Change, or add one from here at any time.";

    expect(means({ apps: ["t3"] })).toBe(`T3 Code needs${rest}`);
    expect(means({ skills })).toBe(`Skills need${rest}`);
    expect(means({ apps: ["t3", "rex", "board"] })).toBe(
      `T3 Code and Board need${rest}`
    );
    expect(means({ skills, apps: ["herdr"] })).toBe(
      `herdr and skills need${rest}`
    );

    for (const spec of [
      { agents: ["grok"], apps: ["t3"], skills },
      { apps: ["rex", "capy"] },
      { tools: ["go"] },
    ] as const) {
      expect(means(spec)).toBe(
        "The machine gets these beside devbox and its shell. You can add more, or take any of it off, from here at any time."
      );
    }
  });
});

describe("whether the new machine reported", () => {
  test("says nothing until the command is copied or the install starts", () => {
    expect(arrivalOf(after()).kind).toBe("idle");
    expect(arrivalOf(after(...MINT)).kind).toBe("idle");
  });

  test("waits once copied, and once the install starts, by the machine's name", () => {
    expect(arrivalOf(after(...MINT, { machines: [], type: "copied" }))).toEqual(
      {
        kind: "waiting",
        name: "edge-7",
      }
    );
    expect(
      arrivalOf({
        ...startSheet("edge-8"),
        phase: { job: JOB, kind: "installing", log: EMPTY_LOG, report: "none" },
      })
    ).toEqual({ kind: "waiting", name: "edge-8" });
  });

  test("cannot tell when a machine by that name already reports, and arrives on a new report", () => {
    expect(
      arrivalOf({
        ...startSheet("edge-8"),
        phase: { job: JOB, kind: "waiting", log: EMPTY_LOG, report: "old" },
      })
    ).toEqual({ kind: "unsure", name: "edge-8" });
    expect(
      arrivalOf({
        ...startSheet("edge-8"),
        phase: { job: JOB, kind: "joined", log: EMPTY_LOG },
      })
    ).toEqual({ kind: "arrived", name: "edge-8" });
  });
});
