import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { AccountToAdd } from "@devbox/machine/accounts.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Result, Schema } from "effect";

import { editShared, exchangeFiles } from "../src/machine/edit-shared.ts";
import { withAccounts } from "../src/machine/t3-accounts.ts";
import { readJson } from "./support/json.ts";
import "./support/tmp.ts";

const Settings = Schema.Record(Schema.String, Schema.Json);

const WORK = {
  id: "claudeAgent_work",
  driver: "claudeAgent",
  name: "Work",
  color: "#2563eb",
} satisfies AccountToAdd;

const TEAM = {
  id: "codex_team",
  driver: "codex",
  name: "Team",
} satisfies AccountToAdd;

const ADDED = {
  claudeAgent_work: {
    driver: "claudeAgent",
    displayName: "Work",
    accentColor: "#2563eb",
    enabled: true,
    config: { homePath: "~/.agent-accounts/claudeAgent_work" },
  },
  codex_team: {
    driver: "codex",
    displayName: "Team",
    enabled: true,
    config: { homePath: "~/.agent-accounts/codex_team" },
  },
};

const added = (
  text: string,
  accounts: readonly AccountToAdd[] = [WORK, TEAM]
) => Result.getOrThrow(withAccounts(text, accounts));

const without = (text: string, part: string) => {
  expect(text.split(part)).toHaveLength(2);

  return text.replace(part, "");
};

describe("the accounts put into T3 Code's settings", () => {
  test.each([
    ["no accounts yet", '{\n  "theme": "dark"\n}\n', { theme: "dark" }],
    ["nothing at all", "{}", {}],
    ["nothing but space", "{\n}\n", {}],
    [
      "an empty list of them",
      '{\n  "providerInstances": {},\n  "theme": "dark"\n}\n',
      { providerInstances: {}, theme: "dark" },
    ],
    [
      "one on a line of its own",
      '{"providerInstances":{"cursor":{"driver":"cursor"}},"z":[1,{"providerInstances":{}}]}',
      {
        providerInstances: { cursor: { driver: "cursor" } },
        z: [1, { providerInstances: {} }],
      },
    ],
    [
      "braces, quotes and the name of the list inside other values",
      String.raw`{"a":"}\"{,providerInstances\":{","deep":{"providerInstances":{"x":1}},"providerInstances":{"b_1":{"driver":"}"}},"c":"\\"}`,
      {
        a: '}"{,providerInstances":{',
        deep: { providerInstances: { x: 1 } },
        providerInstances: { b_1: { driver: "}" } },
        c: "\\",
      },
    ],
  ])("join settings that hold %s, and all else stays", (_, text, held) => {
    const instances = "providerInstances" in held ? held.providerInstances : {};

    expect(readJson(Settings, added(text))).toEqual({
      ...held,
      providerInstances: { ...instances, ...ADDED },
    });
  });

  test("move no other byte: keys keep their order, numbers their digits and unknown settings their look", () => {
    const text = `{
  "10": "ten",
  "2": 12345678901234567890,
  "newer": { "than": [ "devbox",1.50 ] },
  "providerInstances": {
    "zeta_1": {"driver":"claudeAgent" , "unknown":  true},
    "7": { "driver": "codex" }
  },
  "last": -0
}
`;

    const next = added(text, [WORK]);

    const block = `,
    "claudeAgent_work": ${JSON.stringify(ADDED.claudeAgent_work, null, 2).replaceAll("\n", "\n    ")}`;

    expect(without(next, block)).toBe(text);
  });

  test("are left out where the id is there, in any case, with any driver, name or colour", () => {
    const text = JSON.stringify({
      providerInstances: {
        CLAUDEAGENT_work: { driver: "codex", displayName: "Mine" },
        codex_team: { driver: "codex", accentColor: "#000000" },
      },
    });

    expect(added(text)).toBe(text);
  });

  test("leave settings alone that are no JSON object, or whose list of accounts is none", () => {
    for (const text of [
      "",
      "[]",
      "null",
      '"{}"',
      "{",
      '{"a":1,}',
      '{"a":1} // mine',
      '{"providerInstances":[]}',
      '{"providerInstances":null}',
      '{"providerInstances":"{}"}',
    ]) {
      expect(Result.isFailure(withAccounts(text, [WORK]))).toBe(true);
    }
  });

  test("join settings with a text a megabyte long", () => {
    const text = JSON.stringify({ long: String.raw`"\{`.repeat(300_000) });

    expect(readJson(Settings, added(text, [TEAM]))).toEqual({
      ...readJson(Settings, text),
      providerInstances: { codex_team: ADDED.codex_team },
    });
  });
});

