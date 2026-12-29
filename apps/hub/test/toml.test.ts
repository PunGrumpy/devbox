import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { jsonSchema } from "@/lib/same";
import type { Json } from "@/lib/same";
import { entryIn, placesIn, readToml, valueIn, withValue } from "@/lib/toml";
import type { TomlValue } from "@/lib/toml";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";

const SHELL = new URL("../../../packages/cli/shell/", import.meta.url);
const OURS = await Bun.file(new URL("starship.toml", SHELL)).text();

const SEEDS = Array.from({ length: 300 }, (_, seed) => [seed]);

const TABLES = ["hostname", "git_branch", "character", "palettes.mine"];
const KEYS = ["style", "format", "disabled", "symbol", '"a b"'];

const SCALARS = [
  '"bold red"',
  "'[x](red)'",
  '""',
  "''",
  String.raw`"\\$ \"q\" \t \u2192 \U0001F600"`,
  '"# no comment"',
  "'''\nraw \"two\"\nlines'''",
  '"""\nfolded \\\n   on\n"""',
  '"""ends in a quote""""',
  "true",
  "false",
  "42",
  "-1_000",
  "0.5",
] as const;

const OTHERS = [
  '["a", "]", 3]',
  "[\n  'x', # a note with ]\n  [1, 2],\n]",
  '{ a = "}", b = [1] }',
  "{}",
] as const;

const NOTES = ["", " # why", "  # 'quotes\" and [brackets]"] as const;
const ENDS = ["\n", "\n\n", "\n# between\n"] as const;

const pairsOf = (random: Random) =>
  KEYS.flatMap((key) => {
    if (random.chance(0.6)) {
      return [];
    }

    const value = random.pick(random.chance(0.8) ? SCALARS : OTHERS);
    const room = random.pick(["", " ", "  "]);
    const end = random.pick(NOTES) + random.pick(ENDS);

    return [`${room}${key}${room}=${room}${value}${end}`];
  }).join("");

const fileOf = (random: Random) => {
  const isDotted = random.chance(0.2);
  const [first = "", ...others] = TABLES;
  const tables = isDotted ? others : TABLES;

  const text = [
    random.pick(["", "# My prompt\n\n"]),
    pairsOf(random),
    isDotted ? `${first}.style = "dim"\n` : "",
    ...tables.flatMap((table) =>
      random.chance(0.6)
        ? [`[${table}]${random.pick(NOTES)}\n`, pairsOf(random)]
        : []
    ),
  ].join("");

  return random.chance(0.2) ? text.replaceAll("\n", "\r\n") : text;
};

const fieldsSchema = z.record(z.string(), jsonSchema);

type Fields = z.infer<typeof fieldsSchema>;

const flat = (fields: Fields, path: readonly string[] = []) => {
  const found: [path: string, value: Json][] = [];

  for (const [key, value] of Object.entries(fields)) {
    const at = [...path, key];
    const inner = Array.isArray(value) ? null : fieldsSchema.safeParse(value);

    if (inner?.success === true) {
      found.push(...flat(inner.data, at));
    } else {
      found.push([at.join("\u0000"), value]);
    }
  }

  return found;
};

const parsed = (text: string) =>
  new Map(flat(fieldsSchema.parse(Bun.TOML.parse(text))));

const scalars = (map: ReadonlyMap<string, Json>) =>
  [...map].flatMap(([key, value]) =>
    Array.isArray(value) ? [] : [[key, value] as const]
  );

