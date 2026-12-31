import { describe, expect, test } from "bun:test";

import { hashOf, manifestOf, MAX_VERSIONS } from "@devbox/machine/dotfiles.ts";
import type { DotFile, DotSet } from "@devbox/machine/dotfiles.ts";
import type { DotfilesHere } from "@devbox/machine/vitals.ts";
import { Option, Schema } from "effect";

import { listsOn, machineToCopyTo } from "./support/copying.ts";
import { hubGives, putOn } from "./support/dotfiles-machine.ts";
import { dotFile, dotSet } from "./support/dotfiles.ts";
import { KNOWN_MACHINE, SIGNER, TAKES_ANY } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { oldSet } from "./support/old-sets.ts";
import { memorySql } from "./support/record.ts";
import {
  asked,
  inTurn,
  MACHINES,
  SETUP_HUBS,
  setupHub,
  SETUPS,
  tablesOf,
} from "./support/setup-hub.ts";

const ID = "0123456789ab";
const SETS = "/api/dotfiles";
const [ON, DESK] = MACHINES;
const ZSHRC = dotFile(".zshrc", "alias gs='git status -sb'\n");
const LATER = dotFile(".zshrc", "alias gs='git status'\n");

const LISTS = {
  agents: ["claude", "codex"],
  skills: ["acme/skills@two"],
  tools: ["go"],
};

const FIRST = dotSet([ZSHRC], { ...LISTS, tools: ["go", "rust"] });
const NEWEST = dotSet([LATER], LISTS);

const Given = Schema.Struct({
  id: Schema.String,
  n: Schema.Number,
  hash: Schema.String,
  hub: Schema.NullOr(Schema.String),
  name: Schema.String,
  agents: Schema.Array(Schema.String),
  skills: Schema.Array(Schema.String),
  tools: Schema.Array(Schema.String),
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      runs: Schema.Boolean,
      text: Schema.String,
    })
  ),
});

const Listed = Schema.Struct({
  sets: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      versions: Schema.Array(
        Schema.Struct({ n: Schema.Number, hash: Schema.String })
      ),
    })
  ),
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      set: Schema.String,
      hash: Schema.String,
      given: Schema.String,
    })
  ),
});

const hashOfSet = async (set: DotSet) => await hashOf(await manifestOf(set));

const hasOf = (set: string, version: number, hash: string) =>
  ({
    set,
    version,
    hash,
    hub: SIGNER.key,
    changed: [],
    more: 0,
    own: [],
    later: false,
  }) satisfies DotfilesHere;

type Hub = ReturnType<typeof setupHub>;

const FILES = { ...NEWEST, name: "Everyday", what: "The first one" };

const filesOn = ({ send, status, take }: Hub) => {
  const listed = async () => {
    const { body } = await send("GET", SETS);
    const { machines, sets } = readJson(Listed, body);

    return { machines, sets, versions: sets[0]?.versions ?? [] };
  };

  return {
    listed,
    given: async (...taking: Parameters<Hub["take"]>) => {
      const { body } = await take(...taking);

      return readJson(Given, body);
    },
    standing: async () => {
      const { machines, sets } = await listed();

      return machines.map(({ hash, name, set }) => [
        name,
        sets
          .find(({ id }) => id === set)
          ?.versions.findIndex((version) => version.hash === hash),
      ]);
    },
    add: async () => {
      const { body } = await send("POST", SETS, {
        body: JSON.stringify(FILES),
      });

      return readJson(Schema.Struct({ id: Schema.String }), body).id;
    },
    save: async (
      id: string,
      from: number,
      files: readonly DotFile[],
      lists: Partial<DotSet> = {}
    ) =>
      await status("PUT", `${SETS}/${id}`, {
        body: JSON.stringify({ ...lists, files, from, what: "Another one" }),
      }),
    removed: async (id: string) => await status("DELETE", `${SETS}/${id}`),
  };
};

const byId = (list: readonly (readonly string[])[]) =>
  list.toSorted(([a = ""], [b = ""]) => a.localeCompare(b));

