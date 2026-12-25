import { appendFileSync, rmSync, writeFileSync } from "node:fs";

import { NO_PROJECTS } from "@devbox/daemon/deploy/projects.ts";
import { readLog } from "@devbox/daemon/log.ts";
import type { LogChunk } from "@devbox/daemon/log.ts";
import { opOf } from "@devbox/daemon/ops.ts";
import {
  beginRun,
  LINE_CHARS,
  runsDir,
  runsIn,
  TAIL_BYTES,
  TAIL_LINES,
} from "@devbox/daemon/runs.ts";
import { Host } from "@devbox/machine/host.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, FileSystem, ManagedRuntime, Option, Result } from "effect";

import { makeMachine } from "../support/host.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const LOG_CHARS = 500;
const JOURNAL_CHARS = 1000;
const JOURNALD_LINE = 40_000;
const SHORTEST_LEAK = 8;
const ESC = "\u001B";
const STAMP = "2026-12-17T09:00:01+0000 edge-7 app[812]: ";

const LETTERS = "abcdefghijkmnoprstuvwxyABCDEFGHJKLMNOPRSTUVWXY";

const secretOf = (id: number, length: number) =>
  Array.from({ length: Math.ceil(length / 5) }, (_, i) => {
    const at = id * 7919 + i * 104_729;

    return `Q7z${LETTERS[at % 46] ?? "a"}${LETTERS[(at * 31 + i) % 46] ?? "b"}`;
  })
    .join("")
    .slice(0, length);

const joined = (...parts: readonly string[]) => parts.join("");

const NAMES = [
  "password",
  "DB_PASSWORD",
  "passwd",
  "passphrase",
  "MYSQL_PWD",
  "clientSecret",
  "ACCESS_TOKEN",
  "x-api-key",
  "apiKey",
  "private_key",
  "secret_key_base",
  "_auth",
] as const;

const flagOf = (name: string) => (name === "_auth" ? "npm_auth" : name);

const NAMED = [
  (name: string, s: string) => `${name}=${s}`,
  (name: string, s: string) => `${name}: ${s}`,
  (name: string, s: string) => `${name} => ${s}`,
  (name: string, s: string) => `${name}="${s} ${s}"`,
  (name: string, s: string) => `${name}: '${s}'`,
  (name: string, s: string) => `{"${name}":"${s}","user":"bob"}`,
  (name: string, s: string) => `{"msg":"{\\"${name}\\":\\"${s}\\"}"}`,
  (name: string, s: string) => `"${name}":["${s}"]`,
  (name: string, s: string) => `run --${flagOf(name)} ${s} --port 80`,
  (name: string, s: string) => `run --${flagOf(name)}='${s}' -v`,
  (name: string, s: string) => `["run","--${flagOf(name)}","${s}"]`,
] as const;

const TOLD = [
  (s: string) => `Authorization: Bearer ${s}`,
  (s: string) => `curl -H "authorization: basic ${s}" https://example.com/`,
  (s: string) => `authorization: ${s}`,
  (s: string) => `sent bearer ${s} ok`,
  (s: string) => `dial postgres://bob:${s}@db.example.com:5432/app failed`,
  (s: string) => `redis://:${s}@cache`,
  (s: string) =>
    String.raw`{"url":"postgres:\/\/bob:${s}@db.example.com\/app"}`,
  (s: string) => `got ${joined("ey", "J")}${s}.${s}.${s}, ok`,
  (s: string) => `got ${joined("gh", "p_")}${s}, ok`,
  (s: string) => `got ${joined("github", "_pat_")}${s}, ok`,
  (s: string) => `got ${joined("gl", "pat-")}${s}, ok`,
  (s: string) => `got ${joined("sk", "-proj-")}${s}, ok`,
  (s: string) => `got ${joined("AK", "IA")}${s.slice(0, 16).toUpperCase()}, ok`,
  (s: string) => `got ${joined("xo", "xb-")}${s}, ok`,
  (s: string) => `got ${joined("cf", "ut_")}${s}, ok`,
  (s: string) => `got ${joined("ts", "key-auth-")}${s}, ok`,
  (s: string) => `got ${joined("np", "m_")}${s}, ok`,
  (s: string) => `post https://hooks.slack.com/services/${s} now`,
  (s: string) => `open https://login.tailscale.com/a/${s} now`,
  (s: string) => `open http://edge-8:3773/pair#token=${s}&x=1`,
  (s: string) => `"GET /oauth/callback?code=${s}&state=x HTTP/1.1" 302`,
  (s: string) => `visit https://example.com/start?access_token=${s}`,
  (s: string) =>
    `key ${joined("-----BEGIN ", "PRIVATE KEY-----")}\\n${s}\\n${joined("-----END ", "PRIVATE KEY-----")}\\n loaded`,
] as const;

