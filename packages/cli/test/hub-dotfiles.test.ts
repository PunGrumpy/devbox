import { describe, expect, test } from "bun:test";
import http from "node:http";

import {
  hashOf,
  manifestOf,
  MAX_FILE_BYTES,
  MAX_HUB_BYTES,
  MAX_SAVE_BYTES,
  MAX_SET_BYTES,
  MAX_SETS,
  MAX_VERSIONS,
  setTroubles,
  sha256,
} from "@devbox/machine/dotfiles.ts";
import type { DotSet } from "@devbox/machine/dotfiles.ts";
import type { DotfilesHere } from "@devbox/machine/vitals.ts";
import { Effect, Option, Schema } from "effect";

import { maxDotfilesBytes } from "../src/hub/dotfiles-ask.ts";
import { dotfilesIn, fileName, NOT_SEALED } from "../src/hub/dotfiles-store.ts";
import { CODE_MS } from "../src/hub/enroll.ts";
import type { Caller } from "../src/hub/login.ts";
import { peopleIn } from "../src/hub/people.ts";
import type { Sql } from "../src/hub/record.ts";
import type { Role } from "../src/hub/roles.ts";
import { sealerOf } from "../src/hub/sealed.ts";
import { freePort } from "../src/machine/proxy.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, workerOver } from "./support/devboxd.ts";
import {
  dotFile,
  dotSet,
  MADE_UP_KEY,
  REFUSED_LINES,
  REFUSED_PATHS,
} from "./support/dotfiles.ts";
import { durableObject, ORIGIN, pageCookie } from "./support/durable-object.ts";
import { githubSettings, signedInCookie } from "./support/github.ts";
import { makeMachine } from "./support/host.ts";
import { KNOWN_MACHINE, SIGNER } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { databaseOver, fillingSql, memorySql } from "./support/record.ts";
import { start, untilListening } from "./support/run.ts";

const SETS = "/api/dotfiles";
const TAKE = "/api/dotfiles/take";
const STORE_KEY = "made-up-store-key-0123456789-abcdef";
const SEALED = sealerOf(STORE_KEY);

const HUBS = [
  ["devbox hub", machineOver, Option.some(NOT_SEALED)],
  ["the hub on Cloudflare", workerOver, SEALED],
] as const;

const as = (role: Role) => ({ ...SIGNED_IN, role }) satisfies Caller;

const Version = Schema.Struct({
  n: Schema.Number,
  hash: Schema.String,
  by: Schema.NullOr(Schema.String),
  at: Schema.NullOr(Schema.String),
  what: Schema.String,
  files: Schema.Number,
  bytes: Schema.Number,
});

const Saved = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  version: Version,
});

const Listed = Schema.Struct({
  canSave: Schema.Boolean,
  sets: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      kind: Schema.String,
      versions: Schema.Array(Version),
    })
  ),
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      set: Schema.String,
      hash: Schema.String,
      at: Schema.String,
    })
  ),
});

const SET = {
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
};

const Whole = Schema.Struct({
  ...SET,
  id: Schema.String,
  name: Schema.String,
  n: Schema.Number,
  hash: Schema.String,
});

const Given = Schema.Struct({
  ...Whole.fields,
  hub: Schema.NullOr(Schema.String),
});

const Coded = Schema.Struct({ code: Schema.String, expiresAt: Schema.String });

const Place = {
  path: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Number),
};

const Refused = Schema.Struct({
  error: Schema.String,
  newest: Schema.optionalKey(Version),
  troubles: Schema.optionalKey(
    Schema.Array(Schema.Struct({ ...Place, why: Schema.String }))
  ),
  secrets: Schema.optionalKey(
    Schema.Array(Schema.Struct({ ...Place, kind: Schema.String }))
  ),
});

const Rows = Schema.Struct({
  rows: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      by: Schema.Struct({
        kind: Schema.String,
        login: Schema.optionalKey(Schema.String),
      }),
      about: Schema.Record(Schema.String, Schema.String),
      outcome: Schema.String,
    })
  ),
});

const ZSHRC = dotFile(".zshrc", "alias gs='git status -sb'\n");
const PROMPT = dotFile(".config/starship.toml", 'format = "$directory"\n');

const EVERYDAY = {
  ...dotSet([ZSHRC, PROMPT], {
    agents: ["claude"],
    skills: ["example/skills@review"],
    tools: ["node"],
  }),
  name: "Everyday",
  what: "The first one",
};