const notesIn = (text: string) =>
  text.match(/# (?:why|between|My prompt|'quotes)/gu) ?? [];

const VALUES: readonly [TomlValue, ...TomlValue[]] = [
  "bold purple",
  String.raw`[\[](red)•[\]](red)`,
  'it\'s "both"',
  "",
  "two\nlines",
  true,
  false,
  12,
];

type Path = readonly [string] | readonly [string, string];

const PATHS: readonly [Path, ...Path[]] = [
  ["format"],
  ["style"],
  ["hostname", "style"],
  ["git_branch", "disabled"],
  ["character", "symbol"],
  ["cmd_duration", "style"],
];

const without = (map: ReadonlyMap<string, Json>, path: readonly string[]) =>
  [...map]
    .filter(
      ([key]) => !`${key}\u0000`.startsWith(`${path.join("\u0000")}\u0000`)
    )
    .toSorted(([a], [b]) => (a < b ? -1 : 1));

const styled = (text: string) =>
  withValue(readToml(text), ["hostname", "style"], "red");

const NO_TOML = `format = "$directory"
[hostname
style = "red"
[git_branch]
style = "blue"
symbol = "no end
x = 1
`;

describe("a TOML file", () => {
  test("of devbox's own is read whole", () => {
    const toml = readToml(OURS);

    expect(toml.trouble).toBeNull();
    expect(valueIn(toml, "format")).toBe(
      "$hostname$directory$git_branch$git_state$git_status$line_break$character"
    );
    expect(valueIn(toml, "directory", "truncation_length")).toBe(0);
    expect(valueIn(toml, "hostname", "ssh_only")).toBeFalse();
    expect(valueIn(toml, "hostname", "nothing")).toBeUndefined();
  });

  test.each(SEEDS)("is read as Bun reads it: seed %d", (seed) => {
    const text = fileOf(seeded(seed));
    const toml = readToml(text);

    const read = new Map<string, Json>(
      [...toml.entries].flatMap(([key, { value }]) =>
        value === null ? [] : [[key, value]]
      )
    );

    expect(toml.trouble).toBeNull();
    expect(read).toEqual(new Map(scalars(parsed(text))));
  });

  test.each(SEEDS)("keeps all but what is set: seed %d", (seed) => {
    const random = seeded(seed);
    const text = fileOf(random);
    const path = random.pick(PATHS);
    const value = random.pick(VALUES);
    const next = withValue(readToml(text), path, value);

    expect(parsed(next).get(path.join("\u0000"))).toBe(value);
    expect(valueIn(readToml(next), ...path)).toBe(value);
    expect(notesIn(next)).toEqual(notesIn(text));
    expect(without(parsed(next), path)).toEqual(without(parsed(text), path));
    expect(withValue(readToml(next), path, value)).toBe(next);
  });

  test("says which line is not TOML, and reads the others", () => {
    const toml = readToml(NO_TOML);

    expect(toml.trouble).toBe(2);
    expect(valueIn(toml, "git_branch", "style")).toBe("blue");
    expect(valueIn(toml, "git_branch", "x")).toBe(1);
  });

  test("takes a key in a table on one line, and one written with dots", () => {
    expect(styled("hostname = {}")).toBe('hostname = { style = "red" }');
    expect(styled("hostname = { a = 1 } # x\n")).toBe(
      'hostname = { a = 1, style = "red" } # x\n'
    );
    expect(styled("hostname.a = 1 # x\nb = 2\n")).toBe(
      'hostname.a = 1 # x\nhostname.style = "red"\nb = 2\n'
    );
    expect(styled("[hostname]\n  a = 1\n\n[b]\n")).toBe(
      '[hostname]\n  a = 1\n  style = "red"\n\n[b]\n'
    );
  });

  test("leaves a name that is no table alone", () => {
    expect(styled("hostname = 3\n")).toBe("hostname = 3\n");
  });

  test("knows where each character of a string is written", () => {
    const text = String.raw`a = "x\u2192\\$y" # end`;
    const toml = readToml(text);
    const value = String(valueIn(toml, "a"));

    const places = [entryIn(toml, "a")].flatMap((entry) =>
      entry === undefined ? [] : placesIn(text, entry)
    );

    expect(value).toBe(String.raw`x→\$y`);
    expect(places).toHaveLength(value.length + 1);
    expect(text.slice(places[value.indexOf("$")], places.at(-1))).toBe("$y");
  });

  test("that nests without end is stepped over", () => {
    const text = `a = ${"[".repeat(120_000)}\nb = ${"{ a = ".repeat(20_000)}\nc = 1\n`;
    const toml = readToml(text);

    expect(toml.trouble).toBe(1);
    expect(valueIn(toml, "c")).toBe(1);
  });
});
