import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import {
  fileTroubles,
  hashOf,
  isSameName,
  manifestOf,
  manifestText,
  MAX_FILE_BYTES,
  MAX_FILES,
  MAX_SAVE_BYTES,
  MAX_SET_BYTES,
  MAX_SKILLS,
  nameTrouble,
  pathTrouble,
  readManifest,
  secretsIn,
  setTroubles,
  troubleText,
  visible,
  whatTrouble,
} from "@devbox/machine/dotfiles.ts";
import type { DotSet } from "@devbox/machine/dotfiles.ts";

import { seeded } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import {
  dotFile,
  dotSet,
  REFUSED_LINES,
  REFUSED_PATHS,
} from "./support/dotfiles.ts";

const whyOf = (set: DotSet) => setTroubles(set).map(troubleText);

describe("where a file of a set may go", () => {
  test.each(REFUSED_PATHS)("not to %p, since %s", (path, why) => {
    expect(pathTrouble(path)).toContain(why);
    expect(whyOf(dotSet([dotFile(path)])).join("\n")).toContain(why);
  });

  test.each([
    ".zshrc",
    ".config/starship.toml",
    ".config/git/config",
    ".config/git/ignore",
    ".docker/cli-plugins/made-up",
    ".sshrc",
    ".t3x",
    ".config/ghostty/config",
    ".npm-made-up",
    ".cargo/config.toml",
    ".config/opencode/opencode.json",
    ".config/openbox/rc.xml",
    "bin/a tool with spaces",
    ".config/ภาษาไทย.toml",
    "AGENTS.md",
  ])("to %p", (path) => {
    expect(pathTrouble(path)).toBeNull();
    expect(whyOf(dotSet([dotFile(path)]))).toEqual([]);
  });

  test("no character that a Mac's disk takes for another gets past a refused name", () => {
    const names = [".ssh/x", ".aws/x", ".kube/x", ".t3/x", ".netrc"];
    const passed: string[] = [];

    for (let point = 0x20; point < 0x3_00_00; point += 1) {
      const character = String.fromCodePoint(point);
      const plain = character.normalize("NFKC").toUpperCase().toLowerCase();

      for (const name of names) {
        const at = name.indexOf(plain);

        if (plain === "" || plain === "/" || at < 1) {
          continue;
        }

        const other = name.replace(plain, () => character);

        if (pathTrouble(other) === null) {
          passed.push(other);
        }
      }
    }

    expect(passed).toEqual([]);
  });

  test("two files have no path in common, and none is a folder of another", () => {
    expect(
      whyOf(dotSet([dotFile(".config/Made"), dotFile(".config/made")]))
    ).toEqual([
      ".config/made: it is in the set twice, and a Mac does not tell case",
    ]);
    expect(
      whyOf(dotSet([dotFile(".config/made/up"), dotFile(".config/Made")]))
    ).toEqual([".config/made/up: a folder on its way is a file of the set"]);
  });
});

const ORDINARY = String.raw`export PATH="$HOME/.local/bin:$PATH"
export PASSWORD_STORE_DIR="$HOME/.password-store"
export GITHUB_TOKEN="$(gh auth token)"
export GITHUB_TOKEN=$(op read op://dev/github/token)
alias gs='git status -sb'
setopt hist_ignore_space
[credential "https://github.com"]
	helper = !gh auth git-credential
signingkey = ~/.ssh/id_ed25519.pub
	signingkey = ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleExampleExampleExampleExampleExampleExa
export AWS_PROFILE=work
key_bindings = "vi"
bind-key -T copy-mode-vi v send -X begin-selection
bindkey '^[[A' up-line-or-beginning-search
"api_key": "${"$"}{env:LINEAR_API_KEY}"
api-key = env.ANTHROPIC_API_KEY
token_limit = 4096
export NPM_CONFIG_USERCONFIG=~/.npmrc
max_tokens = 64000
"bearer_token_env_var": "LINEAR_TOKEN"
secret = false
[[ -z $GITHUB_TOKEN ]] && gh auth login
echo "${"$"}{API_TOKEN:-none}"
git clone https://x-access-token:$GITHUB_TOKEN@github.com/made-up/repo
format = "[$user]($style)@[$hostname]($style) "`.split("\n");