describe.each(SETUP_HUBS)("the lists of a set on %s", (_hub, over, sealer) => {
  test("leave the version for the setup once, and a second start changes nothing", async () => {
    const sql = memorySql();
    await oldSet(sql, sealer, ID, [FIRST, NEWEST]);

    const { change, changes, listOf, one } = setupHub(over, sealer, { sql });
    const { changes: log } = await changes(ID);

    expect(byId(await listOf(ID))).toEqual([
      ["acme/skills@two", "in"],
      ["claude", "in"],
      ["codex", "in"],
      ["go", "in"],
    ]);
    expect(log).toEqual([]);
    expect(await one(ID)).toMatchObject({
      name: "Everyday",
      machines: [],
      keeps: [],
      files: { n: 2, files: 1 },
    });

    await change(ID, { drop: [asked("skill", "acme/skills@two")] });
    const before = tablesOf(sql);
    const again = setupHub(over, sealer, { sql });

    expect(await again.listOf(ID)).toContainEqual(["acme/skills@two", "out"]);
    await filesOn(again).listed();
    expect(tablesOf(sql)).toEqual(before);
  });

  test("still come with each version, whose hash holds", async () => {
    const sql = memorySql();

    const [first = "", newest = ""] = await oldSet(sql, sealer, ID, [
      FIRST,
      NEWEST,
    ]);

    const hub = setupHub(over, sealer, { sql });
    const { given } = filesOn(hub);
    const [old, now] = [await given(ID, 1), await given(ID, 2)];

    expect(old).toMatchObject({ n: 1, files: [ZSHRC] });
    expect(now).toMatchObject({ n: 2, files: [LATER] });

    expect([old.skills, now.skills]).toEqual([LISTS.skills, LISTS.skills]);
    expect(now.agents.toSorted()).toEqual(LISTS.agents);
    expect(await hashOfSet(old)).toBe(old.hash);
    expect(await hashOfSet(now)).toBe(now.hash);

    const standings = await Promise.all(
      [first, newest, old.hash, now.hash].map(async (hash, i) => {
        const has = hasOf(ID, i % 2 === 0 ? 1 : 2, hash);

        return await filesOn(setupHub(over, sealer, { has, sql })).standing();
      })
    );

    expect(standings.map(([standing]) => standing)).toEqual([
      [KNOWN_MACHINE, 1],
      [KNOWN_MACHINE, 0],
      [KNOWN_MACHINE, 1],
      [KNOWN_MACHINE, 0],
    ]);
  });

  test("grow by a skill, and the files of each machine stay the newest", async () => {
    const sql = memorySql();
    const hub = setupHub(over, sealer, { sql });
    const { add, given } = filesOn(hub);
    const id = await add();
    const { hash } = await given(id, 1);

    const later = setupHub(over, sealer, { sql, has: hasOf(id, 1, hash) });
    const files = filesOn(later);
    expect(await files.standing()).toEqual([[KNOWN_MACHINE, 0]]);

    await later.change(id, { add: [asked("skill", "acme/skills@one")] });

    const { versions } = await files.listed();

    expect(await files.standing()).toEqual([[KNOWN_MACHINE, 0]]);
    expect(versions).toHaveLength(1);

    const again = await files.given(id, 1);

    expect(again.skills).toEqual(["acme/skills@two", "acme/skills@one"]);
    expect(again.hash).not.toBe(hash);
    expect(await files.standing()).toEqual([[KNOWN_MACHINE, 0]]);

    await files.save(id, 1, [ZSHRC]);
    expect(await files.standing()).toEqual([[KNOWN_MACHINE, 1]]);
  });

  test("keep a version a machine was given, however old", async () => {
    const sql = memorySql();
    const id = await filesOn(setupHub(over, sealer, { sql })).add();

    const { hash } = await filesOn(setupHub(over, sealer, { sql })).given(
      id,
      1
    );

    const files = filesOn(
      setupHub(over, sealer, { sql, has: hasOf(id, 1, hash) })
    );

    await inTurn(Array.from({ length: MAX_VERSIONS + 2 }).keys(), async (i) => {
      await files.save(id, i + 1, [
        dotFile(
          ".zshrc",
          `# ${i}
`
        ),
      ]);
    });

    const { versions } = await files.listed();
    const kept = versions.map(({ n }) => n);

    expect([kept.length, kept.at(-1), kept.at(-2)]).toEqual([
      MAX_VERSIONS + 1,
      1,
      4,
    ]);
    expect(await files.standing()).toEqual([[KNOWN_MACHINE, MAX_VERSIONS]]);
  });

  test("give a machine what is only there, and not what is not", async () => {
    const hub = setupHub(over, sealer);
    const { add, given } = filesOn(hub);
    const id = await add();

    await hub.change(id, {
      join: [ON, DESK],
      keep: [
        { ...asked("skill", "acme/skills@two"), machine: ON, want: "not" },
        { ...asked("tool", "deno"), machine: ON, want: "has" },
        { kind: "account", id: "codex:codex_2", machine: ON, want: "has" },
      ],
    });

    const [there, desk] = [await given(id, 1), await given(id, 1, DESK)];

    expect(there).toMatchObject({ skills: [], tools: ["go", "deno"] });
    expect(desk).toMatchObject(NEWEST);
    expect(await hashOfSet(there)).toBe(there.hash);

    await hub.change(id, { leave: [ON] });
    expect(await given(id, 1)).toMatchObject(NEWEST);
  });

  test("give an older machine only the tools devbox had then, and the others to one that takes any", async () => {
    const sql = memorySql();
    const old = setupHub(over, sealer, { sql, chosen: null });
    const id = await filesOn(old).add();
    await old.change(id, { add: [asked("tool", "ripgrep")] });

    const kept = await filesOn(old).given(id, 1);
    expect(kept.tools).toEqual(["go"]);
    expect(await hashOfSet(kept)).toBe(kept.hash);

    const now = setupHub(over, sealer, { sql, chosen: TAKES_ANY });
    const whole = await filesOn(now).given(id, 1);
    expect(whole.tools).toEqual(["go", "ripgrep"]);
    expect(await hashOfSet(whole)).toBe(whole.hash);

    const standing = setupHub(over, sealer, {
      sql,
      has: hasOf(id, 1, kept.hash),
    });

    expect(await filesOn(standing).standing()).toEqual([[KNOWN_MACHINE, 0]]);
  });

  test("are not changed by a save of files, as an older page sends one", async () => {
    const hub = setupHub(over, sealer);
    const { add, listed, save } = filesOn(hub);
    const id = await add();
    const list = await hub.listOf(id);

    expect(await save(id, 1, [LATER], { tools: ["rust"], agents: [] })).toBe(
      200
    );

    const { versions } = await listed();

    expect(versions).toHaveLength(1);
    expect(
      await save(id, 1, [ZSHRC], { skills: [], tools: [], agents: [] })
    ).toBe(200);
    expect(await hub.listOf(id)).toEqual(list);
    expect(await hub.one(id)).toMatchObject({ files: { n: 2 } });
  });

  test("take their first files later, once", async () => {
    const hub = setupHub(over, sealer);
    const { given, listed, save } = filesOn(hub);
    const id = await hub.make({ things: [asked("tool", "go")] });

    const { sets } = await listed();

    expect(sets.map((set) => set.id)).toEqual(["devbox"]);
    expect(await save(id, 1, [ZSHRC])).toBe(404);
    expect(await save(id, 0, [ZSHRC])).toBe(200);
    expect(await save(id, 0, [LATER])).toBe(409);
    expect(await given(id, 1)).toMatchObject({ tools: ["go"], files: [ZSHRC] });
  });

  test("stay while either the files or the machines do", async () => {
    const hub = setupHub(over, sealer);
    const { add, removed } = filesOn(hub);
    const id = await add();
    await hub.change(id, { join: [ON] });
    const list = await hub.listOf(id);

    expect(await removed(id)).toBe(200);
    expect(await hub.one(id)).toMatchObject({
      files: null,
      machines: [{ name: ON }],
    });
    expect(await hub.listOf(id)).toEqual(list);
    expect(await removed(id)).toBe(404);
    expect(await hub.status("DELETE", `${SETUPS}/${id}`)).toBe(200);
    expect(await hub.setups()).toEqual([]);

    const second = await add();
    await hub.change(second, { join: [ON] });

    expect(await hub.status("DELETE", `${SETUPS}/${second}`)).toBe(200);
    expect(await hub.one(second)).toMatchObject({
      files: { n: 1 },
      machines: [],
    });
    expect(await hub.listOf(second)).toEqual(list);
    expect(await removed(second)).toBe(200);
    expect(await hub.setups()).toEqual([]);
    expect(tablesOf(hub.sql).flatMap(({ rows }) => rows)).toEqual([]);
  });

  test("are not changed by a report, which has no machine join either", async () => {
    const sql = memorySql();
    const id = await filesOn(setupHub(over, sealer, { sql })).add();

    const { hash } = await filesOn(setupHub(over, sealer, { sql })).given(
      id,
      1
    );

    const before = tablesOf(sql);

    const hub = setupHub(over, sealer, {
      sql,
      has: { ...hasOf(id, 1, hash), own: [{ path: ".bashrc", lines: 2 }] },
    });

    await filesOn(hub).listed();
    await hub.setups();

    expect(await hub.one(id)).toMatchObject({ machines: [] });
    expect(
      tablesOf(sql).filter(({ table }) => table !== "dotfiles_machine")
    ).toEqual(before.filter(({ table }) => table !== "dotfiles_machine"));
  });

  test("come to a devbox of today that took a version before, and no skill comes off", async () => {
    const sql = memorySql();
    const [hash = ""] = await oldSet(sql, sealer, ID, [NEWEST]);

    const { m, ups } = await machineToCopyTo();
    const told = { answers: ["y", "y"] };
    hubGives(m, {
      ...NEWEST,
      hash,
      hub: SIGNER.key,
      id: ID,
      n: 1,
      name: "Everyday",
    });
    const first = await putOn(m, told);
    const before = await listsOn(m);

    expect(before.skills).toEqual(["acme/skills@one", "acme/skills@two"]);

    const hub = setupHub(over, sealer, { sql });
    const { given, save } = filesOn(hub);
    hubGives(m, await given(ID, 1));
    const again = await putOn(m, told);

    await save(ID, 1, [ZSHRC]);
    hubGives(m, await given(ID, 2));
    const { code, err } = await putOn(m, told);

    expect([first.code, again.code, code]).toEqual([0, 0, 0]);
    expect(`${again.err}${err}`).not.toContain("Takes off");
    expect(await listsOn(m)).toEqual(before);
    expect(ups).toHaveLength(1);
  });
});

test("the hub on Cloudflare without its store key moves no list, and does once it is back", async () => {
  const [, [, over, sealer]] = SETUP_HUBS;
  const sql = memorySql();
  await oldSet(sql, sealer, ID, [NEWEST]);

  const without = setupHub(over, Option.none(), { sql });

  expect(await without.listOf(ID)).toEqual([]);

  const other = await without.make({
    name: "Servers",
    machines: [ON],
    things: [asked("tool", "go")],
  });

  await without.change(ID, {
    add: [asked("tool", "go"), asked("tool", "deno")],
  });
  await without.change(ID, { drop: [asked("tool", "go")] });

  const back = setupHub(over, sealer, { sql });

  expect(byId(await back.listOf(ID))).toEqual([
    ["acme/skills@two", "in"],
    ["claude", "in"],
    ["codex", "in"],
    ["deno", "in"],
    ["go", "out"],
  ]);
  expect(await back.listOf(other)).toEqual([["go", "in"]]);
});
