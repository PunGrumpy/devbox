import { describe, expect, test } from "bun:test";

import { saidBy, saidIn } from "../src/machine/skill-says.ts";

const forms = {
  plain: ["description: Boil water."],
  "with a colon, which is no YAML": ["description: Use this: boil water."],
  "with a comment": ["description: Boil water. # often"],
  "with a hash in a word": ["description: Boil C#water."],
  "on the lines below": ["description:", "  Boil", "  water."],
  "in double quotes": [String.raw`description: "Boil \"soft\" water."`],
  "in single quotes": ["description: 'Boil the cook''s water.'"],
  "in quotes over two lines": ['description: "Boil', '  water."'],
  "in quotes that never end": ['description: "Boil water.'],
  "in quotes with more after them": ['description: "Boil" water.'],
  folded: ["description: >-", "  Boil", "  water."],
  "as it stands on its lines": ["description: |", "  Boil", "", "  water."],
  "with what a terminal obeys": ["description: Boil\u001B[31m water.\u0000"],
  "after another field": ["name: a", "description: Boil water.", "tools: b"],
} as const satisfies Record<string, readonly string[]>;

const said: Readonly<Record<keyof typeof forms, string>> = {
  plain: "Boil water.",
  "with a colon, which is no YAML": "Use this: boil water.",
  "with a comment": "Boil water.",
  "with a hash in a word": "Boil C#water.",
  "on the lines below": "Boil water.",
  "in double quotes": 'Boil "soft" water.',
  "in single quotes": "Boil the cook's water.",
  "in quotes over two lines": "Boil water.",
  "in quotes that never end": '"Boil water.',
  "in quotes with more after them": '"Boil" water.',
  folded: "Boil water.",
  "as it stands on its lines": "Boil water.",
  "with what a terminal obeys": "Boil water.",
  "after another field": "Boil water.",
};

describe("what a skill says it is for", () => {
  for (const [form, head] of Object.entries(forms)) {
    test(`is read ${form}`, () => {
      expect(saidBy(head)).toEqual({
        description:
          Object.entries(said).find(([name]) => name === form)?.[1] ?? "",
        isCut: false,
      });
    });
  }

  for (const head of [["name: a"], ["description:"], ['description: "  "']]) {
    test(`is nothing in ${JSON.stringify(head)}`, () => {
      expect(saidBy(head)).toBeNull();
    });
  }

  test("hides an email and a secret, also one that stands where it is cut", () => {
    const secret = `ghp_${"a1B2".repeat(9)}`;
    const long = saidBy([`description: ${"a".repeat(980)} ${secret}`]);

    expect(long?.description).not.toContain("ghp_a1");
    expect(
      saidBy([`description: Ask cook@example.com with ${secret}.`])?.description
    ).toMatch(/^Ask \S+ with \S+$/u);
    expect(
      saidBy([`description: Ask cook@example.com with ${secret}.`])?.description
    ).not.toMatch(/cook|a1B2/u);
  });

  test("is whole at 1,000 letters and cut after them", () => {
    const whole = "ก".repeat(1000);

    expect(saidBy([`description: ${whole}`])).toEqual({
      description: whole,
      isCut: false,
    });
    expect(saidBy([`description: ${whole}ข`])).toEqual({
      description: whole,
      isCut: true,
    });
  });

  test("is never cut inside an emoji, and stays cut when it is cut again", () => {
    const once = saidIn({ description: "a🫖🫖", isCut: false }, 4);

    expect(once).toEqual({ description: "a🫖", isCut: true });
    expect(saidIn(once, 9)).toEqual(once);
  });
});
