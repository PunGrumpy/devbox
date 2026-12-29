import { describe, expect, test } from "bun:test";

import {
  colorOf,
  isPartOn,
  markOf,
  PROMPT_MARKS,
  PROMPT_PARTS,
  withBold,
  withMark,
  withPart,
  withSwatch,
} from "@/lib/prompt-edit";
import { drawPrompt } from "@/lib/starship";
import { INKS } from "@/lib/starship-style";
import { readToml, valueIn } from "@/lib/toml";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";

const SHELL = new URL("../../../packages/cli/shell/", import.meta.url);
const OURS = await Bun.file(new URL("starship.toml", SHELL)).text();

const SEEDS = Array.from({ length: 300 }, (_, seed) => [seed]);

const SHOP = {
  ahead: 2,
  branch: "main",
  code: 1,
  host: "edge-7",
  modified: 1,
  path: "~/Developments/shop",
  took: 48,
  untracked: 1,
};

const FORMATS = [
  'format = "$hostname[ $directory ](bg:blue)[](fg:blue)$character"',
  `format = """
$hostname\\
$directory\\
($git_branch )\\
$git_status\\
$line_break\\
$character""" # mine`,
  "format = '''$directory\n$git_branch$custom\n$character'''",
  'format = "$all"',
  "",
  "# no format\n",
] as const;

const TABLES = [
  '[hostname]\nssh_only = false # always\nstyle = "bold red"',
  '[git_branch]\n# the branch\nformat = "on [$branch](bold green) "',
  '[directory]\nformat = "[$path]($style)[$read_only](dimmed) "\nstyle = "fg:#aabbcc bold"',
  "[status]\ndisabled = false",
  "character.success_symbol = '[❯](purple)'",
  '[cmd_duration]\nformat = "$duration"',
  "[line_break]\ndisabled = true",
] as const;

const fileOf = (random: Random) => {
  const tables = TABLES.filter(() => random.chance(0.5));

  const text = [
    random.pick(FORMATS),
    random.pick(['right_format = "$status$cmd_duration"', ""]),
    ...tables.filter((table) => !table.startsWith("[")),
    ...tables.filter((table) => table.startsWith("[")),
    "",
  ].join("\n");

  return random.chance(0.2) ? text.replaceAll("\n", "\r\n") : text;
};

const notes = (text: string) => text.match(/#(?: \w+)+/gu) ?? [];

const partsDrawn = (text: string) => {
  const { lines, right } = drawPrompt(readToml(text), SHOP);

  return new Set([...lines.flat(), ...right].map(({ part }) => part));
};

describe("the controls of a prompt", () => {
  test.each(SEEDS)("put a part in and take it out: seed %d", (seed) => {
    const random = seeded(seed);
    const text = fileOf(random);
    const part = random.pick(PROMPT_PARTS);
    const on = withPart(readToml(text), part, true);
    const off = withPart(readToml(on), part, false);

    expect(readToml(on).trouble).toBeNull();
    expect(readToml(off).trouble).toBeNull();
    expect(isPartOn(readToml(on), part)).toBeTrue();
    expect(notes(off)).toEqual(notes(text));

    expect(partsDrawn(off).has(part)).toBeFalse();
    expect(partsDrawn(on).has(part)).toBe(part !== "line_break");
  });

  test.each(SEEDS)("leave the other parts alone: seed %d", (seed) => {
    const random = seeded(seed);
    const toml = readToml(fileOf(random));
    const part = random.pick(PROMPT_PARTS);
    const next = readToml(withPart(toml, part, random.chance(0.5)));
    const others = PROMPT_PARTS.filter((each) => each !== part);

    expect(others.filter((each) => isPartOn(next, each))).toEqual(
      others.filter((each) => isPartOn(toml, each))
    );
  });

  test.each(SEEDS)("color a part and nothing else: seed %d", (seed) => {
    const random = seeded(seed);
    const toml = readToml(fileOf(random));
    const part = random.pick(["hostname", "directory", "git_branch"] as const);

    const name = random.pick([
      "none",
      "red",
      "bright-black",
      "purple",
    ] as const);

    const was = colorOf(toml, part);
    const next = readToml(withSwatch(toml, part, name));
    const bold = readToml(withBold(next, part, true));

    expect(colorOf(next, part)).toMatchObject({
      isBold: was?.isBold,
      swatch: name,
    });
    expect(colorOf(bold, part)).toMatchObject({ isBold: true, swatch: name });
    expect(notes(bold.text)).toEqual(notes(toml.text));
    expect(partsDrawn(bold.text)).toEqual(partsDrawn(toml.text));
  });

  test("change one word of devbox's own", () => {
    const next = withSwatch(readToml(OURS), "git_branch", "purple");

    expect(next).toBe(
      OURS.replace(
        'format = "[$branch]($style) "\nstyle = "bright-black"',
        'format = "[$branch]($style) "\nstyle = "purple"'
      )
    );
  });

  test("change a color that is written in the format there", () => {
    const text = '[git_branch]\nformat = "on [$branch](bold green) " # x\n';

    expect(withSwatch(readToml(text), "git_branch", "red")).toBe(
      '[git_branch]\nformat = "on [$branch](bold red) " # x\n'
    );
  });

  test("offer no color for a part that has none", () => {
    const toml = readToml('[cmd_duration]\nformat = "$duration"\n');

    expect(colorOf(toml, "cmd_duration")).toBeNull();
    expect(withSwatch(toml, "cmd_duration", "red")).toBe(toml.text);
  });

  test("say that a color is one of its own", () => {
    const toml = readToml('[hostname]\nstyle = "#aabbcc bold"\n');

    expect(colorOf(toml, "hostname")).toEqual({
      isBold: true,
      style: "#aabbcc bold",
      swatch: null,
    });
  });

  test("take the line of a part with it, and what stood around it", () => {
    const toml = readToml(
      'format = """\n$hostname\\\n[ $directory ](bold)\\\n$character"""\n'
    );

    const next = withPart(toml, "directory", false);

    expect(next).toBe('format = """\n$hostname\\\n$character"""\n');
    expect(withPart(readToml(next), "directory", true)).toBe(
      'format = """\n$hostname\\\n$directory$character"""\n'
    );
  });

  test("turn a part off where the file has no format", () => {
    const next = withPart(readToml("# mine\n"), "hostname", false);

    expect(valueIn(readToml(next), "hostname", "disabled")).toBeTrue();
    expect(withPart(readToml(next), "hostname", true)).toBe(
      next.replace("true", "false")
    );
  });

  test.each(PROMPT_MARKS.map(({ says }) => [says]))(
    "put %s where a person types",
    (says) => {
      const next = readToml(withMark(readToml(OURS), says));

      expect(markOf(next)).toBe(says);

      const { lines } = drawPrompt(next, SHOP);

      expect(
        lines
          .at(-1)
          ?.map((span) => span.says)
          .join("")
      ).toBe(`${says} `);
      expect(lines.at(-1)?.map(({ look }) => look?.ink)).toContain(INKS.red);
    }
  );
});
