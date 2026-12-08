import { describe, expect, test } from "bun:test";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { installOf, scriptOf, sshArgv } from "@devbox/daemon/install.ts";
import type { Install } from "@devbox/daemon/install.ts";
import {
  LINE_BYTES,
  LOG_BYTES,
  LOG_REPLY_BYTES,
  takeLines,
} from "@devbox/daemon/log.ts";
import { targetOf } from "@devbox/machine/fields.ts";
import { publicKeyOf, signRequest } from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import { Effect, Option, Result, Schema } from "effect";

import { targetProblems } from "../../../apps/hub/lib/recipe.ts";
import type { Field } from "../../../apps/hub/lib/recipe.ts";
import { freePort } from "../src/machine/proxy.ts";
import { endRun, makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { devbox, start } from "./support/run.ts";
import { REFUSED_SKILLS } from "./support/skills.ts";

const ChallengeSchema = Schema.Struct({ nonce: Schema.String });
const ErrorSchema = Schema.Struct({ error: Schema.String });
const Started = Schema.Struct({ asked: Schema.Boolean, run: Schema.String });

const Chunk = Schema.Struct({
  from: Schema.Number,
  next: Schema.Number,
  lines: Schema.Array(Schema.String),
  more: Schema.Boolean,
  status: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
  code: Schema.NullOr(Schema.Number),
});

const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);
const JOIN = "made-up-join-code-0123456789";
const HUB = "https://hub.example.com";

const TARGET = {
  name: "edge-8",
  user: "pun",
  host: "edge-8.example.com",
  port: "2222",
  jump: "ops@bastion.example.com",
  agents: "claude,codex",
  apps: "herdr",
  tools: "node",
} satisfies Fields;

const installed = (fields: Fields) =>
  Result.getOrThrowWith(installOf(fields), (why) => new Error(why));