const secretWith = (text: string) =>
  text === MADE_UP_KEY ? "ghp_" : text.slice(0, 10);

describe.each(HUBS)("dotfiles on %s", (_hub, over, sealer) => {
  const playing = ({
    has,
    kept = sealer,
    sql = memorySql(),
  }: {
    readonly has?: DotfilesHere | null;
    readonly kept?: typeof sealer;
    readonly sql?: Sql;
  } = {}) => {
    const people = peopleIn(
      databaseOver(memorySql()),
      Option.none(),
      new Set()
    );

    people.add({ id: "4242", login: "user-4242", role: "owner" }, 0);

    const { ask } = over({
      has,
      people,
      dotfiles: dotfilesIn(databaseOver(sql), kept),
    });

    const send = async (
      method: string,
      url: string,
      body = "",
      caller: Caller = SIGNED_IN
    ) =>
      await ask(method, url, {
        body,
        caller,
      });

    const status = async (...asking: Parameters<typeof send>) => {
      const reply = await send(...asking);

      return reply.status;
    };

    const listed = async () => {
      const reply = await send("GET", SETS, "", as("viewer"));

      return readJson(Listed, String(reply.body));
    };

    const add = async (given: Partial<typeof EVERYDAY> = {}) => {
      const reply = await send(
        "POST",
        SETS,
        JSON.stringify({ ...EVERYDAY, ...given })
      );

      return readJson(Saved, String(reply.body));
    };

    const change = async (
      id: string,
      from: number,
      given: { readonly name?: string } & Partial<DotSet>
    ) => {
      const { name: _name, ...rest } = EVERYDAY;

      const reply = await send(
        "PUT",
        `${SETS}/${id}`,
        JSON.stringify({ ...rest, ...given, from, what: "Another one" })
      );

      return { status: reply.status, body: String(reply.body) };
    };

    const versions = async () => {
      const { sets } = await listed();

      return sets[0]?.kind === "own" ? sets[0].versions : [];
    };

    const count = async () => {
      const { sets } = await listed();

      return sets.length;
    };

    const changed = async (...changing: Parameters<typeof change>) => {
      const reply = await change(...changing);

      return reply.status;
    };

    const codeFor = async (id: string, n: number) => {
      const reply = await send("POST", `${SETS}/${id}/${n}/code`);

      return readJson(Coded, String(reply.body)).code;
    };

    const take = async (code: string, machine = KNOWN_MACHINE) =>
      await send("POST", TAKE, JSON.stringify({ code, machine }), SIGNED_OUT);

    const taken = async (...taking: Parameters<typeof take>) => {
      const reply = await take(...taking);

      return reply.status;
    };

    const recorded = async () => {
      const reply = await send("GET", "/api/record");

      return String(reply.body);
    };

    return {
      add,
      change,
      changed,
      codeFor,
      count,
      listed,
      people,
      recorded,
      send,
      sql,
      status,
      take,
      taken,
      versions,
    };
  };

  test("a set is saved whole, and read back as it was written", async () => {
    const { add, listed, send } = playing();
    const { id, name, version } = await add();
    const reply = await send("GET", `${SETS}/${id}/1`);
    const whole = readJson(Whole, String(reply.body));
    const { name: _name, what: _what, ...set } = EVERYDAY;

    expect([name, version.n, version.by, version.what]).toEqual([
      "Everyday",
      1,
      SIGNED_IN.user.login,
      "The first one",
    ]);
    expect(version.hash).toBe(
      await hashOf(await manifestOf(dotSet(EVERYDAY.files)))
    );
    expect(whole).toMatchObject({
      ...set,
      id,
      n: 1,
      name: "Everyday",
      hash: version.hash,
    });
    expect(await listed()).toMatchObject({
      canSave: true,
      machines: [],
      sets: [
        { id, kind: "own", name: "Everyday", versions: [version] },
        { id: "devbox", kind: "devbox", name: "devbox" },
      ],
    });
  });

  test("the list says nothing a file does", async () => {
    const { add, send } = playing();
    await add();
    const { body } = await send("GET", SETS, "", as("viewer"));

    expect(String(body)).not.toContain("git status");
    expect(String(body)).not.toContain(".zshrc");
  });

  test("devbox's own set is there to read and to take, and nobody changes it", async () => {
    const { changed, codeFor, send, status, take } = playing();
    const reply = await send("GET", `${SETS}/devbox/1`);
    const whole = readJson(Whole, String(reply.body));

    expect(whole.files.map(({ path }) => path)).toEqual([
      ".config/starship.toml",
      ".zprofile",
      ".zshenv",
      ".zshrc",
    ]);
    expect(setTroubles(whole)).toEqual([]);
    expect(
      whole.files.find(({ path }) => path === ".zprofile")?.text
    ).toContain(':A:h}/.zshenv"');
    expect(await status("GET", `${SETS}/devbox/2`)).toBe(404);
    expect(await status("DELETE", `${SETS}/devbox`)).toBe(409);
    expect(await changed("devbox", 1, {})).toBe(409);

    const given = await take(await codeFor("devbox", 1));

    expect(readJson(Given, String(given.body)).hash).toBe(whole.hash);
  });

  test("a save sends what changed, and names the rest by its hash", async () => {
    const { add, change, send, sql } = playing();
    const { id } = await add();
    const zshrc = { ...ZSHRC, text: "alias gl='git log'\n" };
    const { path, runs } = PROMPT;

    const saved = await send(
      "PUT",
      `${SETS}/${id}`,
      JSON.stringify({
        from: 1,
        what: "A short command",
        agents: [],
        skills: [],
        tools: [],
        files: [zshrc, { path, runs, sha256: await sha256(PROMPT.text) }],
      })
    );

    const read = await send("GET", `${SETS}/${id}/2`);

    expect(saved.status).toBe(200);
    expect(readJson(Whole, String(read.body)).files).toEqual([zshrc, PROMPT]);
    expect(sql("SELECT sha256 FROM dotfiles_file")).toHaveLength(3);

    const unknown = await change(id, 2, {});
    expect(unknown.status).toBe(200);
  });

  test("a hash the hub has no file for is not saved", async () => {
    const { add, send, versions } = playing();
    const { id } = await add();

    const reply = await send(
      "PUT",
      `${SETS}/${id}`,
      JSON.stringify({
        from: 1,
        what: "",
        agents: [],
        skills: [],
        tools: [],
        files: [{ path: ".zshrc", runs: false, sha256: "0".repeat(64) }],
      })
    );

    expect(reply.status).toBe(409);
    expect(String(reply.body)).toContain("Send what each file says");
    expect(await versions()).toHaveLength(1);
  });

  test("of two people who start from one version, the second is told who was first", async () => {
    const { add, change, versions } = playing();
    const { id } = await add();

    const both = await Promise.all([
      change(id, 1, dotSet([dotFile(".zshrc", "alias a='true'\n")])),
      change(id, 1, dotSet([dotFile(".zshrc", "alias b='true'\n")])),
    ]);

    const late = both.find(({ status }) => status === 409);
    const refused = readJson(Refused, late?.body ?? "{}");

    expect(new Set(both.map(({ status }) => status))).toEqual(
      new Set([200, 409])
    );
    expect(refused.error).toContain("user-4242 saved version 2");
    expect(refused.newest?.n).toBe(2);
    expect(await versions()).toMatchObject([{ n: 2 }, { n: 1 }]);
  });

  test("a save of what is there makes no version, and still renames", async () => {
    const { add, change, listed } = playing();
    const { id } = await add();
    const { status } = await change(id, 1, { name: "Work" });
    const { sets } = await listed();
    const [set] = sets;

    expect(status).toBe(200);
    expect(set?.name).toBe("Work");
    expect(set?.versions).toHaveLength(1);
  });

  test("an old version saved again is a new one with the same hash", async () => {
    const { add, change, versions } = playing();
    const { id } = await add();
    await change(id, 1, dotSet([ZSHRC]));
    await change(id, 2, {});
    const [third, second, first] = await versions();

    expect([third?.n, second?.n, first?.n]).toEqual([3, 2, 1]);
    expect(third?.hash).toBe(first?.hash ?? "");
  });

  test.each(REFUSED_PATHS)("refuses a file at %p", async (path, why) => {
    const { count, send } = playing();

    const reply = await send(
      "POST",
      SETS,
      JSON.stringify({ ...EVERYDAY, files: [dotFile(path)] })
    );

    const { error, troubles } = readJson(Refused, String(reply.body));

    expect(reply.status).toBe(422);
    expect(troubles?.map((trouble) => trouble.why).join(" ")).toContain(why);
    expect(error).toContain("Nothing was saved");
    expect(await count()).toBe(1);
  });

  test.each(REFUSED_LINES)("refuses %p", async (line, kind, secret) => {
    const { count, recorded, send } = playing();

    const reply = await send(
      "POST",
      SETS,
      JSON.stringify({
        ...EVERYDAY,
        files: [dotFile(".zshrc", `# ok\n${line}\n`)],
      })
    );

    const { troubles } = readJson(Refused, String(reply.body));

    expect(reply.status).toBe(422);
    expect(troubles).toEqual([
      { path: ".zshrc", line: 2, why: `it looks like ${kind}` },
    ]);
    expect(`${String(reply.body)}${await recorded()}`).not.toContain(
      secretWith(secret)
    );
    expect(await count()).toBe(1);
  });

  test("asks once about a plain value beside the name of a secret", async () => {
    const { add, change, send } = playing();

    const text = "export MADE_UP_PASSWORD=hunter22\n";
    const files = [dotFile(".zshrc", text)];

    const first = await send(
      "POST",
      SETS,
      JSON.stringify({ ...EVERYDAY, files })
    );

    const { secrets } = readJson(Refused, String(first.body));

    expect(first.status).toBe(422);
    expect(secrets).toEqual([
      {
        path: ".zshrc",
        line: 1,
        kind: "a plain value beside the word password",
      },
    ]);
    expect(String(first.body)).not.toContain("hunter22");

    const second = await send(
      "POST",
      SETS,
      JSON.stringify({
        ...EVERYDAY,
        files,
        notSecret: [{ path: ".zshrc", line: 1 }],
      })
    );

    expect(second.status).toBe(201);
    const { id } = readJson(Saved, String(second.body));

    const moved = await change(id, 1, {
      files: [dotFile(".zshrc", `# one more line\n${text}`)],
    });

    const other = await change(id, 2, {
      files: [dotFile(".zshrc", `${text}export OTHER_PASSWORD=hunter23\n`)],
    });

    expect(moved.status).toBe(200);
    expect(readJson(Refused, other.body).secrets).toMatchObject([{ line: 2 }]);
    await add({ name: "Other", files: [ZSHRC] });
  });

  test("a person's word never lets a key through", async () => {
    const { status } = playing();

    expect(
      await status(
        "POST",
        SETS,
        JSON.stringify({
          ...EVERYDAY,
          files: [dotFile(".zshrc", `export GH=${MADE_UP_KEY}\n`)],
          notSecret: [{ path: ".zshrc", line: 1 }],
        })
      )
    ).toBe(422);
  });

  test.each([
    [{ agents: ["made-up"] }, "one of its agents"],
    [{ tools: ["made-up"] }, "one of its tools"],
    [{ skills: ["made-up"] }, "one of its skills"],
    [{ skills: ["example/..@review"] }, "one of its skills"],
    [{ name: "" }, "1 to 60 characters"],
    [{ name: "a\nb" }, "does not show"],
    [{ what: "a\nb" }, "one line"],
    [
      { files: [dotFile(".zshrc", "x".repeat(MAX_FILE_BYTES + 1))] },
      "over 256 KB",
    ],
    [{ files: [ZSHRC, ZSHRC] }, "twice"],
  ])("refuses %j", async (given, why) => {
    const { count, send } = playing();

    const reply = await send(
      "POST",
      SETS,
      JSON.stringify({ ...EVERYDAY, ...given })
    );

    expect(reply.status).toBe(422);
    expect(String(reply.body)).toContain(why);
    expect(await count()).toBe(1);
  });

  test.each([
    [{ ...EVERYDAY, more: true }],
    [{ ...EVERYDAY, files: [{ path: ".zshrc", runs: false }] }],
    [{ ...EVERYDAY, files: ".zshrc" }],
    [{ name: "Everyday" }],
  ])("takes no body such as %j", async (body) => {
    const { status } = playing();

    expect(await status("POST", SETS, JSON.stringify(body))).toBe(400);
  });

  test("two sets have no name in common, and none is called devbox", async () => {
    const { add, changed, status } = playing();
    await add();
    const { id } = await add({ name: "Work" });

    expect(
      await status(
        "POST",
        SETS,
        JSON.stringify({ ...EVERYDAY, name: "EVERYDAY" })
      )
    ).toBe(409);
    expect(
      await status(
        "POST",
        SETS,
        JSON.stringify({ ...EVERYDAY, name: "Devbox" })
      )
    ).toBe(409);
    expect(await changed(id, 1, { name: "everyday" })).toBe(409);
  });

  test("keeps twenty sets", async () => {
    const { add, send } = playing();

    await Promise.all(
      Array.from(
        { length: MAX_SETS },
        async (_, i) => await add({ name: `Set ${i}`, files: [ZSHRC] })
      )
    );

    const reply = await send("POST", SETS, JSON.stringify(EVERYDAY));

    expect(reply.status).toBe(409);
    expect(String(reply.body)).toContain(`${MAX_SETS} sets`);
  });

  test("keeps 64 MB of files, and takes the next one once there is room", async () => {
    const { add, changed, sql, versions } = playing();
    const { id, version } = await add();

    const other = (bytes: number) => {
      sql("DELETE FROM dotfiles_file WHERE sha256 = 'other'");
      sql(
        "INSERT INTO dotfiles_file (sha256, text, bytes) VALUES ('other', '', ?)",
        bytes
      );
    };

    const more = dotFile(".zshrc", "alias gl='git log'\n");
    const room = MAX_HUB_BYTES - version.bytes;
    other(room - more.text.length + 1);

    expect(await changed(id, 1, { files: [more] })).toBe(409);
    expect(await versions()).toHaveLength(1);

    other(room - more.text.length);

    expect(await changed(id, 1, { files: [more] })).toBe(200);
  });

  test("keeps the newest versions, those a machine has, and no file only the others held", async () => {
    const has = {
      hub: SIGNER.key,
      set: "",
      version: 2,
      hash: "",
      changed: [],
      more: 0,
      own: [],
      later: false,
    } satisfies DotfilesHere;

    const sql = memorySql();
    const { add, change, versions } = playing({ sql });
    const { id } = await add({ files: [dotFile(".zshrc", "# 1\n")] });
    await change(id, 1, { files: [dotFile(".zshrc", "# 2\n")] });
    const [newest] = await versions();
    const second = newest?.hash ?? "";
    const later = playing({ sql, has: { ...has, set: id, hash: second } });
    const last = MAX_VERSIONS + 4;

    const saveFrom = async (n: number) => {
      if (n < last) {
        await later.change(id, n, {
          files: [dotFile(".zshrc", `# ${n + 1}\n`)],
        });
        await saveFrom(n + 1);
      }
    };

    await saveFrom(2);

    const { machines, sets } = await later.listed();
    const kept = sets[0]?.versions.map(({ n }) => n) ?? [];

    expect(kept).toHaveLength(MAX_VERSIONS + 1);
    expect([kept[0], kept.at(-2), kept.at(-1)]).toEqual([last, 5, 2]);
    expect(machines).toMatchObject([
      { name: KNOWN_MACHINE, set: id, hash: second },
    ]);
    expect(sql("SELECT sha256 FROM dotfiles_file")).toHaveLength(
      MAX_VERSIONS + 1
    );
  });

  test("still knows what a machine has once it says nothing", async () => {
    const sql = memorySql();
    const { add } = playing({ sql });
    const { id, version } = await add();

    const has = {
      hub: SIGNER.key,
      set: id,
      version: 1,
      hash: version.hash,
      changed: [".zshrc"],
      more: 0,
      own: [],
      later: false,
    } satisfies DotfilesHere;

    const said = await playing({ has, sql }).listed();
    const silent = await playing({ sql }).listed();
    const without = await playing({ has: null, sql }).listed();

    expect(said.machines).toMatchObject([{ name: KNOWN_MACHINE, set: id }]);
    expect(silent.machines).toEqual(said.machines);
    expect(without.machines).toEqual([]);

    const theirs = await playing({
      sql,
      has: { ...has, hub: "made-up-key-of-another-hub" },
    }).listed();

    expect(theirs.machines).toEqual([]);
  });

  test("a removed set is gone with its versions, its files and its codes", async () => {
    const { add, codeFor, count, sql, status, taken } = playing();
    const { id } = await add();
    const code = await codeFor(id, 1);

    expect(await status("DELETE", `${SETS}/${id}`)).toBe(200);
    expect(await status("DELETE", `${SETS}/${id}`)).toBe(404);
    expect(await count()).toBe(1);
    expect(await taken(code)).toBe(403);
    expect(sql("SELECT sha256 FROM dotfiles_file")).toEqual([]);
  });

  test("a code gives its version once, with no sign-in", async () => {
    const { add, change, codeFor, take } = playing();
    const { id } = await add();
    await change(id, 1, dotSet([ZSHRC]));
    const code = await codeFor(id, 1);

    const [first, second] = [await take(code), await take(code)];
    const given = readJson(Given, String(first.body));

    expect([first.status, second.status]).toEqual([200, 403]);
    expect(given).toMatchObject({ id, n: 1, hub: SIGNER.key });
    expect(given.files).toEqual(EVERYDAY.files);
    expect(await hashOf(await manifestOf(given))).toBe(given.hash);
    expect(String(second.body)).toContain("spent, expired or unknown");
    expect(String(second.body)).not.toContain(code);
  });

  test("two machines that send one code at once are not both given it", async () => {
    const { add, codeFor, take } = playing();
    const { id } = await add();
    const code = await codeFor(id, 1);
    const both = await Promise.all([take(code), take(code)]);

    expect(new Set(both.map(({ status }) => status))).toEqual(
      new Set([200, 403])
    );
  });

  test("a code ends after ten minutes, and only its hash is kept", async () => {
    const { add, codeFor, sql, taken } = playing();
    const { id } = await add();
    const code = await codeFor(id, 1);

    expect(JSON.stringify(sql("SELECT * FROM dotfiles_code"))).not.toContain(
      code
    );

    sql("UPDATE dotfiles_code SET expires_at = expires_at - ?", CODE_MS);

    expect(await taken(code)).toBe(403);
    expect(sql("SELECT * FROM dotfiles_code")).toEqual([]);
  });

  test.each([
    [{ code: 7 }],
    [{ code: "made-up", more: true }],
    [{ code: "made-up", machine: "a b\nc" }],
    [{}],
  ])("takes no code from %j", async (body) => {
    const { send } = playing();
    const reply = await send("POST", TAKE, JSON.stringify(body), SIGNED_OUT);

    expect(reply.status).toBe(400);
  });

  test("a member and a viewer see the names, and read, save, take and remove nothing", async () => {
    const { add, count, recorded, send } = playing();
    const { id } = await add();

    const refused = await Promise.all(
      (["viewer", "member"] as const).flatMap((role) => [
        send("GET", `${SETS}/${id}/1`, "", as(role)),
        send("GET", `${SETS}/devbox/1`, "", as(role)),
        send(
          "POST",
          SETS,
          JSON.stringify({ ...EVERYDAY, name: "Theirs" }),
          as(role)
        ),
        send("PUT", `${SETS}/${id}`, JSON.stringify({ from: 1 }), as(role)),
        send("POST", `${SETS}/${id}/1/code`, "", as(role)),
        send("DELETE", `${SETS}/${id}`, "", as(role)),
      ])
    );

    const out = await Promise.all([
      send("GET", SETS, "", SIGNED_OUT),
      send("GET", `${SETS}/${id}/1`, "", SIGNED_OUT),
      send("POST", SETS, JSON.stringify(EVERYDAY), SIGNED_OUT),
      send("POST", `${SETS}/${id}/1/code`, "", SIGNED_OUT),
    ]);

    expect(new Set(refused.map(({ status }) => status))).toEqual(
      new Set([403])
    );
    expect(new Set(out.map(({ status }) => status))).toEqual(new Set([401]));
    expect(refused.map(({ body }) => String(body)).join("")).not.toContain(
      "git status"
    );
    expect(await count()).toBe(2);
    expect(readJson(Rows, await recorded()).rows).toHaveLength(9);
  });

  test("an owner taken out while the save was on its way saves nothing", async () => {
    const { count, people, status } = playing();
    people.add({ id: "7", login: "made-up", role: "owner" }, 0);
    people.remove("4242");

    expect(await status("POST", SETS, JSON.stringify(EVERYDAY))).toBe(403);
    expect(await count()).toBe(1);
  });

  test("the record names each save, code and use, and holds no line and no code", async () => {
    const { add, change, codeFor, recorded, send, take } = playing();
    const { id } = await add();
    await change(id, 1, dotSet([ZSHRC]));
    const code = await codeFor(id, 2);
    await take(code, "cloud-2");
    await send("DELETE", `${SETS}/${id}`);
    const text = await recorded();
    const about = { dotfiles: "Everyday", version: "2" };

    expect(
      readJson(Rows, text).rows.map((row) => [
        row.action,
        row.about,
        row.by.login,
        row.outcome,
      ])
    ).toEqual([
      ["remove-dotfiles", { dotfiles: "Everyday" }, "user-4242", "done"],
      ["take-dotfiles", { ...about, on: "cloud-2" }, "user-4242", "done"],
      ["code-for-dotfiles", about, "user-4242", "done"],
      ["save-dotfiles", about, "user-4242", "done"],
      ["add-dotfiles", { dotfiles: "Everyday" }, "user-4242", "done"],
    ]);
    expect(text).not.toContain("git status");
    expect(text).not.toContain(code);
  });

  test("answers each path to its own methods, and no id it did not give", async () => {
    const { send } = playing();

    const asked = await Promise.all([
      send("PUT", SETS),
      send("GET", TAKE),
      send("GET", `${SETS}/0123456789ab`),
      send("PUT", `${SETS}/0123456789ab/1`),
      send("GET", `${SETS}/0123456789ab/1/code`),
      send("GET", `${SETS}/0123456789ab/1`),
      send("GET", `${SETS}/devbox/0`),
      send("GET", `${SETS}/devbox/1.5`),
      send("DELETE", `${SETS}/made-up`),
      send("POST", `${SETS}/0123456789ab/1/more`),
    ]);

    expect(asked.map(({ status }) => status)).toEqual([
      405, 405, 405, 405, 405, 404, 404, 404, 404, 404,
    ]);
  });

  test("keeps the largest set there may be, and reads a body no longer than that takes", async () => {
    const { add, codeFor, take } = playing();
    const quarter = MAX_SET_BYTES / 4;

    const files = [".a", ".b", ".c", ".d"].map((path) =>
      dotFile(path, "\n".repeat(quarter))
    );

    const { id } = await add({ files });
    const given = await take(await codeFor(id, 1));

    expect(JSON.stringify({ ...EVERYDAY, files }).length).toBeLessThan(
      MAX_SAVE_BYTES
    );
    expect(maxDotfilesBytes("POST", SETS)).toBe(MAX_SAVE_BYTES);
    expect(maxDotfilesBytes("PUT", `${SETS}/${id}`)).toBe(MAX_SAVE_BYTES);
    expect(maxDotfilesBytes("POST", TAKE)).toBe(1024);
    expect(maxDotfilesBytes("POST", `${SETS}/${id}/1/code`)).toBe(1024);
    expect(readJson(Given, String(given.body)).files).toEqual(files);
  });

  test("says so when its disk is full, and keeps what it had", async () => {
    const { fill, sql } = fillingSql();
    const { add, change, status, versions } = playing({ sql });
    const { id } = await add();
    fill(true);
    const { body, status: code } = await change(id, 1, dotSet([ZSHRC]));

    expect(code).toBe(503);
    expect(body).not.toContain("git status");
    expect(await status("DELETE", `${SETS}/${id}`)).toBe(503);
    fill(false);
    expect(await versions()).toHaveLength(1);
  });
});