describe("a line that looks like a secret", () => {
  test.each(REFUSED_LINES)("%p stops a save as %s", (line, kind, secret) => {
    const [found] = fileTroubles(dotFile(".zshrc", `# mine\n${line}\n`));

    expect(found).toEqual({
      path: ".zshrc",
      line: 2,
      why: `it looks like ${kind}`,
    });
    expect(JSON.stringify(found)).not.toContain(secret);
  });

  test("an ordinary one is not asked about", () => {
    expect(ORDINARY.filter((line) => secretsIn(line).length > 0)).toEqual([]);
  });

  test("one with a plain value beside a name is asked about, and stops nothing by itself", () => {
    const lines = [
      "export DB_PASSWORD='hunter2pass'",
      "# put your token: here",
      "mysql --password hunter2pass",
      "set -gx API_TOKEN hunter2pass",
      '"client_secret": "hunter2pass"',
      "SECRET_KEY_BASE=hunter2pass",
      "MYSQL_PWD=hunter2pass",
      `curl -H "Authorization: Bearer ${"a1".repeat(20)}"`,
    ];

    const text = lines.join("\n");
    const found = secretsIn(text);

    expect(found.map(({ line }) => line)).toEqual(lines.map((_, i) => i + 1));
    expect(found.some(({ sure }) => sure)).toBe(false);
    expect(JSON.stringify(found)).not.toContain("hunter2");
    expect(fileTroubles(dotFile(".zshrc", text))).toEqual([]);
  });

  test("one is asked about once, and one with the shape of a key each time", () => {
    const asked = "export DB_PASSWORD='hunter2pass'";
    const [[key]] = REFUSED_LINES;
    const before = `${asked}\n${key}`;

    expect(secretsIn(`# new\n${before}`, before)).toEqual([
      { line: 3, kind: "a GitHub token", sure: true },
    ]);
    expect(secretsIn(`${asked}2`, before)).toHaveLength(1);
  });

  test("of 200,000 characters takes time in proportion to its length, so a save cannot keep a hub busy", () => {
    const hostile = [
      "a",
      "://a:",
      "password ",
      "password=$",
      "--",
      "eyJ",
      "sk-",
      "bearer ",
      " ",
      "set -g ",
      "_pwd",
      "token = $x ",
      "token'=\"",
    ].map((piece) => piece.repeat(200_000 / piece.length));

    const found = secretsIn([...hostile, "password=x"].join("\n"));

    expect(found.at(-1)?.line).toBe(hostile.length + 1);
  });
});

const PIECES = [
  "a",
  "\n",
  '"',
  "\\",
  "\t",
  "ก",
  "🙂",
  "\u001B",
  "\r",
  " ",
  "\u202E",
] as const;

const textFrom = (random: Random, most: number) => {
  let text = "";

  while (random.chance(0.95) && text.length < most) {
    text += random.pick(PIECES).repeat(random.int(most / 8));
  }

  return text;
};

const setFrom = (random: Random) =>
  dotSet(
    Array.from({ length: random.int(12) }, (_, i) =>
      dotFile(`.config/made ${i}`, textFrom(random, 4000), {
        runs: random.chance(0.3),
      })
    ),
    {
      agents: random.chance(0.5) ? ["claude"] : [],
      skills: random.chance(0.5) ? ["acme/skills@one", "acme/skills"] : [],
      tools: random.chance(0.5) ? ["node", "go"] : [],
    }
  );

const shaOf = (said: string) => createHash("sha256").update(said).digest("hex");

const named = async (set: DotSet) => {
  const manifest = await manifestOf(set);

  return { manifest, set, hash: await hashOf(manifest) };
};

const byPath = (a: { readonly path: string }, b: { readonly path: string }) =>
  a.path < b.path ? -1 : 1;

describe("the hash that names a version", () => {
  test("is the SHA-256 of one line for each thing, sorted by its bytes", async () => {
    const set = dotSet(
      [
        dotFile(".zshrc", "alias a=b\n"),
        dotFile("bin/tool", "#!/bin/sh\n", { runs: true }),
      ],
      { agents: ["claude"], skills: ["acme/skills@one"], tools: ["node"] }
    );

    const manifest = await manifestOf(set);
    const text = manifestText(manifest);

    expect(text).toBe(
      [
        "agent claude",
        `file 0600 ${shaOf("alias a=b\n")} 10 .zshrc`,
        `file 0700 ${shaOf("#!/bin/sh\n")} 10 bin/tool`,
        "skill acme/skills@one",
        "tool node",
        "",
      ].join("\n")
    );
    expect(await hashOf(manifest)).toBe(shaOf(text));
  });

  test("tells any two sets apart, does not mind their order, and reads back what it says", async () => {
    const sets = Array.from({ length: 150 }, (_, seed) =>
      setFrom(seeded(seed))
    );

    const all = await Promise.all(sets.map(named));

    const turned = await Promise.all(
      sets.map(
        async ({ agents, files, skills, tools }) =>
          await named({
            agents: agents.toReversed(),
            files: files.toReversed(),
            skills: skills.toReversed(),
            tools: tools.toReversed(),
          })
      )
    );

    expect(sets.flatMap(setTroubles)).toEqual([]);
    expect(turned.map(({ hash }) => hash)).toEqual(all.map(({ hash }) => hash));
    expect(new Set(all.map(({ hash }) => hash)).size).toBe(
      new Set(sets.map((set) => JSON.stringify(set))).size
    );

    for (const { manifest } of all) {
      const read = readManifest(manifestText(manifest));

      expect(read?.files.toSorted(byPath)).toEqual(
        manifest.files.toSorted(byPath)
      );
      expect(read?.skills.toSorted()).toEqual(manifest.skills.toSorted());
    }
  });

  test("a manifest that is not as devbox writes one is not read", async () => {
    const manifest = manifestText(
      await manifestOf(dotSet([dotFile(".a"), dotFile(".b")]))
    );

    const [first = "", second = ""] = manifest.split("\n");

    expect(readManifest(manifest)).not.toBeNull();
    expect(readManifest(`${second}\n${first}\n`)).toBeNull();
    expect(readManifest(`${manifest}service made-up\n`)).toBeNull();
    expect(readManifest(manifest.trimEnd())).toBeNull();
  });
});