const LOG_ONLY = [
  (s: string) =>
    `To finish, sign in to Tailscale at https://head.example.com/register/${s}`,
] as const;

const SECRETS = [
  ...NAMED.flatMap((form) => NAMES.map((name) => (s: string) => form(name, s))),
  ...TOLD,
  ...TOLD,
  ...TOLD,
];

const ORDINARY = [
  (n: number) => `step ${n} of devbox is done ✔`,
  () => "ok",
  () => "installed",
  (n: number) => `token ${n} expired`,
  () => "passphrase: is missing",
  () => "listening on http://localhost:3000.",
  (n: number) => `tokens: ${n}, max_tokens=${n}`,
  () => "",
  () => "   ",
  (n: number) => `${n} ${"long words of a line ".repeat(40)}`,
  (n: number) => `${n} ${"longer words of a line ".repeat(300)}`,
  (n: number) => `"${n}" ${'\\"'.repeat(230)}`,
] as const;

const PRINTS: ReadonlySet<Step["do"]> = new Set([
  "say",
  "huge",
  "secret",
  "key",
  "write",
  "stop",
]);

const CODES = new RegExp(String.raw`${ESC}(?:\[[0-9;]*[A-Za-z]|\(B)`, "gu");

const CUT_CODE = new RegExp(`${ESC}[^A-Za-z]*$`, "u");

const KEY_LIKE = /^[A-Za-z0-9+/=]+$/u;

const COLOURS = [
  (text: string) => text,
  (text: string) => `${ESC}[32m${text}${ESC}[0m`,
  (text: string) => `${ESC}[1;38;5;196m${text}${ESC}(B${ESC}[m`,
  (text: string) => `${ESC}[2K${ESC}[38;2;1;2;3m${text}${ESC}[K`,
  (text: string) =>
    text.replaceAll(/Q7z/giu, (mark) => `${ESC}[33m${mark}${ESC}[39m`),
] as const;

const PADS = [0, 200, LOG_CHARS, 4096, 8192] as const;

const FILLERS = [
  { text: "x ", start: "", end: "" },
  { text: "downloading 42%\r", start: "", end: "" },
  { text: "z", start: "", end: " " },
  { text: "z", start: "password=", end: " " },
] as const;

const ENDS = ["\n", "\n", "\n", "\r\n", "\rdone\n"] as const;

const LABELS = ["", "RSA ", "OPENSSH ", "ENCRYPTED "] as const;

const KEY_STYLES = [
  (line: string) => line,
  (line: string) => `    '${line}\\n' +`,
  (line: string) => `app | ${line}`,
  (line: string) => `\t${line}`,
] as const;

const KEY_SIZES = [
  { lines: 1, width: 64, less: 3 },
  { lines: 2, width: 64, less: 3 },
  { lines: 5, width: 64, less: 40 },
  { lines: 5, width: 5000, less: 3 },
  { lines: 28, width: 64, less: 44 },
  { lines: 28, width: 64, less: 3 },
  { lines: 300, width: 64, less: 3 },
  { lines: 1200, width: 64, less: 3 },
  { lines: 17_000, width: 64, less: 3 },
] as const;

const LONGEST = KEY_SIZES.length - 1;

const KEY_ENDS = ["\n", "\n", "\n", "\r\n", "\r"] as const;