const sealedHub = (sql: Sql, sealer: typeof SEALED) => {
  const people = peopleIn(databaseOver(memorySql()), Option.none(), new Set());

  people.add({ id: "4242", login: "user-4242", role: "owner" }, 0);

  return workerOver({
    people,
    dotfiles: dotfilesIn(databaseOver(sql), sealer),
  }).ask;
};

const saveOn = async (ask: ReturnType<typeof sealedHub>) =>
  await ask("POST", SETS, { body: JSON.stringify(EVERYDAY) });

describe("dotfiles sealed on Cloudflare", () => {
  test("the tables hold no line and no path in plain text", async () => {
    const sql = memorySql();
    await saveOn(sealedHub(sql, SEALED));

    const kept = JSON.stringify([
      sql("SELECT * FROM dotfiles_file"),
      sql("SELECT * FROM dotfiles_version"),
    ]);

    expect(kept).not.toContain("git status");
    expect(kept).not.toContain("zshrc");
    expect(kept).toContain("v1.");
  });

  test("with no store key it takes none, and says which secret to set", async () => {
    const ask = sealedHub(memorySql(), Option.none());
    const reply = await saveOn(ask);
    const list = await ask("GET", SETS);
    const own = await ask("GET", `${SETS}/devbox/1`);

    expect(reply.status).toBe(503);
    expect(String(reply.body)).toContain("HUB_STORE_KEY");
    expect(readJson(Listed, String(list.body)).canSave).toBe(false);
    expect(own.status).toBe(200);
  });

  test("a file put in another's row does not open", async () => {
    const sql = memorySql();
    const ask = sealedHub(sql, SEALED);
    const saved = await saveOn(ask);
    const { id } = readJson(Saved, String(saved.body));

    sql(
      "UPDATE dotfiles_file SET text = (SELECT text FROM dotfiles_file WHERE sha256 = ?) WHERE sha256 = ?",
      await sha256(PROMPT.text),
      await sha256(ZSHRC.text)
    );

    const reply = await ask("GET", `${SETS}/${id}/1`);

    expect(fileName("a")).not.toBe(fileName("b"));
    expect(reply.status).toBe(503);
    expect(String(reply.body)).toContain("no longer read");
  });

  test("a hub with another key says so, and gives no version", async () => {
    const sql = memorySql();
    const saved = await saveOn(sealedHub(sql, SEALED));
    const { id } = readJson(Saved, String(saved.body));
    const other = sealedHub(sql, sealerOf(`${STORE_KEY}-another`));

    const read = await other("GET", `${SETS}/${id}/1`);
    const coded = await other("POST", `${SETS}/${id}/1/code`);

    expect([read.status, coded.status]).toEqual([503, 503]);
  });

  test("a hub with another key opens what is saved on it since, the same files too", async () => {
    const sql = memorySql();
    await saveOn(sealedHub(sql, SEALED));
    const other = sealedHub(sql, sealerOf(`${STORE_KEY}-another`));

    const saved = await other("POST", SETS, {
      body: JSON.stringify({ ...EVERYDAY, name: "Again" }),
    });

    const { id } = readJson(Saved, String(saved.body));
    const read = await other("GET", `${SETS}/${id}/1`);

    expect(read.status).toBe(200);
    expect(readJson(Whole, String(read.body)).files).toEqual([
      ...EVERYDAY.files,
    ]);
  });
});