describe("what an install may ask for", () => {
  test("each value passes its pattern, and each list is rebuilt from known ids", () => {
    expect(
      installOf({ ...TARGET, agents: "codex, claude", tools: "node,node" })
    ).toEqual(
      Result.succeed({
        name: "edge-8",
        user: "pun",
        host: "edge-8.example.com",
        port: 2222,
        jump: ["ops@bastion.example.com"],
        join: null,
        choices: {
          agents: "claude,codex",
          apps: "herdr",
          tools: "node",
          skills: null,
        },
      })
    );
  });

  test("skills are rebuilt from the ids and refs they parse to, and pick or a word that is neither is refused", () => {
    expect(
      installed({ ...TARGET, skills: "emil, grilling,emil" }).choices.skills
    ).toBe("emil,grilling");
    expect(
      installed({ ...TARGET, skills: "acme/skills@two, Acme/Skills@two" })
        .choices.skills
    ).toBe("acme/skills@two");

    for (const skills of ["pick", "emil,vim", "emil;id"]) {
      expect(Result.isFailure(installOf({ ...TARGET, skills }))).toBe(true);
    }
  });

  test("a skill with a quote, a space, $, a backtick, ;, |, a newline or a leading - is refused", () => {
    for (const skill of REFUSED_SKILLS) {
      for (const skills of [skill, `acme/skills,${skill}`]) {
        expect(Result.isFailure(installOf({ ...TARGET, skills }))).toBe(true);
      }
    }
  });

  const SHELL_AND_SSH = [
    { field: "host", value: "-oProxyCommand=sh" },
    { field: "host", value: "edge-8;id" },
    { field: "host", value: "$(id)" },
    { field: "host", value: "edge 8" },
    { field: "host", value: "edge-8'" },
    { field: "host", value: "" },
    { field: "user", value: "-l" },
    { field: "user", value: "-oProxyCommand=sh" },
    { field: "user", value: "root;id" },
    { field: "user", value: "pun`id`" },
    { field: "user", value: "a b" },
    { field: "jump", value: "-oProxyCommand=sh" },
    { field: "jump", value: "bastion -p 1" },
    { field: "jump", value: "a,b,c,d,e" },
    { field: "jump", value: "bastion|id" },
    { field: "jump", value: "bastion.example.com:0" },
    { field: "jump", value: "ops@bastion.example.com:65536" },
    { field: "port", value: "0" },
    { field: "port", value: "65536" },
    { field: "port", value: "22 -v" },
    { field: "name", value: "edge 8" },
    { field: "name", value: "-edge" },
    { field: "name", value: "edge;id" },
    { field: "join", value: "short" },
    { field: "join", value: "made-up-join-code-0123456789;id" },
  ] as const;

  test("a shell word or an ssh option in any value is refused", () => {
    for (const { field, value } of SHELL_AND_SSH) {
      expect(Result.isFailure(installOf({ ...TARGET, [field]: value }))).toBe(
        true
      );
    }
  });

  test("a jump host may name any port ssh takes", () => {
    for (const jump of ["bastion:1", "ops@bastion.example.com:65535,edge-1"]) {
      expect(Result.isSuccess(installOf({ ...TARGET, jump }))).toBe(true);
    }
  });

  test("a missing user, host, port or name is refused, and so is a list with pick or an unknown id", () => {
    for (const field of ["user", "host", "port", "name", "agents"] as const) {
      const { [field]: _, ...rest } = TARGET;
      expect(Result.isFailure(installOf(rest))).toBe(true);
    }

    expect(Result.isFailure(installOf({ ...TARGET, apps: "pick" }))).toBe(true);
    expect(Result.isFailure(installOf({ ...TARGET, tools: "vim" }))).toBe(true);
  });

  test("the page refuses every value the spoke refuses for user, host, port, jump and name", () => {
    for (const { field, value } of SHELL_AND_SSH) {
      if (field === "join") {
        continue;
      }

      const fields = { ...TARGET, [field]: value };

      const problems = targetProblems({
        user: fields.user,
        host: fields.host,
        port: Number(fields.port),
        jump: fields.jump,
        name: fields.name,
      });

      expect(Object.keys(problems)).toContain(field satisfies Field);
      expect(Result.isFailure(targetOf(fields))).toBe(true);
    }
  });
});

describe("the ssh an install runs", () => {
  test("never asks for a password, and reaches the host through the jump on the port named", () => {
    expect(sshArgv(installed(TARGET))).toEqual([
      "ssh",
      "-T",
      "-o",
      "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=accept-new",
      "-o",
      "ConnectTimeout=20",
      "-o",
      "ServerAliveInterval=30",
      "-p",
      "2222",
      "-J",
      "ops@bastion.example.com",
      "pun@edge-8.example.com",
      "sh",
      "-s",
    ]);
  });

  test("without a jump host, ssh goes straight there", () => {
    expect(sshArgv(installed({ ...TARGET, jump: "" }))).not.toContain("-J");
  });
});

const scriptFor = (install: Install, hubUrl = Option.none<string>()) =>
  Result.getOrThrowWith(
    scriptOf(install, { trust: KEY, hubUrl }),
    (why) => new Error(why)
  );