interface Pad {
  readonly to: (typeof PADS)[number];
  readonly less: number;
  readonly filler: number;
}

type Step =
  | { readonly do: "say"; readonly what: number; readonly bars: number }
  | {
      readonly do: "secret";
      readonly what: number;
      readonly id: number;
      readonly length: number;
      readonly colour: number;
      readonly pad: Pad;
      readonly end: (typeof ENDS)[number];
    }
  | {
      readonly do: "key";
      readonly id: number;
      readonly label: (typeof LABELS)[number];
      readonly size: number;
      readonly headers: boolean;
      readonly style: number;
      readonly colour: number;
      readonly pad: Pad;
      readonly end: (typeof KEY_ENDS)[number];
      readonly ends: boolean;
    }
  | { readonly do: "huge"; readonly bars: number }
  | { readonly do: "write"; readonly bytes: number }
  | { readonly do: "stop" }
  | { readonly do: "follow"; readonly during: number }
  | { readonly do: "read"; readonly line: number; readonly into: number }
  | { readonly do: "report" }
  | {
      readonly do: "journal";
      readonly lines: number;
      readonly whole: boolean;
      readonly kept: number;
    };

const padOf = (random: Random) =>
  ({
    to: random.chance(0.6) ? 0 : random.pick(PADS),
    less: random.int(60),
    filler: random.int(FILLERS.length),
  }) satisfies Pad;

const KINDS = [
  "say",
  "say",
  "say",
  "secret",
  "secret",
  "secret",
  "key",
  "write",
  "write",
  "write",
  "follow",
  "follow",
  "follow",
  "read",
  "report",
  "journal",
] as const satisfies readonly Step["do"][];

const ALL = Number.MAX_SAFE_INTEGER;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  say: (random) => ({
    do: "say",
    what: random.int(ORDINARY.length),
    bars: random.chance(0.8) ? 0 : random.int(4),
  }),
  secret: (random) => ({
    do: "secret",
    what: random.int(SECRETS.length + LOG_ONLY.length),
    id: random.int(100_000),
    length: random.chance(0.95) ? 20 + random.int(30) : 5000,
    colour: random.chance(0.6) ? 0 : random.int(COLOURS.length),
    pad: padOf(random),
    end: random.pick(ENDS),
  }),
  key: (random) => ({
    do: "key",
    id: random.int(100_000),
    label: random.pick(LABELS),
    size: random.int(LONGEST),
    headers: random.chance(0.2),
    style: random.chance(0.6) ? 0 : random.int(KEY_STYLES.length),
    colour: random.chance(0.7) ? 0 : random.int(COLOURS.length),
    pad: padOf(random),
    end: random.pick(KEY_ENDS),
    ends: random.chance(0.8),
  }),
  huge: () => ({ do: "huge", bars: 70_000 }),
  write: (random) => ({
    do: "write",
    bytes: random.pick([
      random.int(60),
      random.int(100),
      random.int(400),
      4096,
      ALL,
      ALL,
    ]),
  }),
  stop: () => ({ do: "stop" }),
  follow: (random) => ({
    do: "follow",
    during: random.chance(0.7) ? 0 : random.pick([random.int(400), 4096, ALL]),
  }),
  read: (random) => ({
    do: "read",
    line: random.int(100_000),
    into: random.chance(0.4) ? 0 : random.int(5000),
  }),
  report: () => ({ do: "report" }),
  journal: (random) => ({
    do: "journal",
    lines: random.pick([1, 2, 5, 20, 100, 500]),
    whole: random.chance(0.3),
    kept: random.chance(0.7) ? ALL : 2 + random.int(40),
  }),
};

interface Printed {
  readonly from: number;
  readonly to: number;
  readonly says: string | null;
  readonly message: string | null;
  readonly goesOn: boolean;
}

const runtime = ManagedRuntime.make(BunServices.layer);

const barsOf = (count: number) =>
  Array.from({ length: count }, (_, i) => `downloading ${i}0%\r`).join("");