describe("the limits", () => {
  test("of a file, of a set, of how many files and of skills", () => {
    const at = "a".repeat(MAX_FILE_BYTES);

    const whole = Array.from({ length: 4 }, (_, i) =>
      dotFile(`.made-${i}`, at)
    );

    expect(whyOf(dotSet(whole))).toEqual([]);
    expect(whyOf(dotSet([dotFile(".made", `${at}a`)]))).toContain(
      ".made: it is over 256 KB"
    );
    expect(whyOf(dotSet([...whole, dotFile(".more", "a")]))).toEqual([
      "its files are over 1 MB",
    ]);
    expect(
      whyOf(
        dotSet(
          Array.from({ length: MAX_FILES + 1 }, (_, i) => dotFile(`.made-${i}`))
        )
      )
    ).toEqual(["it has over 200 files"]);
    expect(
      whyOf(
        dotSet([], {
          skills: Array.from(
            { length: MAX_SKILLS + 1 },
            (_, i) => `acme/skills@s${i}`
          ),
        })
      )
    ).toEqual(["it has over 100 skills"]);
  });

  test("a character counts by its bytes", () => {
    const over = "ก".repeat(MAX_FILE_BYTES / 3 + 1);

    expect(whyOf(dotSet([dotFile(".made", over)]))).toContain(
      ".made: it is over 256 KB"
    );
  });

  test("a set as large as the rules allow fits one save, also when JSON doubles each byte", () => {
    const longest = Array.from({ length: MAX_FILES }, (_, i) =>
      dotFile(
        `${"a".repeat(250)}/${"b".repeat(250)}/${i}`,
        "\n".repeat(MAX_SET_BYTES / MAX_FILES)
      )
    );

    const set = dotSet(longest, {
      skills: Array.from(
        { length: MAX_SKILLS },
        (_, i) => `acme/${"s".repeat(150)}@s${i}`
      ),
    });

    expect(setTroubles(set)).toEqual([]);
    expect(Buffer.byteLength(JSON.stringify(set))).toBeLessThan(MAX_SAVE_BYTES);
  });

  test("what is no text is refused, and never cut or changed", () => {
    expect(whyOf(dotSet([dotFile(".made", "a\0b")]))).toEqual([
      ".made: it is not text",
    ]);
    expect(whyOf(dotSet([dotFile(".made", "a\uD800b")]))).toEqual([
      ".made: it is not text",
    ]);
  });

  test("a list holds names alone, each once", () => {
    expect(
      whyOf(
        dotSet([], {
          agents: ["claude", "claude"],
          skills: ["--help"],
          tools: ["node; rm"],
        })
      )
    ).toEqual([
      "it names an agent twice",
      "one of its skills is not the name of a skill",
      "one of its tools is not the name of a tool",
    ]);
  });
});

describe("the name of a set", () => {
  test.each(["", " a", "a ", "a\nb", "a\u202Eb", "a".repeat(61)])(
    "is not %p",
    (name) => {
      expect(nameTrouble(name)).not.toBeNull();
    }
  );

  test("may be of any script, and is the same in any case", () => {
    expect(nameTrouble("งาน 🙂")).toBeNull();
    expect(nameTrouble("🙂".repeat(60))).toBeNull();
    expect(isSameName("Work", "wORK")).toBe(true);
    expect(isSameName("Work", "Home")).toBe(false);
  });

  test("what changed is one short line", () => {
    expect(whatTrouble("Add a prompt")).toBeNull();
    expect(whatTrouble("a\nb")).not.toBeNull();
    expect(whatTrouble("a".repeat(201))).not.toBeNull();
  });
});

test("what a terminal would hide or turn round is written out, and icons and tabs stay", () => {
  expect(visible("a\u001B[8mb\rc\u202Ed\u200B\te \uE0B0 ก🙂")).toBe(
    "a\\u{1b}[8mb\\u{d}c\\u{202e}d\\u{200b}\te \uE0B0 ก🙂"
  );
});
