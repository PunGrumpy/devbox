import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { actionLogFile } from "@devbox/daemon/action-log.ts";
import { answerer } from "@devbox/daemon/answer.ts";
import { readLog, takeLines } from "@devbox/daemon/log.ts";
import { filesOf, runsDir, runsIn, TAIL_LINES } from "@devbox/daemon/runs.ts";
import {
  KEY_HEADER,
  publicKeyOf,
  SIGNATURE_HEADER,
  signRequest,
} from "@devbox/machine/signed.ts";
import { Effect, Option, Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { runWith } from "./support/run.ts";

const HUB_KEY = generateKeyPairSync("ed25519").privateKey;
const RUN = "20261217T100000000Z-abcdef";
const STAMP = "2026-12-17T09:00:01+0000 edge-7 app[812]: ";
const KEPT_LINK = "[link kept in the log on the machine]";

const JournalSaid = Schema.Struct({
  lines: Schema.Array(Schema.String),
  cut: Schema.Boolean,
});

const journalText = async (printed: string, lines = 500) => {
  const m = makeMachine({ uid: 0, systemd: true });

  m.respond = (argv) =>
    argv[0] === "journalctl"
      ? {
          code: 0,
          stdout: printed
            .split(/(?<=\n)/u)
            .slice(-Number(argv[argv.indexOf("-n") + 1]))
            .join(""),
          stderr: "",
        }
      : undefined;

  const answer = answerer({
    trust: [publicKeyOf(HUB_KEY)],
    ops: ["journal"],
    log: actionLogFile(m.base),
  });

  const { value } = await runWith(
    m,
    Effect.gen(function* () {
      const challenged = yield* answer({ id: "c-1", ask: "challenge" });

      const { body, headers } = signRequest(
        HUB_KEY,
        new Date(),
        "nonce" in challenged ? challenged.nonce : "",
        "journal",
        { unit: "app.service", lines: String(lines) }
      );

      return yield* answer({
        id: "d-1",
        ask: "do",
        key: headers[KEY_HEADER],
        signature: headers[SIGNATURE_HEADER],
        body,
      });
    })
  );

  if (!("status" in value) || value.status !== 200) {
    throw new Error(
      `devboxd did not read the journal: ${JSON.stringify(value)}`
    );
  }

  return value.body;
};

const journalOf = async (messages: readonly string[], asked?: number) => {
  const printed = messages.map((message) => `${STAMP}${message}\n`).join("");
  const { lines } = readJson(JournalSaid, await journalText(printed, asked));

  return lines.map((line) => line.slice(STAMP.length));
};

const machineThatRan = (printed: string) => {
  const m = makeMachine();
  const data = path.join(m.base, "data");
  const files = filesOf(runsDir(data), RUN);
  mkdirSync(runsDir(data), { recursive: true });
  writeFileSync(files.log, printed);
  writeFileSync(
    files.record,
    JSON.stringify({ what: "apply", startedAt: "2026-12-17T10:00:00.000Z" })
  );
  writeFileSync(
    files.exit,
    JSON.stringify({ code: 0, endedAt: "2026-12-17T10:01:00.000Z" })
  );

  return { m, data };
};

const logFrom = async (printed: string, froms: readonly number[]) => {
  const { m, data } = machineThatRan(printed);

  const { value } = await runWith(
    m,
    Effect.forEach(froms, (from) => readLog(data, { run: RUN, from }))
  );

  return value.map(Option.getOrThrow);
};

const logOf = async (messages: readonly string[]) => {
  const [read] = await logFrom(`${messages.join("\n")}\n`, [0]);

  return read?.lines;
};

const tailOf = async (messages: readonly string[]) => {
  const { m, data } = machineThatRan(`${messages.join("\n")}\n`);
  const { value } = await runWith(m, runsIn(runsDir(data)));

  return value[0]?.tail;
};

const tailsOf = async (messages: readonly string[]) => {
  const starts = Array.from(
    { length: Math.ceil(messages.length / TAIL_LINES) },
    (_, i) => i * TAIL_LINES
  );

  const tails = await Promise.all(
    starts.map(
      async (at) => (await tailOf(messages.slice(at, at + TAIL_LINES))) ?? []
    )
  );

  return tails.flat();
};

const MIXED = "Zq7Rk2Wm9Xt4Vb8Nc3Lp6Hd1Jf5Gs0Ya";

const made = (prefix: string, length = 40) =>
  [prefix, MIXED.repeat(8).slice(0, length)].join("");

const SECRET = "hunter2-made-up";

const SAYS_SO = [
  [`Authorization: Bearer ${SECRET}`, "Authorization: Bearer [redacted]"],
  [
    `curl -H "authorization: basic ${SECRET}" https://example.com/`,
    'curl -H "authorization: basic [redacted]" https://example.com/',
  ],
  [`DB_PASSWORD=${SECRET} user=bob`, "DB_PASSWORD=[redacted] user=bob"],
  [`password: ${SECRET}, user: bob`, "password: [redacted], user: bob"],
  ["password: swordfish", "password: [redacted]"],
  [`clientSecret = '${SECRET} too'`, "clientSecret = '[redacted]'"],
  [
    `{"api_key":"${SECRET}\\" more","user":"bob"}`,
    '{"api_key":"[redacted]","user":"bob"}',
  ],
  [
    `{"msg":"{\\"password\\":\\"${SECRET}\\",\\"user\\":\\"bob\\"}","n":1}`,
    '{"msg":"{\\"password\\":\\"[redacted]\\",\\"user\\":\\"bob\\"}","n":1}',
  ],
  [`"x-api-key":["${SECRET}"]`, '"x-api-key":["[redacted]"]'],
  [
    `run --auth-token ${SECRET} --port 80`,
    "run --auth-token [redacted] --port 80",
  ],
  [`run --password '${SECRET} x' -v`, "run --password '[redacted]' -v"],
  [`["run","--api-key","${SECRET}"]`, '["run","--api-key","[redacted]"]'],
  [`private_key=${SECRET}`, "private_key=[redacted]"],
  [`passphrase: ${SECRET} and more words`, "passphrase: [redacted]"],
  [
    `dial postgres://bob:${SECRET}@db.example.com:5432/app failed`,
    "dial postgres://bob:[redacted]@db.example.com:5432/app failed",
  ],
  [`redis://:${SECRET}@cache`, "redis://:[redacted]@cache"],
  [
    `GET https://bob:${SECRET}&token=x@example.com/db`,
    "GET https://bob:[redacted]@example.com/db",
  ],
  [`dial postgres://bob:${SECRET}`, "dial postgres://bob:[redacted]"],
  ["PASSPHRASE=the made-up phrase", "PASSPHRASE=[redacted]"],
  ["passphrase: the made-up phrase", "passphrase: [redacted]"],
  [
    String.raw`{"url":"postgres:\/\/bob:${SECRET}@db.example.com\/app"}`,
    String.raw`{"url":"postgres:\/\/bob:[redacted]@db.example.com\/app"}`,
  ],
  [
    String.raw`{"to":"https:\/\/hooks.slack.com\/services\/${SECRET}"}`,
    String.raw`{"to":"https:\/\/hooks.slack.com\/services\/[redacted]"}`,
  ],
  [
    `App link: t3code://pair?pairingUrl=http%3A%2F%2Fedge-7%3A3773%2Fpair%23token%3D${SECRET}`,
    "App link: t3code://pair?pairingUrl=http%3A%2F%2Fedge-7%3A3773%2Fpair%23token%3D[redacted]",
  ],
  [
    `GET /in?next=%2Fback%3Fcode%3D${SECRET}%26state%3Dx`,
    "GET /in?next=%2Fback%3Fcode%3D[redacted]%26state%3Dx",
  ],
  [
    `GET /in?next=%252Fpair%2523token%253D${SECRET}&user=bob`,
    "GET /in?next=%252Fpair%2523token%253D[redacted]&user=bob",
  ],
  ["  █▀▀▀▀▀█ ▄▀ ▄█▄▀▀ █▀▀▀▀▀█  ", "  [redacted]"],
  ["  █ ███ █ █████ ██▄█ ███ █  ", "  [redacted]"],
] as const;

const TOKENS = [
  made("eyJ", 30) + made(".", 30) + made(".", 30),
  made(["gh", "p_"].join("")),
  made(["github", "_pat_"].join("")),
  made(["gl", "pat-"].join(""), 20),
  made(["sk", "-proj-"].join("")),
  made(["sk", "-ant-api03-"].join("")),
  ["AK", "IA", "MADEUPMADEUP2345"].join(""),
  made(["xo", "xb-"].join("")),
  made(["cf", "ut_"].join(""), 48),
  made(["ts", "key-auth-"].join("")),
  made(["np", "m_"].join(""), 36),
];

const ORDINARY = [
  "token expired",
  "bearer token expired",
  "invalid token: signature mismatch",
  "authorization: token expired",
  "password authentication failed for user bob",
  "Failed password for root from edge-9 port 22 ssh2",
  "tokens: 512, max_tokens=512",
  '{"token":null,"user":"bob"}',
  "run --token-file /run/app/token --password-file=/run/app/pw",
  "bob : TTY=pts/0 ; PWD=/home/bob ; USER=root ; COMMAND=/usr/bin/id",
  "HEAD is 5e6ed0cf48f269ff84a2adf4ffd56e1f02a8a361",
  `container ${"0af1".repeat(16)}`,
  "request f47ac10b-58cc-4372-a567-0e02b2c3d479 done",
  "Started devbox-updates.service - a task-runner-with-a-long-name-2.",
  "open http://edge-8:3773",
  "GET http://localhost:4873/@acme/app 200",
  "clone ssh://git@example.com/acme/app",
  "passphrase: is missing",
  "GET /in?next=%2Fuse%3Fmax_tokens%3D512",
  "██████████████████████████       50%",
  "▄▀█ ready",
  "listening on http://localhost:3000.",
  "exited with code=1 (code=exited, status=1)",
  "GET http://localhost:8080?email=bob@example.com http://localhost:8080?health=1",
  `ssh-ed25519 ${made("AAAA", 64)} bob@edge-7`,
];

const KEY_BODY = [made("MII", 61), made("q", 63), made("w", 63), "c2hvcnQ="];
const keyMarker = (which: string) => `-----${which} PRIVATE KEY-----`;
const KEY = [keyMarker("BEGIN"), ...KEY_BODY, keyMarker("END")];

const HIDDEN_KEY = [
  keyMarker("BEGIN"),
  ...KEY_BODY.map(() => "[redacted]"),
  keyMarker("END"),
];

const READS = [
  {
    name: "a signed journal read",
    read: async (messages: readonly string[]) => await journalOf(messages),
    cut: 1000 - STAMP.length,
  },
  { name: "a read of a run's log", read: logOf, cut: 500 },
  { name: "a run's last lines", read: tailsOf, cut: 200 },
];

describe.each(READS)("what a hub receives from $name", ({ cut, read }) => {
  test("a value whose key, flag, header or URL says it is secret is hidden, and what says so stays", async () => {
    expect(await read(SAYS_SO.map(([printed]) => printed))).toEqual(
      SAYS_SO.map(([, shown]) => shown)
    );
  });

  test("a token with a shape of its own is hidden wherever it stands", async () => {
    expect(await read(TOKENS.map((token) => `got ${token}, ok`))).toEqual(
      TOKENS.map(() => "got [redacted], ok")
    );
  });

  test("an ordinary line stays as it was", async () => {
    expect(await read(ORDINARY)).toEqual(ORDINARY);
  });

  test("a private key is hidden on every line, and the lines around it stay", async () => {
    expect(await read(["loading", ...KEY, "started"])).toEqual([
      "loading",
      ...HIDDEN_KEY,
      "started",
    ]);
  });

  test("a private key Node prints as a string on many lines is hidden", async () => {
    const printed = KEY.map((line) => `    '${line}\\n' +`);
    const shown = (await read(["{ key:", ...printed, "started"])) ?? [];

    expect(shown.slice(2, -2)).toEqual(KEY_BODY.map(() => "    '[redacted]"));
    expect(shown.at(-1)).toBe("started");
  });

  test("an encrypted private key Node prints as a string is hidden past its headers", async () => {
    const headers = [
      "Proc-Type: 4,ENCRYPTED",
      "DEK-Info: AES-256-CBC,0A1B",
      "",
    ];

    const [begins = "", ...rest] = KEY;

    const printed = [begins, ...headers, ...rest].map(
      (line) => `    '${line}\\n' +`
    );

    const shown = (await read(printed)) ?? [];

    expect(shown.slice(4, -1)).toEqual(KEY_BODY.map(() => "    '[redacted]"));
  });

  test("a private key on one line is hidden, and the line before it stays", async () => {
    const oneLine = KEY.join(String.raw`\n`);

    expect(await read(["started", `key ${oneLine} loaded`])).toEqual([
      "started",
      `key ${keyMarker("BEGIN")}[redacted]${keyMarker("END")} loaded`,
    ]);
  });

  test("a private key that never ends hides nothing that could not be part of one", async () => {
    expect(
      await read([keyMarker("BEGIN"), "user bob logged in", "started"])
    ).toEqual([keyMarker("BEGIN"), "user bob logged in", "started"]);
  });

  test("a token a cut to length goes through is hidden before the cut", async () => {
    const before = `${"x".repeat(cut - 10)} `;

    expect(await read([`${before}${TOKENS[1]} after`])).toEqual([
      `${before}[redacted`,
    ]);
  });
});

describe("a journal read", () => {
  test("hides a key whose first line is older than the lines asked for", async () => {
    expect(await journalOf([...KEY.slice(2), "started"])).toEqual([
      ...HIDDEN_KEY.slice(2),
      "started",
    ]);
  });

  test("hides a key whose first line is older than the lines asked for before its last line comes", async () => {
    expect(await journalOf(KEY.slice(0, -1), 2)).toEqual([
      "[redacted]",
      "[redacted]",
    ]);
    expect(await journalOf(KEY.slice(1, -1))).toEqual(
      KEY_BODY.map(() => "[redacted]")
    );
    expect(
      await journalOf(
        Array.from({ length: 1200 }, () => made("w", 63)),
        2
      )
    ).toEqual(["[redacted]", "[redacted]"]);
  });

  test("of a service that says one word a line shows them all", async () => {
    const said = Array.from({ length: 1200 }, () => "tick");

    expect(await journalOf(said, 3)).toEqual(["tick", "tick", "tick"]);
  });

  test("hides an encrypted private key Node prints as a string before its last line comes", async () => {
    const [begins = "", ...body] = KEY.slice(0, -1);

    const printed = [begins, "Proc-Type: 4,ENCRYPTED", "", ...body].map(
      (line) => `    '${line}\\n' +`
    );

    const shown = await journalOf(printed);

    expect(shown.slice(3)).toEqual(KEY_BODY.map(() => "    '[redacted]"));
  });

  test("hides a key one message holds, whose later lines journalctl indents", async () => {
    const indent = " ".repeat(STAMP.length);
    const message = KEY.join(`\n${indent}`);
    const text = await journalText(`${STAMP}${message}\n`);

    expect(readJson(JournalSaid, text).lines).toEqual([
      `${STAMP}${HIDDEN_KEY[0]}`,
      ...HIDDEN_KEY.slice(1).map((line) => `${indent}${line}`),
    ]);
  });

  test("does not say it cut a line it only hid a secret in", async () => {
    const text = await journalText(`${STAMP}token=${"z".repeat(5000)}\n`);

    expect(readJson(JournalSaid, text)).toEqual({
      lines: [`${STAMP}token=[redacted]`],
      cut: false,
    });
  });

  test("hides the one-time code in a link an access log shows", async () => {
    expect(
      await journalOf([
        `"GET /oauth/callback?code=${SECRET}&state=x HTTP/1.1" 302`,
        String.raw`{"url":"/oauth/callback?state=x\u0026code=${SECRET}"}`,
      ])
    ).toEqual([
      '"GET /oauth/callback?code=[redacted]&state=x HTTP/1.1" 302',
      String.raw`{"url":"/oauth/callback?state=x\u0026code=[redacted]"}`,
    ]);
  });

  test("hides a Tailscale sign-in link", async () => {
    expect(
      await journalOf(["visit: https://login.tailscale.com/a/made-up"])
    ).toEqual(["visit: https://login.tailscale.com/[redacted]"]);
  });

  test("of hostile lines of 200,000 characters takes time in proportion to their length", async () => {
    const hostile = [
      "password=",
      'password="\\',
      "token",
      "--token-",
      "://a:",
      "://a:@",
      String.raw`:\/\/a:`,
      "&code=",
      "passphrase: the ",
      "eyJ",
      "sk-",
      "bearer ",
      "authorization: ",
      "-----BEGIN ",
      keyMarker("BEGIN"),
      "A1a",
      ",a",
      "token%3D",
      "%25",
      "█",
      "█ ",
      "▀x",
      ": ",
    ].map((piece) => piece.repeat(200_000 / piece.length));

    const shown = await journalOf(hostile);

    expect(shown.at(-1)).toStartWith(": : : ");
  });

  test("of long runs of words a diagnosis uses is quick, and hides what follows passphrase:", async () => {
    const line = `passphrase: ${"the ".repeat(3750)}made-up`;
    const shown = await journalOf(Array.from({ length: 125 }, () => line));

    expect(new Set(shown)).toEqual(new Set(["passphrase: [redacted]"]));
  });
});

const liveOf = async (printed: string) => {
  const bytes = new TextEncoder().encode(printed);

  const bytesAt = (from: number, length: number) =>
    Effect.succeed(bytes.subarray(from, from + length));

  const { live } = await Effect.runPromise(
    takeLines(bytesAt, bytes.length, 0, false)
  );

  return live;
};

const endedOf = async (printed: string) => {
  const { m, data } = machineThatRan(printed);
  const { value } = await runWith(m, runsIn(runsDir(data)));
  const [read] = await logFrom(printed, [0]);

  return { line: read?.lines.at(-1), tail: value[0]?.tail.at(-1) };
};

describe("a read of a run's log", () => {
  test("keeps the words that say where a one-time link is, and hides the secret beside it", async () => {
    const line = `pair at https://t3.example.com/pair#token=made-up&x=1 password=${SECRET}`;
    const shown = `pair at https://t3.example.com/pair#token=${KEPT_LINK}&x=1 password=[redacted]`;

    expect(await logOf([line])).toEqual([shown]);
    expect(await tailOf([line])).toEqual([shown]);
  });

  test("from any byte gives no part of a private key", async () => {
    const log = `loading\n${KEY.join("\n")}\nstarted\n`;

    const reads = await logFrom(
      log,
      Array.from({ length: log.length }, (_, from) => from)
    );

    const shown = new Set(reads.flatMap(({ lines }) => lines));

    expect(shown).toEqual(new Set(["loading", ...HIDDEN_KEY, "started"]));
  });

  test("from where the last read stopped hides the rest of a coloured private key", async () => {
    const body = Array.from({ length: 300 }, () => "c2hvcnQ=");
    const key = [keyMarker("BEGIN"), ...body, keyMarker("END")];
    const log = key.map((line) => `\u001B[32m${line}\u001B[0m\n`).join("");
    const printed = `${"x ".repeat(3500)}\n${log}`;
    const [first] = await logFrom(printed, [0]);
    const [second] = await logFrom(printed, [first?.next ?? 0]);
    const shown = [...(first?.lines ?? []), ...(second?.lines ?? [])];

    expect([first?.more, second?.more]).toEqual([true, false]);
    expect(shown.slice(1)).toEqual([
      keyMarker("BEGIN"),
      ...body.map(() => "[redacted]"),
      keyMarker("END"),
    ]);
  });

  test("from any line of a private key of 100 KiB gives no part of it", async () => {
    const body = Array.from({ length: 1600 }, () => made("w", 63));
    const log = `loading\n${[keyMarker("BEGIN"), ...body].join("\n")}\n`;
    const start = log.indexOf(made("w", 63));

    const reads = await logFrom(
      log,
      body.flatMap((_, i) => (i % 8 === 4 ? [start + i * 65] : []))
    );

    expect(new Set(reads.flatMap(({ lines }) => lines))).toEqual(
      new Set(["[redacted]"])
    );
  });

  test("hides a private key whose lines end in a carriage return alone, and so does a run's tail", async () => {
    const line = KEY.slice(0, -1).join("\r");

    const printed = [line, "user bob logged in"];
    const shown = ["[redacted]", "user bob logged in"];

    expect(await logOf(printed)).toEqual(shown);
    expect(await tailOf(printed)).toEqual(shown);
    expect(await tailOf(["started", KEY.join("\r")])).toEqual([
      "started",
      keyMarker("END"),
    ]);
  });

  test("hides a private key that begins far into a long line", async () => {
    const shown = await logOf([
      `${"x ".repeat(3000)}${keyMarker("BEGIN")}`,
      ...KEY_BODY,
    ]);

    expect(shown?.slice(1)).toEqual(KEY_BODY.map(() => "[redacted]"));

    const line = `${"x ".repeat(3000)}${keyMarker("BEGIN")}\n`;
    const printed = `${line}${KEY_BODY.join("\n")}\n`;
    const reads = await logFrom(printed, [1, 1000, line.length - 9]);

    expect(reads.map(({ lines }) => lines)).toEqual(
      reads.map(() => KEY_BODY.map(() => "[redacted]"))
    );
  });

  test("shows the word after a private key that ends far into a long line", async () => {
    const shown = await logOf([
      `${keyMarker("BEGIN")}${made("w", 5000)}${keyMarker("END")}`,
      "started",
    ]);

    expect(shown?.at(-1)).toBe("started");
  });

  test("hides a password still being written before its @ arrives, and shows an ordinary line as it grows", async () => {
    expect(await liveOf(`dial postgres://bob:${SECRET}`)).toBe(
      "dial postgres://bob:[redacted]"
    );
    expect(await liveOf("dial postgres://bob:4829!'$-+")).toBe(
      "dial postgres://bob:[redacted]"
    );
    expect(await liveOf("fetching 12 of 40")).toBe("fetching 12 of 40");
  });

  test("hides a token still being written however little of it has come, and so does a run's tail", async () => {
    const begun = [
      ...TOKENS.map((token) => [`got ${token.slice(0, 14)}`, "got [redacted]"]),
      ["Authorization: Bearer Zq7Rk2", "Authorization: Bearer [redacted]"],
      ["authorization: Zq7Rk2", "authorization: [redacted]"],
      ["with bearer Zq7Rk2Wm9X", "with bearer [redacted]"],
    ] as const;

    const printed = begun.map(([text]) => text);
    const shown = begun.map(([, text]) => text);

    expect(await Promise.all(printed.map(liveOf))).toEqual(shown);
    expect(await Promise.all(printed.map(endedOf))).toEqual(
      shown.map((text) => ({ line: text, tail: text }))
    );
  });

  test.each(["\u001B", "\u001B[", "\u001B[0", "\u001B(", "\\", "\\r\\"])(
    "hides a line of a private key still being written up to %j",
    async (end) => {
      const text = `${keyMarker("BEGIN")}\n${made("w", 63)}${end}`;

      expect(await liveOf(text)).toBe("[redacted]");
      expect(await endedOf(text)).toEqual({
        line: "[redacted]",
        tail: "[redacted]",
      });
    }
  );

  test("keeps the letter after a code that saves or restores the cursor, and the secret it names hidden", async () => {
    const printed = [
      "\u001B7\u001B[0;24r\u001B8Setting up curl",
      "\u001B\u001B8Setting up curl",
      `\u001B8token=${SECRET}`,
      `\u001B7${TOKENS[1]}`,
    ];

    const shown = [
      "Setting up curl",
      "Setting up curl",
      "token=[redacted]",
      "[redacted]",
    ];

    expect(await logOf(printed)).toEqual(shown);
    expect(await tailOf(printed)).toEqual(shown);
  });

  test.each([
    ["a restored cursor before what is no letter", "\u001B8>\n"],
    ["a restored cursor at the end of a line", `${made("w", 64)}\u001B8~\n`],
  ])("hides a private key that holds %s", async (_, line) => {
    const body = made("w", 64);
    const shown = await logOf([keyMarker("BEGIN"), line.trimEnd(), body]);

    expect(shown?.join("\n")).not.toContain(body);
  });

  test("hides a private key whose first line ends in a cut code before its last dash", async () => {
    const shown = await logOf([
      `${keyMarker("BEGIN").slice(0, -1)}\u001B-`,
      made("w", 64),
    ]);

    expect(shown?.at(-1)).toBe("[redacted]");
  });

  test.each(["\u001B", "\u001B[", "\u001B[0", "\u001B(", "\u001B "])(
    "hides a private key whose first line follows %j",
    async (cut) => {
      const key = [`${cut}${keyMarker("BEGIN")}`, made("w", 64)];

      const shown = await logOf(key);

      expect(shown?.at(-1)).toBe("[redacted]");
    }
  );

  test.each([
    [
      "a word",
      (filler: string) => `password=${filler} `,
      "password=[redacted]",
    ],
    [
      "JSON with no spaces",
      (filler: string) => `{"password":"${filler}","next":"`,
      '{"password":"[redacted]","next":',
    ],
    [
      "a URL whose password starts like a port",
      (filler: string) => `password=${filler} db://bob:4829!'`,
      "password=[redacted]",
    ],
  ])(
    "shows no half of a token that stands where a read of a long line stops, in %s",
    async (_, beforeOf, shown) => {
      const before = beforeOf("z".repeat(4096 - 10 - beforeOf("").length));

      expect(await logOf([`${before}${TOKENS[1]} after`])).toEqual([shown]);
    }
  );

  test("of a hostile line takes time in proportion to its length", async () => {
    const line = `${"token".repeat(12_000)}=x`;

    const begun = `${"authorization=".repeat(4000)}"`;

    const tails = await Array.fromAsync(
      { length: 20 },
      async () => await tailOf([line])
    );

    const ended = await endedOf(begun);

    expect(tails).toEqual(tails.map(() => ["token".repeat(40)]));
    expect(ended.tail).toStartWith("authorization=");
  });
});