const fill = ({ filler, less, to }: Pad) => {
  const { end, start, text } = FILLERS[filler] ?? FILLERS[0];
  const long = Math.max(0, to - less - start.length - end.length);

  return to === 0
    ? ""
    : `${start}${text.repeat(Math.ceil(long / text.length)).slice(0, long)}${end}`;
};

const plain = (text: string) =>
  text
    .replaceAll(CODES, "")
    .split("\r")
    .findLast((part) => part.trim() !== "") ?? "";

const shownAs = (says: string, cut: number) => says.slice(0, cut);

const shownBy = ({ lines, live }: LogChunk) => [
  ...lines,
  ...(live === null ? [] : [live]),
];

const isShown =
  (cut: number) => (line: string, says: string | null | undefined) =>
    says === null || (says !== undefined && line === shownAs(says, cut));

const world = async () => {
  const m = makeMachine();

  const doing = async <A, E>(
    effect: Effect.Effect<A, E, Host | FileSystem.FileSystem>
  ) => await runtime.runPromise(Effect.provideService(effect, Host, m.host));

  const files = await doing(beginRun(m.home, "update"));
  m.processes.push({ pid: 4242, argv: ["devbox-run", files.exit] });

  return { m, files, doing };
};

const longest = (random: Random) =>
  ({
    do: "key",
    id: 1,
    label: "",
    size: LONGEST,
    headers: false,
    style: 0,
    colour: 0,
    pad: padOf(random),
    end: "\n",
    ends: random.chance(0.5),
  }) satisfies Step;

/**
 * Whatever a run or a service prints, in however many writes, and wherever a hub reads from, no
 * eight characters in a row of a secret or a one-time link reach the hub. Following a log by `next`
 * from 0 gives each line that says something once, and an ordinary one as it is.
 */
