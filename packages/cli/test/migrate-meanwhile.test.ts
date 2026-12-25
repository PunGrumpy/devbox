import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import { Output } from "@devbox/machine/output.ts";
import { T3Process } from "@devbox/machine/t3-process.ts";
import { Effect, Layer, Option } from "effect";

import { runCli } from "../src/cli.ts";
import { ALPHA, ALPHA_ROOT, makeFixture, query } from "./support/fixture.ts";
import { layerFor } from "./support/run.ts";

const TO = "/Users/me/Projects/alpha";

const live = () => {
  const f = makeFixture();
  const db = path.join(f.dir, "no-t3", "userdata", "statev2.sqlite");
  mkdirSync(path.dirname(db), { recursive: true });
  copyFileSync(f.db, db);

  return { db, env: f.env };
};

const roots = (db: string) =>
  query(
    db,
    `SELECT workspace_root AS at FROM projection_projects
     UNION ALL SELECT json_extract(payload_json, '$.cwd') FROM orchestration_v2_projection_provider_sessions`
  );

const renameAlpha = async (
  world: ReturnType<typeof live>,
  meanwhile: { readonly at: string; readonly happens: () => void },
  t3: () => boolean
) => {
  const said: string[] = [];

  const output = Output.make({
    stdout: () => {},
    stderr: (text) => {
      said.push(text);

      if (text.includes(meanwhile.at)) {
        meanwhile.happens();
      }
    },
    paint: (_, text) => text,
    stdoutColor: false,
    interactive: true,
    readAnswer: Effect.succeed("y\n"),
    pickMany: () => Effect.die("nothing to pick"),
  });

  const running = Effect.sync(() =>
    t3() ? Option.some({ pid: 4242, version: null }) : Option.none()
  );

  const code = await Effect.runPromise(
    runCli([
      "migrate",
      "rename-root",
      "--project",
      ALPHA,
      "--to",
      TO,
      "--apply",
    ]).pipe(
      Effect.provide(
        Layer.provideMerge(
          Layer.succeed(T3Process, { running }),
          layerFor(world.env, output, {})
        )
      )
    )
  );

  return { code, err: said.join("") };
};

const never = () => false;

test.each([
  ["the question waits", "Rename the root of alpha"],
  ["the backup is made", "> backup /"],
])("T3 Code opened while %s stops the write", async (_, at) => {
  const world = live();
  const before = roots(world.db);
  let open = false;

  const r = await renameAlpha(
    world,
    {
      at,
      happens: () => {
        open = true;
      },
    },
    () => open
  );

  expect(r.err).toContain("Error: T3 Code is running (pid 4242)");
  expect(r.code).toBe(1);
  expect(roots(world.db)).toEqual(before);
});

test.each([
  ["the plan is shown", "Claude transcripts and memory"],
  ["the question waits", "Rename the root of alpha"],
])(
  "a session T3 Code added while %s is not left at the old root",
  async (_, at) => {
    const world = live();

    const addSession = () => {
      const db = new Database(world.db, { strict: true });
      db.query(
        "INSERT INTO orchestration_v2_projection_provider_sessions (provider_session_id, payload_json) VALUES (?, ?)"
      ).run("s-late", JSON.stringify({ cwd: ALPHA_ROOT }));
      db.close();
    };

    const first = await renameAlpha(world, { at, happens: addSession }, never);

    expect(first.code).toBe(1);
    expect(first.err).toContain("the database changed");
    expect(roots(world.db)).toContainEqual({ at: ALPHA_ROOT });
    expect(roots(world.db)).not.toContainEqual({ at: TO });

    const again = await renameAlpha(
      world,
      { at: "nothing says this", happens: () => {} },
      never
    );

    expect(again.code).toBe(0);
    expect(roots(world.db)).not.toContainEqual({ at: ALPHA_ROOT });
  }
);
