import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  envFile,
  envOf,
  secretsOf,
  VISITOR_PORTS,
} from "@devbox/daemon/deploy/files.ts";
import { Effect } from "effect";

import { seeded, seedsFrom } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import { makeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const LETTERS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

const WINDOW = 6;

const hush = (random: Random, length = 12 + random.int(20)) =>
  Array.from({ length }, () => LETTERS.charAt(random.int(LETTERS.length))).join(
    ""
  );

interface Piece {
  readonly bad: readonly number[];
  readonly hides: boolean;
  readonly lines: readonly string[];
  readonly names: readonly string[];
  readonly secrets: readonly string[];
}

const NOTHING = { bad: [], hides: false, names: [], secrets: [] };

const badLine = (line: string, secrets: readonly string[], hides = true) =>
  ({
    ...NOTHING,
    bad: [0],
    hides,
    lines: [line],
    secrets,
  }) satisfies Piece;

const PIECES: readonly [
  (random: Random, name: string) => Piece,
  ...((random: Random, name: string) => Piece)[],
] = [
  (random, name) => {
    const secret = hush(random);
    const line = random.pick([`${name}=${secret}`, `  ${name}="${secret}"`]);

    return { ...NOTHING, lines: [line], names: [name], secrets: [secret] };
  },
  (random) => ({
    ...NOTHING,
    lines: [random.pick(["", "  ", "\t# a note", "#=", "\r"])],
  }),
  (random) => {
    const [name, value] = [`x${hush(random)}`, hush(random)];

    return badLine(`export ${name}=${value}`, [name, value], false);
  },
  (random) => {
    const secret = hush(random);

    return badLine(random.pick([secret, `export ${secret}`]), [secret]);
  },
  (random) => {
    const secret = hush(random);

    return badLine(random.pick([`=${secret}`, `  = ${secret}`]), [secret]);
  },
  (random) => {
    const [name, value] = [hush(random), hush(random)];

    return badLine(
      random.pick([
        `${name}-a=${value}`,
        `7${name}=${value}`,
        `${name} =${value}`,
        `export ${name}.a=${value}`,
        `é${name}=${value}`,
      ]),
      [name, value]
    );
  },
  (random, name) => {
    const body = Array.from({ length: random.int(3) }, () => hush(random, 64));
    const last = `x${hush(random)}`;
    const key = [...body, `${last}${random.pick(["", "=", "=="])}`];
    const isSetting = key.at(-1)?.endsWith("=") === true;
    const end = isSetting ? key.length - 1 : key.length;

    return {
      bad: [...Array.from({ length: end }, (_, at) => at + 1), key.length + 1],
      hides: true,
      lines: [`${name}=-----BEGIN KEY-----`, ...key, "-----END KEY-----"],
      names: [name],
      secrets: key,
    };
  },
];

const fileOf = (random: Random) => {
  const pieces = Array.from({ length: 1 + random.int(12) }, (_, at) =>
    random.pick(PIECES)(random, `GOOD_${at}`)
  );

  const starts = pieces.map((_, at) =>
    pieces.slice(0, at).reduce((sum, { lines }) => sum + lines.length, 1)
  );

  const end = pieces.findIndex(({ hides }) => hides);

  return {
    text: pieces.flatMap(({ lines }) => lines).join("\n"),
    bad: pieces.flatMap(({ bad }, at) =>
      bad.map((line) => line + (starts[at] ?? 0))
    ),
    names: pieces
      .slice(0, end === -1 ? pieces.length : end + 1)
      .flatMap(({ names }) => names),
    secrets: pieces.flatMap(({ secrets }) => secrets),
  };
};

const partsOf = (secret: string) =>
  Array.from({ length: secret.length - WINDOW + 1 }, (_, at) =>
    secret.slice(at, at + WINDOW)
  );

const reading = async (text: string | Uint8Array) => {
  const m = makeMachine({ uid: 0, systemd: true });

  const places = {
    etc: path.join(m.base, "etc/devbox"),
    ports: VISITOR_PORTS,
    state: path.join(m.base, "var/lib/devboxd"),
  };

  const file = envFile(places, "web");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);

  const { value } = await runWith(
    m,
    Effect.all({
      reported: secretsOf(places, "web"),
      why: envOf(places, "web").pipe(
        Effect.match({
          onFailure: ({ message }) => message,
          onSuccess: () => null,
        })
      ),
    })
  );

  return { ...value, file };
};

describe("an env file of good and bad lines", () => {
  test("is told of by its names and the numbers of its bad lines, and by no part of a value or a bad line", async () => {
    const found = await Promise.all(
      seedsFrom(300).map(async (seed) => {
        const wrote = fileOf(seeded(seed));
        const { file, reported, why } = await reading(wrote.text);
        const lines = reported.unreadLines;
        const said = `${JSON.stringify(reported)} ${why?.replaceAll(file, "")}`;

        return {
          wrote,
          read: {
            bad: lines?.first.map(({ line }) => line) ?? [],
            fails: why !== null,
            isSafe: !wrote.secrets
              .flatMap(partsOf)
              .some((part) => said.includes(part)),
            more: lines?.more ?? 0,
            names: reported.secrets,
            of: seed,
          },
        };
      })
    );

    expect(found.map(({ read }) => read)).toEqual(
      found.map(({ read, wrote: { bad, names } }) => ({
        names,
        bad: bad.slice(0, 5),
        fails: bad.length > 0,
        isSafe: true,
        more: Math.max(bad.length - 5, 0),
        of: read.of,
      }))
    );
    expect(found.some(({ read }) => read.more > 0)).toBe(true);
    expect(found.some(({ read }) => !read.fails)).toBe(true);
  });

  test.each([
    ["export URL=x", 'starts with "export"'],
    ["export URL", 'starts with "export"'],
    ["URL", 'has no "="'],
    ["=x", 'has no name before the "="'],
    ["MY-URL=x", "needs a name of only A-Z, a-z, 0-9"],
    ["URL =x", "no space in it or after it"],
    ["7URL=x", "no digit first"],
    [Buffer.from("URL=caf\u00E9", "latin1"), "is not UTF-8 text"],
    [Buffer.from("# caf\u00E9", "latin1"), "is not UTF-8 text"],
  ])("says what is wrong with %j", async (line, says) => {
    const { file, reported, why } = await reading(
      Buffer.concat([
        Buffer.from("A=1\n"),
        Buffer.from(line),
        Buffer.from("\nB=2\n"),
      ])
    );

    expect(reported.unreadLines?.first.map(({ line: at }) => at)).toEqual([2]);
    expect(reported.unreadLines?.first[0]?.why).toContain(says);
    expect(why).toStartWith(`line 2 of ${file} is not NAME=value: it `);
    expect(why).toContain(says);
  });

  test("says how many more lines are wrong", async () => {
    const [two, three] = await Promise.all([
      reading("one\ntwo\n"),
      reading("one\ntwo\nthree\n"),
    ]);

    expect(two.why).toEndWith(". 1 more line cannot be read either");
    expect(three.why).toEndWith(". 2 more lines cannot be read either");
  });
});