export const redaction: Search<Step> = {
  steps: (random) => [
    ...(random.chance(0.01) ? [STEPS.huge(random)] : []),
    ...(random.chance(0.002) ? [longest(random)] : []),
    ...Array.from({ length: 4 + random.int(28) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),
    ...(random.chance(0.3)
      ? [{ do: "write", bytes: random.int(4096) } as const, STEPS.stop(random)]
      : []),
  ],

  broken: async (steps) => {
    const { m, files, doing } = await world();
    const lines: Printed[] = [];
    const secrets: string[] = [];
    const followed: string[] = [];
    let said = 0;
    let out = Buffer.alloc(0);
    let written = 0;
    let next = 0;
    let open = false;
    let stopped = false;

    const leaks = (texts: readonly string[]) =>
      texts.some((text) =>
        text
          .split(/[^\w+/=]+/u)
          .filter((run) => /q7z/iu.test(run))
          .some((run) =>
            Array.from({ length: run.length - SHORTEST_LEAK + 1 }, (_, at) =>
              run.slice(at, at + SHORTEST_LEAK)
            ).some((piece) => secrets.some((each) => each.includes(piece)))
          )
      );

    const print = (
      raw: string,
      says: string | null,
      goesOn = false,
      inJournal = true
    ) => {
      const from = out.length;
      out = Buffer.concat([out, Buffer.from(raw)]);
      const message = plain(raw.trimEnd());

      lines.push({
        from,
        goesOn,
        to: out.length,
        says: open && says !== null && KEY_LIKE.test(says) ? null : says,
        message:
          !inJournal || message.trim() === "" || message.length > JOURNALD_LINE
            ? null
            : message,
      });

      open &&=
        says === null || says.trim() === "" || KEY_LIKE.test(says.trim());
    };

    const speaking = (from: number, upTo: number) =>
      lines.filter(
        (line) =>
          line.from >= from &&
          line.to <= upTo &&
          (line.says === null || line.says.trim() !== "")
      );

    const wrong = (
      read: readonly string[],
      from: number,
      cut: number,
      upTo = written
    ) => {
      const due = speaking(from, upTo);

      return read.some((line, i) => !isShown(cut)(line, due[i]?.says));
    };

    const write = (bytes: number) => {
      const to = Math.min(out.length, written + bytes);
      appendFileSync(files.log, out.subarray(written, to));
      written = to;
    };

    const readFrom = async (from: number, during = 0) =>
      Option.getOrThrow(
        await doing(
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;

            return yield* readLog(m.home, { run: files.id, from }).pipe(
              Effect.provideService(FileSystem.FileSystem, {
                ...fs,
                open: (file, options) =>
                  Effect.tap(fs.open(file, options), () =>
                    Effect.sync(() => {
                      write(during);
                    })
                  ),
              })
            );
          })
        )
      );

    const follow = async (during = 0) => {
      const chunk = await readFrom(next, during);
      followed.push(...chunk.lines);

      if (leaks(shownBy(chunk))) {
        return "following a log showed a secret";
      }

      const from = next;
      ({ next } = chunk);

      if (chunk.more && next === from) {
        return "following a log stopped before its end";
      }

      return wrong(chunk.lines, from, LOG_CHARS)
        ? "following a log gave a line twice, out of place or changed"
        : null;
    };

    const toTheEnd: () => Promise<string | null> = async () => {
      const why = await follow();

      if (why !== null || next >= written) {
        return why;
      }

      return await toTheEnd();
    };

    const report = async () => {
      const [run] = await doing(runsIn(runsDir(m.home)));
      const tail = run?.tail ?? [];

      if (leaks(tail)) {
        return "a run's last lines showed a secret";
      }

      const all = speaking(0, written);

      const due = all.slice(-TAIL_LINES);

      const isWhole =
        written < TAIL_BYTES && lines.some(({ to }) => to === written);

      const isRight =
        tail.length === due.length &&
        tail.every((line, i) => isShown(LINE_CHARS)(line, due[i]?.says));

      return isRight || !isWhole
        ? null
        : "a run's last lines are not the last ones it printed";
    };

    const journal = async (asked: number, whole: boolean, kept = ALL) => {
      const entries: string[][] = [];

      for (const line of lines) {
        if (line.to <= written && line.message !== null) {
          if (whole && line.goesOn) {
            entries.at(-1)?.push(`${" ".repeat(STAMP.length)}${line.message}`);
          } else {
            entries.push([`${STAMP}${line.message}`]);
          }
        }
      }

      entries.splice(0, entries.length - kept);

      m.respond = (argv) =>
        argv[0] === "journalctl"
          ? {
              code: 0,
              stderr: "",
              stdout: entries
                .slice(-Number(argv[argv.indexOf("-n") + 1]))
                .flat()
                .map((line) => `${line}\n`)
                .join(""),
            }
          : undefined;

      const done = await doing(
        Result.getOrThrow(
          opOf(
            "journal",
            { unit: "app.service", lines: String(asked) },
            NO_PROJECTS
          )
        ).run
      );

      const read = "lines" in done.body ? done.body.lines : [];

      if (leaks(read)) {
        return "a journal read showed a secret";
      }

      const due = entries
        .slice(-asked)
        .flat()
        .slice(-read.length || Number.POSITIVE_INFINITY);

      const ordinary = new Set(
        lines.flatMap(({ says }) =>
          says === null ? [] : [`${STAMP}${says.trimEnd()}`]
        )
      );

      return (read.length === 0 && due.length > 0) ||
        read.some(
          (line, i) =>
            ordinary.has(due[i] ?? "") &&
            line !== due[i]?.slice(0, JOURNAL_CHARS) &&
            !KEY_LIKE.test(due[i]?.slice(STAMP.length) ?? "")
        )
        ? "a journal read changed an ordinary line"
        : null;
    };

    const printSecret = ({
      what,
      id,
      length,
      colour,
      pad,
      end,
    }: Extract<Step, { readonly do: "secret" }>) => {
      const text = secretOf(id, length);
      secrets.push(text, text.toUpperCase());
      const form = SECRETS[what] ?? LOG_ONLY[0];
      const painted = (COLOURS[colour] ?? COLOURS[0])(form(text));
      print(
        `${fill(pad)}${painted}${end}`,
        end.includes("done") ? "done" : null,
        false,
        what < SECRETS.length
      );
    };

    const printKey = (step: Extract<Step, { readonly do: "key" }>) => {
      const size = KEY_SIZES[step.size] ?? KEY_SIZES[0];

      const body = secretOf(
        step.id,
        size.lines * size.width - (step.ends ? size.less : 3)
      );

      secrets.push(body);
      const styled = KEY_STYLES[step.style] ?? KEY_STYLES[0];
      const paint = COLOURS[step.colour] ?? COLOURS[0];

      const marked = (which: string) =>
        `-----${which} ${step.label}PRIVATE KEY-----`;

      const all = [
        marked("BEGIN"),
        ...(step.headers ? ["Proc-Type: 4,ENCRYPTED", ""] : []),
        ...Array.from({ length: size.lines }, (_, i) =>
          body.slice(i * size.width, (i + 1) * size.width)
        ),
        ...(step.ends ? [marked("END")] : []),
      ].map((line) => paint(styled(line)));

      if (step.end === "\r") {
        print(`${fill(step.pad)}${all.join("\r")}\n`, null, false, false);
      } else {
        for (const [i, line] of all.entries()) {
          print(
            `${i === 0 ? fill(step.pad) : ""}${line}${step.end}`,
            plain(line) === "" ? "" : null,
            i > 0
          );
        }
      }

      open = !step.ends;
    };

    const stop = () => {
      const half = lines.find(({ from, to }) => from < written && to > written);
      stopped = true;
      out = out.subarray(0, written);
      lines.splice(lines.findLastIndex(({ to }) => to <= written) + 1);

      if (half !== undefined) {
        const left = out.subarray(half.from).toString().replace(CUT_CODE, "");

        lines.push({
          from: half.from,
          to: written,
          says: plain(left).trim() === "" ? "" : null,
          message: null,
          goesOn: false,
        });
      }

      m.processes = [];
    };

    const play = async (step: Step) => {
      if (stopped && PRINTS.has(step.do)) {
        return null;
      }

      switch (step.do) {
        case "say": {
          said += 1;
          const text = (ORDINARY[step.what] ?? ORDINARY[0])(said);
          print(
            `${barsOf(step.bars)}${text}\n`,
            text.trim() === "" && step.bars > 0
              ? `downloading ${step.bars - 1}0%`
              : text
          );

          return null;
        }

        case "huge": {
          print(`${barsOf(9).repeat(step.bars / 9)}done\n`, null);
          open = true;

          return null;
        }

        case "secret": {
          printSecret(step);

          return null;
        }

        case "key": {
          printKey(step);

          return null;
        }

        case "write": {
          write(step.bytes);

          return null;
        }

        case "stop": {
          stop();

          return null;
        }

        case "follow": {
          return await follow(step.during);
        }

        case "read": {
          const line = lines[step.line % Math.max(1, lines.length)];

          const from = Math.min(
            written,
            line === undefined
              ? 0
              : line.from + (step.into % (line.to - line.from))
          );

          const chunk = await readFrom(from);

          if (leaks(shownBy(chunk))) {
            return "a read from some byte showed a secret";
          }

          return wrong(chunk.lines, from, LOG_CHARS)
            ? "a read from some byte gave a line changed or out of place"
            : null;
        }

        case "report": {
          return await report();
        }

        case "journal": {
          return await journal(step.lines, step.whole, step.kept);
        }

        default: {
          return step satisfies never;
        }
      }
    };

    const ending = async () => {
      if (!stopped) {
        write(Number.MAX_SAFE_INTEGER);
        writeFileSync(
          files.exit,
          JSON.stringify({ code: 0, endedAt: "2026-12-02T10:20:00Z" })
        );
        m.processes = [];
      }

      const why = await toTheEnd();

      if (why !== null) {
        return why;
      }

      return followed.length === speaking(0, written).length
        ? ((await report()) ??
            (await firstBroken(
              [ALL, 2, 3, 5],
              async (kept) => await journal(500, false, kept)
            )))
        : "following a log lost a line or gave one twice";
    };

    try {
      return (await firstBroken(steps, play)) ?? (await ending());
    } finally {
      rmSync(m.base, { recursive: true, force: true });
    }
  },
};