describe("the script an install feeds the new machine", () => {
  test("runs devbox's installer with exactly the chosen ids, trusting the hub that signed", () => {
    const script = scriptFor(installed(TARGET));

    expect(script).toContain(
      "curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh"
    );
    expect(script).toContain(
      `sh "$installer" up --name 'edge-8' --agents 'claude,codex' --apps 'herdr' --tools 'node' --spoke --trust='${KEY}' </dev/null`
    );
    expect(script).not.toContain("--hub-url");
    expect(script).not.toContain("DEVBOX_JOIN");
    expect(script).not.toContain("--skills");
    expect(script.startsWith("{\n")).toBe(true);
    expect(script.endsWith("}\n")).toBe(true);
  });

  test("passes the chosen skills as --skills, quoted like every other value", () => {
    const script = scriptFor(installed({ ...TARGET, skills: " tstack " }));

    expect(script).toContain("--tools 'node' --skills 'tstack' --spoke");
    expect(scriptFor(installed({ ...TARGET, skills: "none" }))).toContain(
      "--skills 'none'"
    );
    expect(
      scriptFor(
        installed({ ...TARGET, skills: "acme/skills,acme/tools.v2@lint-v2" })
      )
    ).toContain("--skills 'acme/skills,acme/tools.v2@lint-v2' --spoke");
  });

  test("a join code goes in the environment, with this spoke's own hub", () => {
    const script = scriptFor(
      installed({ ...TARGET, join: JOIN }),
      Option.some(HUB)
    );

    expect(script).toContain(`DEVBOX_JOIN='${JOIN}' sh "$installer" up`);
    expect(script).toContain(`--hub-url '${HUB}'`);
    expect(script).not.toContain("--join");
  });

  test("a join code without a hub to join, or a key that is not one, is refused", () => {
    const withJoin = installed({ ...TARGET, join: JOIN });

    expect(
      Result.isFailure(
        scriptOf(withJoin, { trust: KEY, hubUrl: Option.none() })
      )
    ).toBe(true);
    expect(
      Result.isFailure(
        scriptOf(withJoin, {
          trust: KEY,
          hubUrl: Option.some("https://a$(id).example.com"),
        })
      )
    ).toBe(true);
    expect(
      Result.isFailure(
        scriptOf(installed(TARGET), { trust: "x;id", hubUrl: Option.none() })
      )
    ).toBe(true);
  });
});

const SIGN_IN = "Q7zX9kP2wM4rT8nL";
const PAIRING = "V3bN6cJ1hF5gD0sY";
const HIDDEN = "[link kept in the log on the machine]";

const piecesOf = (...secrets: readonly string[]) =>
  secrets.flatMap((secret) =>
    Array.from({ length: secret.length - 3 }, (_, at) =>
      secret.slice(at, at + 4)
    )
  );

const PIECES = piecesOf(SIGN_IN, PAIRING);

const leaked = (text: string) => PIECES.filter((piece) => text.includes(piece));

const taken = (text: string, ended = false, from = 0) => {
  const bytes = new TextEncoder().encode(text);

  return Effect.runSync(
    takeLines(
      (position, length) =>
        Effect.succeed(bytes.subarray(position, position + length)),
      bytes.length,
      from,
      ended
    )
  );
};

const allLines: (log: string, from?: number) => readonly string[] = (
  log,
  from = 0
) => {
  const read = taken(log, true, from);

  return read.more ? [...read.lines, ...allLines(log, read.next)] : read.lines;
};

