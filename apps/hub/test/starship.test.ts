import { describe, expect, test } from "bun:test";

import { drawPrompt } from "@/lib/starship";
import type { Span } from "@/lib/starship";
import type { Session } from "@/lib/starship-modules";
import { INKS } from "@/lib/starship-style";
import type { Look } from "@/lib/starship-style";
import { readToml } from "@/lib/toml";

import { seeded } from "../../../packages/cli/test/search/search";

const SHELL = new URL("../../../packages/cli/shell/", import.meta.url);
const OURS = await Bun.file(new URL("starship.toml", SHELL)).text();

const SHOP: Session = {
  ahead: 2,
  branch: "main",
  code: 0,
  host: "edge-7",
  modified: 1,
  path: "~/Developments/shop",
  took: 0,
  untracked: 1,
};

const FAILED: Session = { ...SHOP, code: 1, took: 48 };

const lineOf = (spans: readonly Span[]) =>
  spans
    .map(({ kind, says }) => (kind === "text" ? says : `<${kind} ${says}>`))
    .join("");

const drawn = (text: string, session = SHOP) => {
  const { lines, right } = drawPrompt(readToml(text), session);

  return [lines.map(lineOf).join("\n"), lineOf(right)];
};

const spansOf = (text: string, session = SHOP) => {
  const { lines, right } = drawPrompt(readToml(text), session);

  return [...lines.flat(), ...right];
};

const lookAt = (text: string, says: string, session = SHOP) =>
  spansOf(text, session).find((span) => span.says === says)?.look;

const BOX = `format = """
[┌─](bold green)$username$hostname$directory\\
$git_branch$git_status$time$fill$cmd_duration
[└─](bold)$character"""
[time]
disabled = false
time_format = "%R"
[directory]
truncation_length = 2
truncate_to_repo = false
truncation_symbol = "…/"
[git_status]
format = "$all_status$ahead_behind "
ahead = "[↑\${count}](red)"
`;

const GROUPS =
  String.raw`format = "($jobs a )($git_branch b )\\[x\\]\${directory}$status"
[status]
disabled = false
symbol = "E "
success_symbol = "ok "
format = "[$symbol$common_meaning$status]($style)"
[git_branch]
truncation_length = 2
format = "$symbol$branch(:$remote_branch)( $symbol)"
symbol = "[b](blue) "
`.replaceAll(String.raw`\$`, "$");

const NARROW = `format = "$git_metrics$shell$line_break$character"
right_format = "$cmd_duration\\n$time"
[shell]
disabled = false
[git_metrics]
disabled = false
[cmd_duration]
min_time = 1
show_milliseconds = true
format = "[$duration]($style)"
`;

const COLORS = `palette = "mine"
format = "[a](sand)[b](bg:sand #102030)[c](208)[d](bold none)[e](nocolor)[[f](prev_bg) g](bg:mint BOLD)[h](fg:prev_bg bg:prev_fg)[i](red;x:url)[j](sea)"
[palettes.mine]
sand = "#C0A070"
mint = "bright-green"
sea = "mint"
`;

