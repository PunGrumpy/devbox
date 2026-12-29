import { describe, expect, test } from "bun:test";

import { fileChanges, listChanges, nameOf } from "@/lib/dotfiles-changes";
import { NOTHING } from "@/lib/dotfiles-draft";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";

const SEEDS = Array.from({ length: 200 }, (_, seed) => [seed]);
const PATHS = [".zshrc", ".vimrc", "__proto__", "constructor", "AGENTS.md"];

const contentIn = (random: Random) => ({
  ...NOTHING,
  files: PATHS.flatMap((path) =>
    random.chance(0.6)
      ? [
          {
            path,
            runs: random.chance(0.3),
            text: random.pick(["", "one\n", "two\n"]),
          },
        ]
      : []
  ),
});

describe("what two versions do not have alike", () => {
  test.each(SEEDS)("turns the one into the other: seed %d", (seed) => {
    const random = seeded(seed);
    const [was, now] = [contentIn(random), contentIn(random)];
    const files = new Map(was.files.map((file) => [file.path, file]));

    for (const change of fileChanges(was, now)) {
      expect(change.was).toEqual(files.get(change.path) ?? null);
      files.delete(change.path);

      for (const file of change.now === null ? [] : [change.now]) {
        files.set(file.path, file);
      }
    }

    expect(
      [...files.values()].toSorted((a, b) => (a.path < b.path ? -1 : 1))
    ).toEqual(now.files.toSorted((a, b) => (a.path < b.path ? -1 : 1)));
    expect(fileChanges(now, now)).toEqual([]);
  });

  test("names the agents, tools and skills that came and went", () => {
    const was = {
      ...NOTHING,
      agents: ["claude"],
      skills: ["acme-tools/agent-skills@write-tests"],
      tools: ["go"],
    };

    const now = {
      ...NOTHING,
      agents: ["claude", "codex"],
      skills: ["studio-kit/skills@review-ui"],
      tools: [],
    };

    expect(
      listChanges(was, now).map(({ isNew, kind, name }) => [isNew, kind, name])
    ).toEqual([
      [true, "Agent", "Codex"],
      [false, "Tool", "Go"],
      [true, "Skill", nameOf("skills", "studio-kit/skills@review-ui")],
      [false, "Skill", nameOf("skills", "acme-tools/agent-skills@write-tests")],
    ]);
  });

  test("shows a word it does not know as it came, with what hides in it", () => {
    const [change] = listChanges(NOTHING, {
      ...NOTHING,
      tools: ["a\u{202E}b"],
    });

    expect(change?.name).not.toContain("\u{202E}");
  });
});