describe("a read of a run's log", () => {
  test("takes whole lines while the run goes, the last line as it stands, and that line once it ended", () => {
    expect(taken("one\ntwo\nthr")).toEqual({
      lines: ["one", "two"],
      live: "thr",
      more: false,
      next: 8,
    });
    expect(taken("one\nthr 1%\rthr 2%", false).live).toBe("thr 1%");
    expect(taken("one\nthr 1%\rthr 2%", true).lines).toEqual(["one", "thr 2%"]);
    expect(taken("one\ntwo\nthr", true)).toEqual({
      lines: ["one", "two", "thr"],
      live: null,
      more: false,
      next: 11,
    });
  });

  test("shows what a progress bar left last, without colour, blank lines or one-time links", () => {
    expect(
      taken(
        "\u001B[32m✔\u001B[0m done\n\n  \ndownloading 10%\rdownloading 100%\r\nopen http://edge-8:3773/pair#token=made-up-pairing-token\n"
      ).lines
    ).toEqual([
      "✔ done",
      "downloading 100%",
      `open http://edge-8:3773/pair#token=${HIDDEN}`,
    ]);
  });

  test("from inside a line, it passes over the rest of that line unread", () => {
    const log = `open http://edge-8:3773/pair#token=${PAIRING}\nnext\n`;

    expect(
      Array.from({ length: log.indexOf("next") }, (_, from) =>
        taken(log, true, from + 1)
      ).filter(({ lines }) => lines.join(",") !== "next")
    ).toEqual([]);
  });

  test("from every byte of a log whose links cross where one read used to end, no part of them", () => {
    const bar = `${"downloading node ".repeat(12)}42%\r`;
    const signIn = `sign in to Tailscale at https://login.tailscale.com/a/${SIGN_IN}\n`;
    const pair = `open http://edge-8:3773/pair#token=${PAIRING}\n`;

    const fill = (bytes: number) =>
      `${bar.repeat(Math.ceil(bytes / bar.length)).slice(0, bytes - 1)}\r`;

    const log = [
      fill(LOG_BYTES - signIn.indexOf(SIGN_IN) - 6),
      signIn,
      fill(LOG_BYTES - pair.indexOf(PAIRING) - 6),
      pair,
      "devbox is ready\n",
    ].join("");

    const shown = Array.from({ length: log.length + 1 }, (_, from) => {
      const read = taken(log, true, from);

      return [...read.lines, read.live ?? ""].join("\n");
    });

    expect(shown.flatMap(leaked)).toEqual([]);
    expect(allLines(log)).toEqual([
      `sign in to Tailscale at ${HIDDEN}`,
      `open http://edge-8:3773/pair#token=${HIDDEN}`,
      "devbox is ready",
    ]);
  });

  test("a line of any length is one line, and one read goes through at most a megabyte of it", () => {
    const long = `${"\rdownloading 50%".repeat(LINE_BYTES / 8)}\nnext\n`;
    const first = taken(long, true);

    expect(first).toMatchObject({ lines: ["downloading 50%"], more: true });
    expect(first.next).toBeLessThanOrEqual(LINE_BYTES + 64 * 1024);
    expect(taken(long, true, first.next).lines).toEqual(["next"]);

    const quoted = `${'"\\'.repeat(240)}\n`.repeat(40);
    const read = taken(quoted);
    expect(read.more).toBe(true);
    expect(read.lines.length).toBeGreaterThan(0);
    expect(
      Buffer.byteLength(JSON.stringify(JSON.stringify({ lines: read.lines })))
    ).toBeLessThanOrEqual(LOG_REPLY_BYTES + 64);
  });
});

const waitForSpoke = async (err: () => string, attempts = 100) => {
  if (attempts <= 0 || err().includes("spoke:")) {
    return;
  }

  await Bun.sleep(20);
  await waitForSpoke(err, attempts - 1);
};

const setUp = async () => {
  const m = makeMachine({ userBus: true });
  m.respond = (argv) =>
    argv[0] === "systemd-detect-virt"
      ? { code: 0, stdout: "kvm\n", stderr: "" }
      : undefined;

  const r = await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    [
      "up",
      "--spoke",
      `--trust=${KEY}`,
      "--name",
      "edge-7",
      "--no-setup",
      "--agents",
      "none",
      "--tools",
      "none",
    ],
    { machine: m }
  );

  expect(r.code).toBe(0);

  return m;
};

const running = async (m: FakeMachine, ...flags: readonly string[]) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), `--trust=${KEY}`, ...flags],
    { machine: m }
  );

  await waitForSpoke(() => spoke.err());

  return { spoke, base: `http://127.0.0.1:${port}` };
};

const signed = async (base: string, action: Do, fields: Fields) => {
  const challenge = await fetch(`${base}/api/challenge`);
  const { nonce } = readJson(ChallengeSchema, await challenge.text());

  return signRequest(hubKey, new Date(), nonce, action, fields);
};

const ask = async (base: string, action: Do, fields: Fields) => {
  const request = await signed(base, action, fields);

  return await fetch(`${base}/api/do`, {
    method: "POST",
    headers: { "content-type": "application/json", ...request.headers },
    body: request.body,
  });
};