describe("the long body of a save", () => {
  const LONG = JSON.stringify({
    ...EVERYDAY,
    files: [".a", ".b", ".c"].map((path) =>
      dotFile(path, "# made up\n".repeat(20_000))
    ),
  });

  test("is read on Cloudflare only for an owner", async () => {
    const hub = durableObject({
      ...githubSettings(ORIGIN),
      HUB_STORE_KEY: STORE_KEY,
    });

    const cookie = await pageCookie(hub.send);
    let read = 0;

    const save = async (headers: Record<string, string>) => {
      const answered = await hub.fetch(
        new Request(`${ORIGIN}${SETS}`, {
          method: "POST",
          headers: { host: new URL(ORIGIN).host, ...headers },
          body: new ReadableStream(
            {
              pull: (controller) => {
                read += 1;
                controller.enqueue(new TextEncoder().encode(LONG));
                controller.close();
              },
            },
            { highWaterMark: 0 }
          ),
        })
      );

      return answered.status;
    };

    expect(await save({})).toBe(401);
    expect(read).toBe(0);
    expect(await save({ cookie })).toBe(201);
    expect(read).toBe(1);
  });

  test("is read by devbox hub only for an owner", async () => {
    const port = await Effect.runPromise(freePort);
    const base = `http://127.0.0.1:${port}`;
    const m = makeMachine();

    const hub = start(
      { HOME: m.home, ...githubSettings(base) },
      ["hub", "--port", String(port), "--ui", m.home],
      { machine: m }
    );

    await untilListening(hub);
    const cookie = await signedInCookie(base);
    const answered = Promise.withResolvers<number>();

    const stranger = http.request(
      `${base}${SETS}`,
      { method: "POST", headers: { "content-length": String(LONG.length) } },
      (response) => {
        response.resume();
        answered.resolve(response.statusCode ?? 0);
      }
    );

    stranger.on("error", answered.reject);
    stranger.flushHeaders();

    expect(await answered.promise).toBe(401);
    stranger.destroy();

    const saved = await fetch(`${base}${SETS}`, {
      body: LONG,
      headers: { cookie },
      method: "POST",
    });

    const { id } = readJson(Saved, await saved.text());

    const coded = await fetch(`${base}${SETS}/${id}/1/code`, {
      headers: { cookie },
      method: "POST",
    });

    const { code } = readJson(Coded, await coded.text());

    const taken = await fetch(`${base}${TAKE}`, {
      body: JSON.stringify({ code }),
      method: "POST",
    });

    expect(readJson(Given, await taken.text()).files).toHaveLength(3);
    expect(hub.err()).not.toContain("made up");
    await hub.stop();
  });
});
