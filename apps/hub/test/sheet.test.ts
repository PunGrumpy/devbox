import { describe, expect, test } from "bun:test";

import { EMPTY_LOG } from "@/lib/install";
import type { Job, LogChunk } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { INSTALL_URL, templateOf } from "@/lib/recipe";
import {
  failureOf,
  mintedOf,
  runOf,
  sheetReducer,
  startSheet,
} from "@/lib/sheet";
import type { Sheet, SheetEvent } from "@/lib/sheet";

const KEY = "-pub-key-123";

const MINTED = {
  code: "made-up-code",
  expiresAt: "2026-12-02T10:10:00.000Z",
  name: "edge-7",
  url: "https://hub.example.com",
};

const MINT: readonly SheetEvent[] = [
  { type: "minting" },
  { minted: MINTED, type: "minted" },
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

const chunk = (fields: Partial<LogChunk> = {}) =>
  ({
    code: null,
    endedAt: null,
    from: 0,
    lines: [],
    live: null,
    more: false,
    next: 0,
    status: "running",
    ...fields,
  }) satisfies LogChunk;

const machine = (fields: Partial<Machine>) =>
  ({
    apps: [],
    chosen: null,
    here: false,
    installed: null,
    kind: "computer",
    name: "edge-8",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    vitals: null,
    ...fields,
  }) satisfies Machine;

const INSTALLER = machine({ here: true, name: "edge-1" });

const commandOf = (sheet: Sheet, enroll = false) => {
  const run = runOf(sheet, KEY, enroll);

  return run.kind === "ready" ? run.command : run.kind;
};

describe("the sheet", () => {
  test("starts on the machine, with the Agents server template", () => {
    expect(startSheet("edge-7")).toMatchObject({
      agents: ["claude", "codex"],
      apps: ["herdr", "agent-browser"],
      name: "edge-7",
      tools: ["node", "python", "uv"],
      where: "paste",
    });
    expect(templateOf(startSheet("edge-7"))?.id).toBe("agents-server");
  });

  test("a template sets agents, apps and tools at once, and a chip after it makes the choice Custom", () => {
    const web = after({ id: "web", type: "template" });

    expect(web).toMatchObject({
      agents: ["claude", "codex"],
      apps: ["agent-browser"],
      tools: ["node"],
    });
    expect(templateOf(web)?.id).toBe("web");

    const edited = sheetReducer(web, {
      tick: { id: "go", kind: "tools" },
      type: "tick",
    });

    expect(edited.tools).toEqual(["node", "go"]);
    expect(templateOf(edited)).toBeNull();
    expect(
      templateOf(
        sheetReducer(edited, {
          tick: { id: "go", kind: "tools" },
          type: "tick",
        })
      )?.id
    ).toBe("web");
  });

  test("Bare leaves every app and tool off, and says so in the command", () => {
    const bare = after({ id: "bare", type: "template" });

    expect(bare.apps).toEqual([]);
    expect(bare.tools).toEqual([]);
    expect(commandOf(bare)).toContain(
      "--agents claude,codex --apps none --tools none"
    );
  });

  test("a chip toggles, and the list keeps the catalog's order", () => {
    const sheet = after(
      { tick: { id: "grok", kind: "agents" }, type: "tick" },
      { tick: { id: "claude", kind: "agents" }, type: "tick" },
      { tick: { id: "agy", kind: "agents" }, type: "tick" },
      { tick: { id: "orca", kind: "apps" }, type: "tick" },
      { tick: { id: "rex", kind: "apps" }, type: "tick" },
      { tick: { id: "rust", kind: "tools" }, type: "tick" },
      { tick: { id: "node", kind: "tools" }, type: "tick" }
    );

    expect(sheet.agents).toEqual(["codex", "agy", "grok"]);
    expect(sheet.apps).toEqual(["rex", "herdr", "orca", "agent-browser"]);
    expect(sheet.tools).toEqual(["python", "uv", "rust"]);
    expect(commandOf(sheet)).toContain(
      "--agents codex,agy,grok --apps rex,herdr,orca,agent-browser --tools python,uv,rust"
    );
  });

  test("a hub on a machine has a command at once, which trusts its key and joins nothing", () => {
    expect(commandOf(after())).toBe(
      `curl -fsSL ${INSTALL_URL} | sh -s -- up --name edge-7 --agents claude,codex --apps herdr,agent-browser --tools node,python,uv --spoke --trust=${KEY}`
    );
  });

  test("a hub on Cloudflare first makes a code, then the command carries it and says until when", () => {
    expect(runOf(after(), KEY, true)).toEqual({ kind: "mint" });

    const run = runOf(after(...MINT), KEY, true);

    expect(run).toMatchObject({ expiresAt: MINTED.expiresAt, kind: "ready" });
    expect(commandOf(after(...MINT), true)).toEndWith(
      `--hub-url ${MINTED.url} --join=${MINTED.code}`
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

  test("a name typed with spaces around it keeps the code made for it", () => {
    expect(
      commandOf(after({ type: "name", value: " edge-7 " }, ...MINT), true)
    ).toContain(`--join=${MINTED.code}`);
  });

  test("once its code expires, the sheet asks for a new one", () => {
    const expired = after(...MINT, { code: MINTED.code, type: "expired" });

    expect(runOf(expired, KEY, true)).toEqual({ kind: "mint" });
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
    ).toContain(`--agents claude,codex,devin --apps`);
  });

  test("over ssh, it needs a user and a host, and reads an empty port as 22", () => {
    const ssh = after({ type: "where", value: "ssh" });
    const run = runOf(ssh, KEY, false);

    expect(
      run.kind === "fix" ? Object.keys(run.problems).toSorted() : []
    ).toEqual(["host", "user"]);

    expect(
      commandOf(
        after(
          { type: "where", value: "ssh" },
          { field: "user", type: "ssh", value: " pun " },
          { field: "host", type: "ssh", value: "edge-7.example.com" }
        )
      )
    ).toStartWith("ssh -t pun@edge-7.example.com 'curl -fsSL");
  });

  test("over ssh, a port, jump host and key file each reach ssh, and a bad port is refused", () => {
    const base: SheetEvent[] = [
      { type: "where", value: "ssh" },
      { field: "user", type: "ssh", value: "pun" },
      { field: "host", type: "ssh", value: "edge-7" },
      { field: "jump", type: "ssh", value: "bastion.example.com" },
      { field: "identity", type: "ssh", value: "~/.ssh/edge" },
    ];

    expect(
      commandOf(after(...base, { field: "port", type: "ssh", value: "2222" }))
    ).toStartWith(
      "ssh -p 2222 -J bastion.example.com -i ~/.ssh/edge -t pun@edge-7 '"
    );
    expect(
      commandOf(after(...base, { field: "port", type: "ssh", value: "22x" }))
    ).toBe("fix");
  });

  test("switching back to the machine keeps what was typed for ssh", () => {
    const sheet = after(
      { type: "where", value: "ssh" },
      { field: "host", type: "ssh", value: "edge-7" },
      { type: "where", value: "paste" }
    );

    expect(sheet.ssh.host).toBe("edge-7");
    expect(commandOf(sheet)).toStartWith("curl");
  });

  test("a failure shows until the next try", () => {
    const failed = after(
      { type: "minting" },
      { message: "The hub is not answering.", type: "failed" }
    );

    expect(failureOf(failed)).toBe("The hub is not answering.");

    const again = sheetReducer(failed, { type: "minting" });

    expect(failureOf(again)).toBeNull();
    expect(again.phase.kind).toBe("minting");
  });

  test("an answer to a request it no longer waits for changes nothing", () => {
    const editing = after();

    for (const event of [
      { minted: MINTED, type: "minted" },
      { message: "late", type: "failed" },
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
    { field: "user", type: "ssh", value: " pun " },
    { field: "host", type: "ssh", value: "edge-8.example.com" },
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
  test("is where the sheet starts when a machine can install, and on the machine when none can", () => {
    expect(startSheet("edge-8", "edge-1")).toMatchObject({
      installer: "edge-1",
      where: "machine",
    });
    expect(startSheet("edge-8").where).toBe("paste");
  });

  test("asks the hub for exactly what the sheet says: no command, no key file, port 22 when empty", () => {
    const sheet = fromAMachine(
      { field: "identity", type: "ssh", value: "~/.ssh/edge" },
      { field: "jump", type: "ssh", value: "bastion.example.com" }
    );

    expect(runOf(sheet, KEY, true, ["edge-1", "edge-2"])).toEqual({
      kind: "install",
      request: {
        agents: ["claude", "codex"],
        apps: ["herdr", "agent-browser"],
        host: "edge-8.example.com",
        installer: "edge-1",
        jump: "bastion.example.com",
        name: "edge-8",
        port: 22,
        tools: ["node", "python", "uv"],
        user: "pun",
      },
    });
  });

  test("needs a user, a host and a machine that can install, and takes the first when the one picked went away", () => {
    const empty = play(startSheet("edge-8", "edge-1"), []);
    const none = runOf(empty, KEY, false, []);

    expect(
      none.kind === "fix" ? Object.keys(none.problems).toSorted() : []
    ).toEqual(["host", "installer", "user"]);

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
        fromAMachine({ type: "ssh", field, value }),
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
        { type: "where", value: "paste" },
        ...mint,
        { type: "where", value: "machine" },
        { field: "user", type: "ssh", value: "pun" },
        { field: "host", type: "ssh", value: "edge-7.example.com" },
      ]);

      expect(runOf(sheet, KEY, true, ["edge-1"]).kind).toBe("install");

      const starting = sheetReducer(sheet, { type: "starting" });

      expect(starting.phase.kind).toBe("starting");
      expect(
        play(starting, [{ minted: MINTED, type: "minted" }]).phase.kind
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
        { type: "where", value: "paste" },
        { field: "host", type: "ssh", value: "edge-9" },
        { type: "installer", value: "edge-2" },
        { id: "bare", type: "template" },
        { type: "starting" },
        { type: "back" },
      ] as const) {
        expect(sheetReducer(sheet, event)).toBe(sheet);
      }
    }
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