const textOf = async (response: Promise<Response>) => {
  const answered = await response;

  return await answered.text();
};

const statusOf = async (response: Promise<Response>) => {
  const answered = await response;

  return answered.status;
};

const reportOf = async (base: string) =>
  Schema.decodeUnknownSync(SpokeAnswer)(
    await textOf(fetch(`${base}/api/spoke`))
  );

const runsDirOf = (m: FakeMachine) => path.join(m.home, ".devbox-logs/runs");

const sshRuns = (m: FakeMachine) =>
  m.detached.filter(({ argv }) => argv[0] === "ssh");

describe("an install a trusted hub signed", () => {
  test("unsigned, or signed by a key the spoke does not trust, it is refused and nothing runs", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const request = await signed(base, "install", TARGET);

      const unsigned = await fetch(`${base}/api/do`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: request.body,
      });

      const stranger = signRequest(
        dashedHubKey(),
        new Date(),
        "made-up-nonce-0123456789",
        "install",
        TARGET
      );

      const untrusted = await fetch(`${base}/api/do`, {
        method: "POST",
        headers: { "content-type": "application/json", ...stranger.headers },
        body: stranger.body,
      });

      const forged = await fetch(`${base}/api/do`, {
        method: "POST",
        headers: { "content-type": "application/json", ...request.headers },
        body: request.body.replace("edge-8.example.com", "edge-9.example.com"),
      });

      expect([unsigned.status, untrusted.status, forged.status]).toEqual([
        403, 403, 403,
      ]);
      expect(sshRuns(m)).toEqual([]);
    } finally {
      await spoke.stop();
    }
  });

  test("a host or user that carries a shell word or an ssh option is refused with 400, and nothing runs", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const statuses = await Promise.all(
        [
          { host: "-oProxyCommand=sh" },
          { host: "edge-8;id" },
          { host: "$(id)" },
          { user: "-oProxyCommand=sh" },
          { user: "root;id" },
          { jump: "-oProxyCommand=sh" },
        ].map(async (bad) => {
          const response = await ask(base, "install", { ...TARGET, ...bad });
          readJson(ErrorSchema, await response.text());

          return response.status;
        })
      );

      expect(statuses).toEqual([400, 400, 400, 400, 400, 400]);
      expect(sshRuns(m)).toEqual([]);
      expect(spoke.err()).not.toContain("ProxyCommand");
    } finally {
      await spoke.stop();
    }
  });

  test("runs ssh with the installer and exactly the chosen ids, and records it as a run", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const response = await ask(base, "install", TARGET);
      expect(response.status).toBe(202);
      const { run } = readJson(Started, await response.text());

      const [ssh, ...more] = sshRuns(m);
      expect(more).toEqual([]);
      expect(ssh?.argv).toEqual(sshArgv(installed(TARGET)));
      expect(ssh?.input).toBe(scriptFor(installed(TARGET)));
      expect(ssh?.input).toContain(
        "--agents 'claude,codex' --apps 'herdr' --tools 'node'"
      );
      expect(spoke.err()).toContain(
        "spoke: the hub asked to install devbox on pun@edge-8.example.com as edge-8, running ssh"
      );

      const { runs } = await reportOf(base);
      expect(runs?.[0]).toMatchObject({
        id: run,
        what: "install",
        status: "running",
        install: {
          name: "edge-8",
          user: "pun",
          host: "edge-8.example.com",
          port: 2222,
          jump: "ops@bastion.example.com",
          agents: ["claude", "codex"],
          apps: ["herdr"],
          tools: ["node"],
        },
      });
      expect(runs?.[0]?.install).not.toHaveProperty("skills");

      endRun(m, 0, "devbox: cloning\n✔ T3 Code answers on edge-8\n");

      const after = await reportOf(base);
      expect(after.runs?.[0]).toMatchObject({ id: run, status: "ok" });
    } finally {
      await spoke.stop();
    }
  });

  test("an install that names skills passes them as --skills, and its record keeps them", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const response = await ask(base, "install", {
        ...TARGET,
        skills: "emil,grilling",
      });

      expect(response.status).toBe(202);

      const [ssh] = sshRuns(m);
      expect(ssh?.input).toContain(
        "--tools 'node' --skills 'emil,grilling' --spoke"
      );

      const { runs } = await reportOf(base);
      expect(runs?.[0]?.install?.skills).toEqual(["emil", "grilling"]);
    } finally {
      await spoke.stop();
    }
  });

  test("an install that names refs passes them as --skills, and its record keeps them as refs", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const response = await ask(base, "install", {
        ...TARGET,
        skills: "acme/skills@two,grilling",
      });

      expect(response.status).toBe(202);

      const [ssh] = sshRuns(m);
      expect(ssh?.input).toContain(
        "--tools 'node' --skills 'acme/skills@two,mattpocock/skills@grilling' --spoke"
      );

      const { runs } = await reportOf(base);
      expect(runs?.[0]?.install?.skills).toEqual([
        "acme/skills@two",
        "mattpocock/skills@grilling",
      ]);
    } finally {
      await spoke.stop();
    }
  });

  test("an install whose skills carry a shell word is refused, and runs no ssh", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const statuses = await Promise.all(
        REFUSED_SKILLS.map(async (skills) => {
          const response = await ask(base, "install", { ...TARGET, skills });

          return response.status;
        })
      );

      expect(statuses).toEqual(REFUSED_SKILLS.map(() => 400));
      expect(sshRuns(m)).toEqual([]);
    } finally {
      await spoke.stop();
    }
  });

  test("a join code reaches only the script ssh reads, never the process list, the record, the report or the log", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m, "--hub-url", HUB);

    try {
      const response = await ask(base, "install", { ...TARGET, join: JOIN });
      expect(response.status).toBe(202);
      const { run } = readJson(Started, await response.text());

      const [ssh] = sshRuns(m);
      expect(ssh?.input).toContain(`DEVBOX_JOIN='${JOIN}'`);
      expect(ssh?.input).toContain(`--hub-url '${HUB}'`);
      expect(JSON.stringify(ssh?.argv)).not.toContain(JOIN);
      expect(JSON.stringify(m.processes)).not.toContain(JOIN);
      expect(
        readdirSync(runsDirOf(m)).filter((f) => f.endsWith(".in"))
      ).toEqual([]);

      const record = readFileSync(
        path.join(runsDirOf(m), `${run}.json`),
        "utf-8"
      );

      expect(record).not.toContain(JOIN);
      expect(JSON.stringify(await reportOf(base))).not.toContain(JOIN);

      endRun(m, 0, "joined the hub at https://hub.example.com as edge-8\n");
      const read = await ask(base, "log", { run, from: "0" });
      expect(await read.text()).not.toContain(JOIN);
      expect(spoke.err()).not.toContain(JOIN);
    } finally {
      await spoke.stop();
    }
  });

  test("a join code to a spoke that reports to no hub on Cloudflare is refused, and nothing runs", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const response = await ask(base, "install", { ...TARGET, join: JOIN });
      expect(response.status).toBe(400);
      expect(sshRuns(m)).toEqual([]);
    } finally {
      await spoke.stop();
    }
  });

  test("one run at a time: an install or an apply while an install goes starts nothing", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const first = await ask(base, "install", TARGET);
      const second = await ask(base, "install", { ...TARGET, name: "edge-9" });

      const apply = await ask(base, "apply", {
        agents: "none",
        apps: "none",
        tools: "none",
      });

      expect([first.status, second.status, apply.status]).toEqual([
        202, 409, 409,
      ]);
      expect(m.detached).toHaveLength(1);
    } finally {
      await spoke.stop();
    }
  });

  test("its log reads from a byte to the next, and says when the run ended and how", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    const read = async (run: string, from: number) =>
      readJson(
        Chunk,
        await textOf(ask(base, "log", { run, from: String(from) }))
      );

    try {
      const { run } = readJson(
        Started,
        await textOf(ask(base, "install", TARGET))
      );

      const empty = await read(run, 0);
      expect(empty).toMatchObject({ lines: [], next: 0, status: "running" });

      endRun(
        m,
        255,
        "pun@edge-8.example.com: Permission denied (publickey).\n"
      );
      const first = await read(run, 0);

      expect(first).toMatchObject({
        from: 0,
        lines: ["pun@edge-8.example.com: Permission denied (publickey)."],
        more: false,
        status: "failed",
        code: 255,
      });

      expect(await read(run, first.next)).toMatchObject({
        lines: [],
        next: first.next,
        more: false,
      });
    } finally {
      await spoke.stop();
    }
  });

  test("a log read for no run it recorded is 404, and one with a bad id or byte is 400", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const statuses = await Promise.all(
        [
          { run: "20261203T101500123Z-abcdef", from: "0" },
          { run: "../machine", from: "0" },
          { run: "20261203T101500123Z-abcdef", from: "-1" },
          { run: "20261203T101500123Z-abcdef" },
        ].map(async (fields) => await statusOf(ask(base, "log", fields)))
      );

      expect(statuses).toEqual([404, 400, 400, 400]);
    } finally {
      await spoke.stop();
    }
  });
});