describe("a prompt of Starship", () => {
  test.each([
    [
      "devbox's own",
      OURS,
      SHOP,
      ["edge-7 ~/Developments/shop main !? ↑2 \n[•] ", ""],
    ],
    [
      "devbox's own after a failure",
      OURS,
      FAILED,
      ["edge-7 ~/Developments/shop main !? ↑2 \n[•] ", "1 48s"],
    ],
    [
      "one with no file",
      "",
      FAILED,
      ["dev in 🌐 edge-7 in shop on \uE0A0 main [!?⇡] took 48s \n❯ ", ""],
    ],
    [
      "one in a box",
      BOX,
      FAILED,
      [
        "┌─dev in 🌐 edge-7 in …/Developments/shop on \uE0A0 main !?↑2 at 14:02 <fill .>took 48s \n└─❯ ",
        "",
      ],
    ],
    ["groups", GROUPS, SHOP, ["b ma… b [x]shop ok 0", ""]],
    [
      "groups after a failure",
      GROUPS,
      FAILED,
      ["b ma… b [x]shop E ERROR1", ""],
    ],
    ["parts of its own", NARROW, FAILED, ["+12 -3 zsh \n❯ ", "48s0ms"]],
  ])("is drawn as starship 1.28.1 prints it: %s", (_, text, session, says) => {
    expect(drawn(text, session)).toEqual(says);
  });

  test("puts a box with its name where it cannot draw a part", () => {
    const { lines, odd } = drawPrompt(
      readToml(
        `format = "$directory\${custom.weather}$nodejs$rust$golang$python$character"`
      ),
      SHOP
    );

    expect(lines.map(lineOf)).toEqual([
      "shop <box custom.weather><box nodejs><box rust><box 2 more>❯ ",
    ]);
    expect(odd).toEqual([
      "custom.weather",
      "nodejs",
      "rust",
      "golang",
      "python",
    ]);
  });

  test("names what a file adds by itself to a prompt with every part", () => {
    const { odd } = drawPrompt(
      readToml('[custom.weather]\ncommand = "x"\n[env_var.STAGE]\n'),
      SHOP
    );

    expect(odd).toEqual(["custom.weather", "env_var.STAGE"]);
  });

  test("says which format has a bracket without an end", () => {
    const { broken, lines } = drawPrompt(
      readToml(
        'format = "$directory$character"\n[directory]\nformat = "[$path($style)"'
      ),
      SHOP
    );

    expect(broken).toEqual(["directory"]);
    expect(lines.map(lineOf)).toEqual(["❯ "]);
  });

  test("reads colors by Starship's rules, and never as the file writes them", () => {
    const looks = new Map(
      spansOf(COLORS).map(({ look, says }) => [says, look] as const)
    );

    const plain: Look = { ground: null, ink: null, marks: [] };

    expect(looks).toEqual(
      new Map<string, Look | null>([
        ["a", { ...plain, ink: "#c0a070" }],
        ["b", { ...plain, ground: "#c0a070", ink: "#102030" }],
        ["c", { ...plain, ink: "#ff8700" }],
        ["d", null],
        ["e", null],
        ["f", plain],
        [" g", { ground: INKS["bright-green"], ink: null, marks: ["bold"] }],
        ["h", { ground: null, ink: INKS["bright-green"], marks: [] }],
        ["i", null],
        ["j", null],
      ])
    );
  });

  test("shows a failure in the color the file gives one", () => {
    const text = `[status]\ndisabled = false\nfailure_style = "blue"\nstyle = "red"\n`;

    expect(lookAt(text, "1", FAILED)?.ink).toBe(INKS.blue);
  });

  test.each([
    ["a part a million times", `format = "${"$hostname".repeat(28_000)}"`],
    [
      "a long part many times",
      `format = "${"$directory".repeat(9000)}"\n[directory]\nhome_symbol = "${"x".repeat(150_000)}"\ntruncate_to_repo = false`,
    ],
    ["brackets without end", `format = "${"[".repeat(250_000)}"`],
    [
      "groups in groups",
      `format = "${"(".repeat(120_000)}${")".repeat(120_000)}"`,
    ],
    ["lines without end", `format = '''${"$directory\n".repeat(20_000)}'''`],
    ["a style without end", `format = "[a](${"bold ".repeat(50_000)})"`],
    [
      "all in all",
      `format = "$all$all$all"\n[character]\nformat = "$all$symbol"`,
    ],
    [
      "a table for each line",
      Array.from({ length: 12_000 }, (_, i) => `[custom.a${i}]`).join("\n"),
    ],
  ])("draws no more than fits: %s", (_, text) => {
    const { lines, right } = drawPrompt(readToml(text), FAILED);
    const spans = [...lines.flat(), ...right];

    expect(lines.length).toBeLessThanOrEqual(8);
    expect(spans.length).toBeLessThanOrEqual(800);
    expect(
      Math.max(0, ...spans.map(({ says }) => says.length))
    ).toBeLessThanOrEqual(400);
  });

  test.each(Array.from({ length: 200 }, (_, seed) => [seed]))(
    "reads a file cut and mixed anywhere: seed %d",
    (seed) => {
      const random = seeded(seed);
      let text = [OURS, BOX, GROUPS, COLORS][seed % 4] ?? "";

      for (let cuts = 0; cuts < 12; cuts += 1) {
        const at = random.int(text.length);

        const put = random.pick([
          '"',
          "'",
          "[",
          "]",
          "(",
          "$",
          "\\",
          "\n",
          "{",
          "=",
          "\\u-001",
          '"""',
          "\uD800",
        ]);

        text = `${text.slice(0, at)}${put}${text.slice(at + random.int(20))}`;
      }

      expect(() => drawPrompt(readToml(text), FAILED)).not.toThrow();
    }
  );
});