const fileWith = (text: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), "made-up-"));
  const file = path.join(dir, "settings.json");
  writeFileSync(file, text, { mode: 0o600 });

  return { dir, file };
};

const edited = async (
  file: string,
  edit: (text: string) => Result.Result<string, Error>,
  exchange?: typeof exchangeFiles
) =>
  await Effect.runPromise(
    editShared(file, edit, exchange).pipe(Effect.provide(BunServices.layer))
  );

const adding = (word: string) => (text: string) =>
  Result.succeed(text.includes(word) ? text : `${text}${word}\n`);

const written = (file: string, text: string) => {
  writeFileSync(`${file}.theirs`, text);
  renameSync(`${file}.theirs`, file);
};

const cannot = () => false;

const unlessBroken = (text: string) =>
  text === "broken\n" ? Result.fail(new Error("broken")) : adding("ours")(text);

describe("a file another program writes too", () => {
  test("keeps its mode and its link, leaves nothing beside it, and says when there was nothing to change", async () => {
    const { dir, file } = fileWith("theirs\n");
    chmodSync(file, 0o640);
    const link = path.join(dir, "link");
    symlinkSync(file, link);

    expect(await edited(link, adding("ours"))).toBe(true);
    expect(await edited(link, adding("ours"))).toBe(false);
    expect(readFileSync(file, "utf-8")).toBe("theirs\nours\n");
    expect(statSync(file).mode % 0o1000).toBe(0o640);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readdirSync(dir).toSorted()).toEqual(["link", "settings.json"]);
  });

  test("written by it in the very moment ours goes in, holds both", async () => {
    const { dir, file } = fileWith("one\n");
    const theirs = ["one\ntwo\n", "one\ntwo\nthree\n"];

    const beaten = (a: string, b: string) => {
      const next = theirs.shift();

      if (next !== undefined) {
        written(file, next);
      }

      return exchangeFiles(a, b);
    };

    expect(await edited(file, adding("ours"), beaten)).toBe(true);
    expect(theirs).toEqual([]);
    expect(readFileSync(file, "utf-8")).toBe("one\ntwo\nthree\nours\n");
    expect(readdirSync(dir)).toEqual(["settings.json"]);
  });

  test("written by it with our change already in it, stays as it wrote it", async () => {
    const { file } = fileWith("one\n");
    let first = true;

    const beaten = (a: string, b: string) => {
      if (first) {
        written(file, "ours, and more\n");
        first = false;
      }

      return exchangeFiles(a, b);
    };

    await edited(file, adding("ours"), beaten);
    expect(readFileSync(file, "utf-8")).toBe("ours, and more\n");
  });

  test("turned into something we cannot read meanwhile, is as it left it", async () => {
    const { file } = fileWith("one\n");
    let first = true;

    const beaten = (a: string, b: string) => {
      if (first) {
        written(file, "broken\n");
        first = false;
      }

      return exchangeFiles(a, b);
    };

    const said = await edited(file, unlessBroken, beaten).catch(String);

    expect(said).toContain("broken");
    expect(readFileSync(file, "utf-8")).toBe("broken\n");
  });

  test("is replaced after one more look where the system exchanges no files", async () => {
    const { dir, file } = fileWith("one\n");
    const there: string[] = [];

    const edit = (text: string) => {
      there.push(readFileSync(file, "utf-8"));

      if (there.length === 1) {
        written(file, "one\ntwo\n");
      }

      return adding("ours")(text);
    };

    expect(await edited(file, edit, cannot)).toBe(true);
    expect(there).toEqual(["one\n", "one\ntwo\n"]);
    expect(readFileSync(file, "utf-8")).toBe("one\ntwo\nours\n");
    expect(readdirSync(dir)).toEqual(["settings.json"]);
  });

  test("changes places with another in one step on Linux and a Mac", () => {
    const { dir, file } = fileWith("a");
    const other = path.join(dir, "other");
    writeFileSync(other, "b");

    expect(exchangeFiles(file, other)).toBe(true);
    expect(readFileSync(file, "utf-8") + readFileSync(other, "utf-8")).toBe(
      "ba"
    );
    expect(exchangeFiles(file, path.join(dir, "none"))).toBe(false);
  });
});