describe("a hub reading a run's log", () => {
  const LiveChunk = Schema.Struct({
    ...Chunk.fields,
    live: Schema.optional(Schema.NullOr(Schema.String)),
  });

  const reader = (base: string, run: string) => async (from: number) =>
    readJson(
      LiveChunk,
      await textOf(ask(base, "log", { run, from: String(from) }))
    );

  type Read = (from: number) => Promise<typeof LiveChunk.Type>;

  interface Followed {
    readonly lines: readonly string[];
    readonly live: string | null;
    readonly reads: number;
  }

  const followed: (
    read: Read,
    from?: number,
    lines?: readonly string[],
    reads?: number
  ) => Promise<Followed> = async (read, from = 0, lines = [], reads = 1) => {
    const chunk = await read(from);
    const all = [...lines, ...chunk.lines];

    if (chunk.next === from && !chunk.more) {
      return { lines: all, live: chunk.live ?? null, reads };
    }

    return await followed(read, chunk.next, all, reads + 1);
  };

  const shownFrom: (
    read: Read,
    froms: readonly number[]
  ) => Promise<readonly string[]> = async (read, froms) => {
    if (froms.length === 0) {
      return [];
    }

    const now = await Promise.all(
      froms.slice(0, 8).map(async (from) => {
        const chunk = await read(from);

        return [...chunk.lines, chunk.live ?? ""].join("\n");
      })
    );

    return [...now, ...(await shownFrom(read, froms.slice(8)))];
  };

  const installing = async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    const { run } = readJson(
      Started,
      await textOf(ask(base, "install", TARGET))
    );

    return {
      m,
      spoke,
      read: reader(base, run),
      report: async () => await reportOf(base),
      write: (text: string) => {
        appendFileSync(path.join(runsDirOf(m), `${run}.log`), text);
      },
    };
  };

  test("from any byte it gives no part of a one-time link", async () => {
    const { m, spoke, read } = await installing();

    const log = [
      "==> devbox",
      `To finish, sign in to Tailscale at https://login.tailscale.com/a/${SIGN_IN}`,
      `open http://edge-8:3773/pair#token=${PAIRING}&from=hub`,
      "devbox is ready",
      "",
    ].join("\n");

    try {
      endRun(m, 0, log);

      const reads = await shownFrom(
        read,
        Array.from({ length: log.length + 1 }, (_, from) => from)
      );

      expect(reads.flatMap(leaked)).toEqual([]);
      expect(reads[0]?.split("\n").slice(0, 4)).toEqual([
        "==> devbox",
        `To finish, sign in to Tailscale at ${HIDDEN}`,
        `open http://edge-8:3773/pair#token=${HIDDEN}&from=hub`,
        "devbox is ready",
      ]);
    } finally {
      await spoke.stop();
    }
  });

  test("a link that crosses where one read used to end stays hidden, from any byte near it", async () => {
    const { m, spoke, read } = await installing();
    const bar = "downloading 42%\r";
    const link = `open http://edge-8:3773/pair#token=${PAIRING}\n`;
    const across = LOG_BYTES - link.indexOf(PAIRING) - 6;
    const log = `${bar.repeat(Math.ceil(across / bar.length)).slice(0, across - 1)}\r${link}devbox is ready\n`;

    try {
      endRun(m, 0, log);

      expect(await followed(read)).toMatchObject({
        lines: [
          `open http://edge-8:3773/pair#token=${HIDDEN}`,
          "devbox is ready",
        ],
        live: null,
      });

      const reads = await shownFrom(
        read,
        Array.from({ length: 128 }, (_, at) => across - 64 + at)
      );

      expect(reads.flatMap(leaked)).toEqual([]);
    } finally {
      await spoke.stop();
    }
  });

  test("a line longer than a read comes out once, as its progress bar last stood", async () => {
    const { m, spoke, read } = await installing();
    let bar = "";

    for (let tenth = 0; tenth <= 1000; tenth += 1) {
      bar += `\rdownloading bun ${(tenth / 10).toFixed(1)}%`;
    }

    try {
      endRun(m, 0, `${bar}\nnext step\n`);

      const { lines } = await followed(read);

      expect(lines).toEqual(["downloading bun 100.0%", "next step"]);
    } finally {
      await spoke.stop();
    }
  });

  test("a line of megabytes comes out once, in few reads, each one fitting a socket frame", async () => {
    const { m, spoke, read } = await installing();
    const redraw = "\rdownloading node 50%";

    try {
      endRun(m, 0, `${redraw.repeat(150_000)}\nnext step\n`);

      const shown = await followed(async (from) => {
        const chunk = await read(from);

        expect(
          Buffer.byteLength(JSON.stringify(JSON.stringify(chunk)))
        ).toBeLessThanOrEqual(LOG_REPLY_BYTES + 256);

        return chunk;
      });

      expect(shown.lines).toEqual(["downloading node 50%", "next step"]);
      expect(shown.reads).toBeLessThan(10);
    } finally {
      await spoke.stop();
    }
  });

  test("while a line is still being written, a read says how it stands now, and the line comes once it ends", async () => {
    const { m, spoke, read, write } = await installing();

    try {
      write("==> bun\ndownloading 10%\rdownloading 20%\rdownl");
      const first = await read(0);

      expect(first).toMatchObject({
        lines: ["==> bun"],
        live: "downloading 20%",
        more: false,
      });

      write("oading 30%\r");
      const second = await read(first.next);

      expect(second).toMatchObject({ lines: [], live: "downloading 30%" });

      write("\n");
      endRun(m, 0, "==> node\n");

      expect(await read(second.next)).toMatchObject({
        lines: ["downloading 30%", "==> node"],
        live: null,
        status: "ok",
      });
    } finally {
      await spoke.stop();
    }
  });

  test("the report's last lines give no part of a link that a line longer than its read carries", async () => {
    const { m, spoke, report } = await installing();
    const token = PAIRING.repeat(5000);

    try {
      endRun(m, 0, `open http://edge-8:3773/pair#token=${token}`);

      const { runs } = await report();

      expect(leaked(JSON.stringify(runs?.[0]?.tail))).toEqual([]);
    } finally {
      await spoke.stop();
    }
  });
});
