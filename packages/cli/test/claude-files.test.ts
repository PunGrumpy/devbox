import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { BunServices } from "@effect/platform-bun";
import { ConfigProvider, Effect, Layer, Option, Schema } from "effect";

import { ClaudeFiles } from "../src/migrate/claude-files.ts";
import { ClaudeHomes } from "../src/migrate/claude-homes.ts";
import {
  addProject,
  makeWorld,
  putFiles,
  query,
  slug,
  snapshot,
} from "./support/fixture.ts";
import type { World } from "./support/fixture.ts";
import { readJson } from "./support/json.ts";
import { migrate } from "./support/run.ts";

const ProviderInstanceSchema = Schema.Struct({
  driver: Schema.String,
  enabled: Schema.optional(Schema.Boolean),
  config: Schema.optional(
    Schema.Struct({
      homePath: Schema.optional(Schema.String),
    })
  ),
});

const SettingsSchema = Schema.Struct({
  providerInstances: Schema.Record(Schema.String, ProviderInstanceSchema),
});

const StrandedEntrySchema = Schema.Struct({
  project: Schema.String,
  projectId: Schema.String,
  home: Schema.String,
  cwd: Schema.String,
  unresolvedSlug: Schema.String,
  liveSlug: Schema.String,
  files: Schema.Number,
  missing: Schema.Number,
  liveFiles: Schema.Number,
});

const DoctorStrandedSchema = Schema.Struct({
  strandedMemory: Schema.NullOr(Schema.Array(StrandedEntrySchema)),
});

const runIn = async (world: World, ...args: string[]) =>
  await migrate(world.env, ...args);

const removeAll = (...dirs: readonly string[]) => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true });
  }
};

const OLD = new Date("2020-01-02T03:04:05Z");

const rootIn = (world: World) =>
  query<{ r: string }>(
    world.db,
    "SELECT workspace_root AS r FROM projection_projects"
  )[0]?.r;

const dotfiles = () => {
  const w = makeWorld();
  const root = path.join(w.home, ".dotfiles");
  mkdirSync(root);
  const to = path.join(w.home, "Developments", "dotfiles");
  addProject(w, "p1", "dotfiles", root, [
    { cwd: root },
    { cwd: `${root}/sub` },
    { cwd: `${root}/` },
    { cwd: `${root}c` },
    { cwd: `${root}/codex-only`, driver: "codex" },
  ]);

  const from = (home: string, extra = "") =>
    path.join(home, "projects", slug(root) + extra);

  const dest = (home: string, extra = "") =>
    path.join(home, "projects", slug(path.join(w.real, "dotfiles")) + extra);

  const seed = (home: string, tag: string) => {
    putFiles(from(home), {
      "a.jsonl": `${tag} transcript`,
      "memory/MEMORY.md": `${tag} index`,
      "memory/x.md": `${tag} x`,
      "s1/sub/deep.jsonl": `${tag} deep`,
    });
    symlinkSync(
      path.join(from(home), "a.jsonl"),
      path.join(from(home), "link.jsonl")
    );
    utimesSync(path.join(from(home), "a.jsonl"), OLD, OLD);
    putFiles(from(home, "-sub"), { "b.jsonl": `${tag} sub` });
    putFiles(from(home, "-codex-only"), {
      "never.jsonl": "codex sessions are not copied",
    });
    putFiles(from(home, "c"), {
      "never.jsonl": "a sibling path is not beneath the root",
    });
  };

  seed(w.homes.a, "A");
  seed(w.homes.b, "B");

  const rename = async (...extra: string[]) =>
    await runIn(w, "rename-root", "--project", "p1", "--to", to, ...extra);

  return { w, root, to, from, dest, rename, workspaceRoot: () => rootIn(w) };
};

describe("rename-root carries Claude files", () => {
  test("copies to the realpath slug, per home, and leaves the source alone", async () => {
    const d = dotfiles();
    const before = snapshot(d.w.homes.a);
    const beforeB = snapshot(d.w.homes.b);
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err).toContain("> Success!");
    expect(d.workspaceRoot()).toBe(d.to);

    expect(existsSync(path.join(d.w.homes.a, "projects", slug(d.to)))).toBe(
      false
    );

    for (const [home, tag] of [
      [d.w.homes.a, "A"],
      [d.w.homes.b, "B"],
    ] as const) {
      expect(readFileSync(path.join(d.dest(home), "a.jsonl"), "utf-8")).toBe(
        `${tag} transcript`
      );
      expect(
        readFileSync(path.join(d.dest(home), "memory", "x.md"), "utf-8")
      ).toBe(`${tag} x`);
      expect(
        readFileSync(path.join(d.dest(home), "s1/sub/deep.jsonl"), "utf-8")
      ).toBe(`${tag} deep`);
      expect(
        readFileSync(path.join(d.dest(home, "-sub"), "b.jsonl"), "utf-8")
      ).toBe(`${tag} sub`);
      expect(existsSync(path.join(d.dest(home), "link.jsonl"))).toBe(false);
      expect(
        Math.abs(
          lstatSync(path.join(d.dest(home), "a.jsonl")).mtimeMs - OLD.getTime()
        )
      ).toBeLessThan(2);
      expect(existsSync(d.dest(home, "-codex-only"))).toBe(false);
      expect(existsSync(d.dest(home, "c"))).toBe(false);
    }

    expect(r.err).toContain("1 symlink or special file skipped");
    expect(r.err).toContain("claudeAgent_a, claudeAgent_a_again");
    expect(r.err).toContain("claudeAgent_b, claudeAgent_b_alias");
    expect(r.err).not.toContain("slug format");

    const afterA = snapshot(d.w.homes.a);

    for (const [filePath, value] of Object.entries(before)) {
      expect(afterA[filePath]).toBe(value);
    }

    for (const [filePath, value] of Object.entries(beforeB)) {
      expect(snapshot(d.w.homes.b)[filePath]).toBe(value);
    }

    expect(
      Object.keys(afterA).filter((p) => !(p in before)).length
    ).toBeGreaterThan(0);
  });

  test("two homes stay separate: a file missing in one is not borrowed from the other", async () => {
    const d = dotfiles();
    putFiles(d.from(d.w.homes.a), { "only-in-a.jsonl": "A" });
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(existsSync(path.join(d.dest(d.w.homes.a), "only-in-a.jsonl"))).toBe(
      true
    );
    expect(existsSync(path.join(d.dest(d.w.homes.b), "only-in-a.jsonl"))).toBe(
      false
    );
    expect(
      readFileSync(path.join(d.dest(d.w.homes.b), "a.jsonl"), "utf-8")
    ).toBe("B transcript");
  });

  test("dry run lists homes, counts, bytes and destination, and writes nothing", async () => {
    const d = dotfiles();
    const before = snapshot(d.w.base);
    const r = await d.rename();
    expect(r.code).toBe(0);
    expect(r.err).toContain(d.w.homes.a);
    expect(r.err).toContain(d.w.homes.b);
    expect(r.err).toContain(d.dest(d.w.homes.a));
    expect(r.err).toContain(d.dest(d.w.homes.b));
    expect(r.err).toMatch(
      /4 files to copy \(\d+ B\), 0 already there, 0 conflicts/u
    );
    expect(r.err).toContain("NOTE: dry run");
    expect(snapshot(d.w.base)).toEqual(before);
  });

  test("--db is a rehearsal on a copy: nothing is copied, and it says so", async () => {
    const d = dotfiles();
    const copy = path.join(d.w.base, "rehearsal.sqlite");
    copyFileSync(d.w.db, copy);
    const before = snapshot(d.w.homes.a);

    const r = await runIn(
      d.w,
      "rename-root",
      "--db",
      copy,
      "--project",
      "p1",
      "--to",
      d.to,
      "--apply",
      "--yes"
    );

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "NOTE: --db points at a copy, so Claude transcripts and memory are not copied"
    );
    expect(snapshot(d.w.homes.a)).toEqual(before);
    expect(existsSync(d.dest(d.w.homes.b))).toBe(false);
    expect(
      query<{ r: string }>(
        copy,
        "SELECT workspace_root AS r FROM projection_projects"
      )[0]?.r
    ).toBe(d.to);
    expect(d.workspaceRoot()).toBe(d.root);
  });

  test("--db spelling the live database is not a copy, so the files are copied", async () => {
    const d = dotfiles();

    const r = await runIn(
      d.w,
      "rename-root",
      "--db",
      d.w.db,
      "--project",
      "p1",
      "--to",
      d.to,
      "--apply",
      "--yes"
    );

    expect(r.code).toBe(0);
    expect(r.err).not.toContain("not copied");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "a.jsonl"), "utf-8")
    ).toBe("A transcript");
    expect(d.workspaceRoot()).toBe(d.to);
  });

  test("a change of spelling only has nothing to copy", async () => {
    const w = makeWorld();
    const spelled = path.join(w.home, "Developments", "proj");
    const real = path.join(w.real, "proj");
    addProject(w, "p1", "proj", spelled, [{ cwd: spelled }]);
    putFiles(path.join(w.homes.a, "projects", slug(real)), { "a.jsonl": "x" });
    const before = snapshot(w.homes.a);

    const r = await runIn(
      w,
      "rename-root",
      "--project",
      "p1",
      "--to",
      real,
      "--apply",
      "--yes"
    );

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "the root keeps the same Claude slug, nothing to copy"
    );
    expect(r.err).not.toContain("slug format");
    expect(r.err).not.toContain("conflict");
    expect(snapshot(w.homes.a)).toEqual(before);
    expect(
      query<{ r: string }>(
        w.db,
        "SELECT workspace_root AS r FROM projection_projects"
      )[0]?.r
    ).toBe(real);
  });

  test.each([
    ["no settings.json", null],
    ["settings.json without instances", {}],
    [
      "settings.json that names another",
      {
        providerInstances: {
          claudeAgent_a: {
            driver: "claudeAgent",
            config: { homePath: "~/.claude-a" },
          },
        },
      },
    ],
  ])("T3 Code's own Claude instance counts with %s", async (_, settings) => {
    const w = makeWorld();
    const file = path.join(w.t3, "userdata", "settings.json");
    const root = path.join(w.home, "proj");
    const to = path.join(w.home, "moved");
    const projects = path.join(w.home, ".claude", "projects");
    rmSync(file);

    if (settings !== null) {
      writeFileSync(file, JSON.stringify(settings));
    }

    addProject(w, "p1", "proj", root, [{ cwd: root }]);
    putFiles(path.join(projects, slug(root)), { "a.jsonl": "x" });

    const r = await runIn(
      w,
      "rename-root",
      "--project",
      "p1",
      "--to",
      to,
      "--apply",
      "--yes"
    );

    expect(r.code).toBe(0);
    expect(
      readFileSync(path.join(projects, slug(to), "a.jsonl"), "utf-8")
    ).toBe("x");
  });

  test("a home without the old slug is skipped quietly; none at all is a WARN", async () => {
    const d = dotfiles();

    removeAll(d.from(d.w.homes.b), d.from(d.w.homes.b, "-sub"));
    const some = await d.rename("--apply", "--yes");
    expect(some.code).toBe(0);
    expect(some.err).not.toContain("slug format");
    expect(some.err).not.toContain(d.w.homes.b);
    expect(existsSync(d.dest(d.w.homes.a))).toBe(true);
    expect(existsSync(d.dest(d.w.homes.b))).toBe(false);

    const none = dotfiles();
    removeAll(
      path.join(none.w.homes.a, "projects"),
      path.join(none.w.homes.b, "projects")
    );
    const r = await none.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err).toContain("WARN! no Claude home has projects/");
    expect(r.err).toContain("the slug format may have changed");
    expect(r.err).toContain("> Success!");
    expect(none.workspaceRoot()).toBe(none.to);
  });

  test("identical files are skipped, different ones are reported and never overwritten", async () => {
    const d = dotfiles();
    putFiles(d.dest(d.w.homes.a), {
      "a.jsonl": "A transcript",
      "memory/x.md": "A y",
    });
    utimesSync(
      path.join(d.dest(d.w.homes.a), "a.jsonl"),
      new Date(),
      new Date()
    );
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "memory/x.md"), "utf-8")
    ).toBe("A y");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "memory/MEMORY.md"), "utf-8")
    ).toBe("A index");
    expect(
      readFileSync(path.join(d.from(d.w.homes.a), "memory/x.md"), "utf-8")
    ).toBe("A x");
    const conflict = path.join(d.dest(d.w.homes.a), "memory/x.md");
    expect(r.err).toContain("1 already there, 1 conflict");
    expect(r.err.indexOf("> Success!")).toBeLessThan(
      r.err.lastIndexOf(conflict)
    );
    expect(r.err).toContain(
      "1 file already existed with other content, or sat behind a symlink, and were left as they are"
    );
  });

  test("a symlink in the destination never redirects a write", async () => {
    const d = dotfiles();
    const elsewhere = path.join(d.w.homes.b, "projects", "elsewhere");
    mkdirSync(elsewhere, { recursive: true });
    symlinkSync(elsewhere, d.dest(d.w.homes.a));
    mkdirSync(d.dest(d.w.homes.b), { recursive: true });
    symlinkSync(
      path.join(d.from(d.w.homes.b), "memory"),
      path.join(d.dest(d.w.homes.b), "s1")
    );
    const sourceB = snapshot(d.from(d.w.homes.b));
    const sourceA = snapshot(d.from(d.w.homes.a));
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(snapshot(elsewhere)).toEqual({});
    expect(snapshot(d.from(d.w.homes.b))).toEqual(sourceB);
    expect(snapshot(d.from(d.w.homes.a))).toEqual(sourceA);
    expect(r.err).toContain("or sat behind a symlink");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.b), "a.jsonl"), "utf-8")
    ).toBe("B transcript");
  });

  test("a symlinked source slug is never followed, so nothing crosses homes", async () => {
    const d = dotfiles();
    removeAll(d.from(d.w.homes.a));
    symlinkSync(d.from(d.w.homes.b), d.from(d.w.homes.a));
    const sourceB = snapshot(d.from(d.w.homes.b));
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err).toContain("is a symlink, so it is not copied");
    expect(r.err).not.toContain("slug format");
    expect(existsSync(d.dest(d.w.homes.a))).toBe(false);
    expect(
      readFileSync(path.join(d.dest(d.w.homes.b), "a.jsonl"), "utf-8")
    ).toBe("B transcript");
    expect(snapshot(d.from(d.w.homes.b))).toEqual(sourceB);
  });

  test("a destination slug that is a symlink to the source is left alone, without a false warning", async () => {
    const d = dotfiles();
    removeAll(d.from(d.w.homes.b), d.from(d.w.homes.b, "-sub"));
    symlinkSync(d.from(d.w.homes.a), d.dest(d.w.homes.a));
    const sourceA = snapshot(d.from(d.w.homes.a));
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err).not.toContain("slug format");
    expect(snapshot(d.from(d.w.homes.a))).toEqual(sourceA);
    expect(d.workspaceRoot()).toBe(d.to);
  });

  test("a file name near the limit still copies", async () => {
    const d = dotfiles();
    const name = `${"n".repeat(240)}.jsonl`;
    putFiles(d.from(d.w.homes.a), { [name]: "long" });
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(readFileSync(path.join(d.dest(d.w.homes.a), name), "utf-8")).toBe(
      "long"
    );
  });

  test("nothing is copied when the prompt is refused", async () => {
    const d = dotfiles();
    const before = snapshot(d.w.base);
    const r = await d.rename("--apply");
    expect(r.code).toBe(1);
    expect(r.err).toContain("not a terminal");
    expect(snapshot(d.w.base)).toEqual(before);
    expect(d.workspaceRoot()).toBe(d.root);
  });

  test("a session whose cwd differs only by case is another path: not rewritten, not copied", async () => {
    const d = dotfiles();
    const other = path.join(d.w.home, ".DOTFILES", "x");
    addProject(d.w, "p9", "upper", path.join(d.w.home, ".DOTFILES"), [
      { cwd: other },
    ]);
    putFiles(d.from(d.w.homes.a, "-x"), {
      "never.jsonl": "a path that differs by case",
    });
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(existsSync(d.dest(d.w.homes.a, "-x"))).toBe(false);
    expect(
      query<{ cwd: string }>(
        d.w.db,
        "SELECT json_extract(payload_json, '$.cwd') AS cwd FROM orchestration_v2_projection_provider_sessions WHERE provider_session_id = 'p9-s0'"
      )[0]?.cwd
    ).toBe(other);
  });

  test.skipIf(process.getuid?.() === 0)(
    "a destination or home that cannot be inspected stops the run before the database",
    async () => {
      const d = dotfiles();
      mkdirSync(d.dest(d.w.homes.a));
      chmodSync(d.dest(d.w.homes.a), 0o000);

      try {
        const r = await d.rename("--apply", "--yes");
        expect(r.code).toBe(1);
        expect(r.err).toContain("Error:");
        expect(r.err).not.toContain("sat behind a symlink");
        expect(d.workspaceRoot()).toBe(d.root);
      } finally {
        chmodSync(d.dest(d.w.homes.a), 0o755);
      }

      const projects = path.join(d.w.homes.a, "projects");
      chmodSync(projects, 0o000);

      try {
        const r = await d.rename("--apply", "--yes");
        expect(r.code).toBe(1);
        expect(r.err).toContain("nothing was changed");
        expect(d.workspaceRoot()).toBe(d.root);
      } finally {
        chmodSync(projects, 0o755);
      }
    }
  );

  test.skipIf(process.getuid?.() === 0)(
    "an unreadable source dir is a clear error in a dry run",
    async () => {
      const d = dotfiles();
      const locked = path.join(d.from(d.w.homes.a), "s1");
      chmodSync(locked, 0o000);

      try {
        const r = await d.rename();
        expect(r.code).toBe(1);
        expect(r.err).toContain("nothing was changed");
      } finally {
        chmodSync(locked, 0o755);
      }
    }
  );

  test("a malformed settings.json stops the run before the database", async () => {
    const d = dotfiles();
    writeFileSync(path.join(d.w.t3, "userdata", "settings.json"), "{ not json");
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(1);
    expect(r.err).toContain("settings.json");
    expect(d.workspaceRoot()).toBe(d.root);
    const doctor = await runIn(d.w, "doctor", "--db", d.w.db);
    expect(doctor.code).toBe(0);
    expect(doctor.err).toContain("Claude memory not checked");
    expect(doctor.err).toContain(
      "✖ Claude memory under the live slug  not checked"
    );
    const doctorJson = await runIn(d.w, "doctor", "--db", d.w.db, "--json");
    expect(
      readJson(DoctorStrandedSchema, doctorJson.out).strandedMemory
    ).toBeNull();
  });

  test("only symlinked source slugs: they are skipped, and that is not a format change", async () => {
    const d = dotfiles();

    for (const home of [d.w.homes.a, d.w.homes.b]) {
      removeAll(d.from(home), d.from(home, "-sub"));
      symlinkSync(path.join(d.w.base, "elsewhere"), d.from(home));
    }

    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err).toContain("is a symlink, so it is not copied");
    expect(r.err).not.toContain("slug format");
  });

  test("the format warning is about the root: sub-only slugs do not hide it", async () => {
    const d = dotfiles();

    for (const home of [d.w.homes.a, d.w.homes.b]) {
      removeAll(d.from(home));
    }

    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err).toContain("the slug format may have changed");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a, "-sub"), "b.jsonl"), "utf-8")
    ).toBe("A sub");
  });

  test("a destination file that is a symlink is a conflict and its target is untouched", async () => {
    const d = dotfiles();
    const target = path.join(d.w.base, "outside.txt");
    writeFileSync(target, "outside");
    mkdirSync(d.dest(d.w.homes.a), { recursive: true });
    symlinkSync(target, path.join(d.dest(d.w.homes.a), "a.jsonl"));
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(readFileSync(target, "utf-8")).toBe("outside");
    expect(r.err).toContain("1 conflict");
  });

  test("a file that appears after the plan, during the prompt, is still copied", async () => {
    const d = dotfiles();
    const late = path.join(d.from(d.w.homes.a), "late.jsonl");

    const layer = ClaudeFiles.layer.pipe(
      Layer.provideMerge(ClaudeHomes.layer(Option.none())),
      Layer.provideMerge(Locations.layer),
      Layer.provideMerge(
        Layer.succeed(
          Output,
          Output.make({
            stdout: () => {},
            stderr: () => {},
            paint: (_, text) => text,
            stdoutColor: false,
            interactive: false,
            readAnswer: Effect.die("no terminal in tests"),
            pickMany: () => Effect.die("no terminal in tests"),
          })
        )
      ),
      Layer.provideMerge(BunServices.layer),
      Layer.provide(
        ConfigProvider.layer(ConfigProvider.fromEnv({ env: d.w.env }))
      )
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const files = yield* ClaudeFiles;

        const plan = yield* files.plan({
          from: absolutePath(d.root),
          to: absolutePath(d.to),
          cwds: [],
        });

        writeFileSync(late, "late");
        yield* files.apply(plan);
      }).pipe(Effect.provide(layer))
    );
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "late.jsonl"), "utf-8")
    ).toBe("late");
  });

  test.each([
    ["the folder", "dev/proj", "work/proj"],
    ["the folder above it", "dev", "work"],
  ])(
    "a link left where %s was moved from does not hide the transcripts",
    async (_, was, is) => {
      const w = makeWorld();
      const from = path.join(w.home, "dev", "proj");
      const to = path.join(w.home, "work", "proj");
      addProject(w, "p1", "proj", from, [
        { cwd: from },
        { cwd: `${from}/sub` },
      ]);
      const projects = path.join(w.homes.a, "projects");
      putFiles(path.join(projects, slug(from)), { "a.jsonl": "root" });
      putFiles(path.join(projects, slug(`${from}/sub`)), { "b.jsonl": "sub" });
      mkdirSync(path.join(from, "sub"), { recursive: true });
      mkdirSync(path.dirname(path.join(w.home, is)), { recursive: true });
      renameSync(path.join(w.home, was), path.join(w.home, is));
      symlinkSync(path.join(w.home, is), path.join(w.home, was));

      const r = await runIn(
        w,
        "rename-root",
        "--project",
        "p1",
        "--to",
        to,
        "--apply",
        "--yes"
      );

      expect(r.code).toBe(0);
      expect(r.err).not.toContain("nothing to copy");
      expect(r.err).not.toContain("slug format");
      expect(
        readFileSync(path.join(projects, slug(to), "a.jsonl"), "utf-8")
      ).toBe("root");
      expect(
        readFileSync(path.join(projects, slug(`${to}/sub`), "b.jsonl"), "utf-8")
      ).toBe("sub");
    }
  );

  test("a root that was always a link says there is nothing to copy", async () => {
    const w = makeWorld();
    const from = path.join(w.home, "proj");
    const to = path.join(w.real, "proj");
    mkdirSync(to);
    symlinkSync(to, from);
    addProject(w, "p1", "proj", from, [{ cwd: from }]);
    putFiles(path.join(w.homes.a, "projects", slug(to)), { "a.jsonl": "x" });
    const r = await runIn(w, "rename-root", "--project", "p1", "--to", to);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "the root keeps the same Claude slug, nothing to copy"
    );
    expect(r.err).not.toContain("slug format");
  });

  test("a symlink to a volume that is not mounted still gives the slug it will have", async () => {
    const w = makeWorld();
    const gone = path.join(w.base, "unmounted", "Dev2");
    symlinkSync(gone, path.join(w.home, "Dev2"));
    const oldRoot = path.join(w.home, "Dev2", "proj");
    const newRoot = path.join(w.home, "Dev2", "proj2");
    addProject(w, "p1", "proj", oldRoot, [{ cwd: oldRoot }]);
    putFiles(path.join(w.homes.a, "projects", slug(path.join(gone, "proj"))), {
      "a.jsonl": "live",
    });
    putFiles(path.join(w.homes.a, "projects", slug(oldRoot)), {
      "b.jsonl": "spelled",
    });

    const r = await runIn(
      w,
      "rename-root",
      "--project",
      "p1",
      "--to",
      newRoot,
      "--apply",
      "--yes"
    );

    expect(r.code).toBe(0);

    const dest = path.join(
      w.homes.a,
      "projects",
      slug(path.join(gone, "proj2"))
    );

    expect(readFileSync(path.join(dest, "a.jsonl"), "utf-8")).toBe("live");
    expect(existsSync(path.join(dest, "b.jsonl"))).toBe(false);
  });

  test("a hard link to the live database is the live database", async () => {
    const d = dotfiles();
    const alias = path.join(d.w.base, "alias.sqlite");
    linkSync(d.w.db, alias);

    const r = await runIn(
      d.w,
      "rename-root",
      "--db",
      alias,
      "--project",
      "p1",
      "--to",
      d.to,
      "--apply",
      "--yes"
    );

    expect(r.code).toBe(0);
    expect(r.err).not.toContain("not copied");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "a.jsonl"), "utf-8")
    ).toBe("A transcript");
  });

  test("settings.json of the wrong shape stops the run", async () => {
    const d = dotfiles();
    writeFileSync(
      path.join(d.w.t3, "userdata", "settings.json"),
      JSON.stringify({ providerInstances: "x" })
    );
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(1);
    expect(r.err).toContain("providerInstances");
    expect(d.workspaceRoot()).toBe(d.root);
  });

  test("a Claude home that does not exist here is named, and the rename still goes on", async () => {
    const d = dotfiles();

    const settings = readJson(
      SettingsSchema,
      readFileSync(path.join(d.w.t3, "userdata", "settings.json"), "utf-8")
    );

    const gone = path.join(d.w.base, "unmounted", ".claude-c");
    writeFileSync(
      path.join(d.w.t3, "userdata", "settings.json"),
      JSON.stringify({
        ...settings,
        providerInstances: {
          ...settings.providerInstances,
          claudeAgent_gone: {
            driver: "claudeAgent",
            config: { homePath: gone },
          },
        },
      })
    );
    const dry = await d.rename();
    expect(dry.code).toBe(0);
    expect(dry.err).toContain(
      `Claude home ${gone} (claudeAgent_gone) does not exist here`
    );
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err.match(/does not exist here/gu)).toHaveLength(1);
    expect(existsSync(gone)).toBe(false);
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "a.jsonl"), "utf-8")
    ).toBe("A transcript");
  });

  test("a relative dangling link behind a symlinked parent resolves from the real parent", async () => {
    const w = makeWorld();
    symlinkSync("../gone", path.join(w.real, "dang"));
    const oldRoot = path.join(w.home, "Developments", "dang", "proj");
    const newRoot = path.join(w.home, "Developments", "dang", "proj2");
    addProject(w, "p1", "proj", oldRoot, [{ cwd: oldRoot }]);
    const gone = path.join(path.dirname(w.real), "gone");
    putFiles(path.join(w.homes.a, "projects", slug(path.join(gone, "proj"))), {
      "a.jsonl": "live",
    });

    const r = await runIn(
      w,
      "rename-root",
      "--project",
      "p1",
      "--to",
      newRoot,
      "--apply",
      "--yes"
    );

    expect(r.code).toBe(0);

    const dest = path.join(
      w.homes.a,
      "projects",
      slug(path.join(gone, "proj2"))
    );

    expect(readFileSync(path.join(dest, "a.jsonl"), "utf-8")).toBe("live");
  });

  test("temp files: a file named like one is left alone, and none is left behind", async () => {
    const d = dotfiles();
    putFiles(d.dest(d.w.homes.a), { ".a.jsonl.devbox-migrate.tmp": "keep" });
    putFiles(d.from(d.w.homes.a), {
      "left-over.devbox-migrate.tmp": "from an interrupted copy",
    });
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);

    const temps = Object.keys(snapshot(d.dest(d.w.homes.a))).filter((p) =>
      p.endsWith(".devbox-migrate.tmp")
    );

    expect(temps).toEqual([".a.jsonl.devbox-migrate.tmp"]);
    expect(
      readFileSync(
        path.join(d.dest(d.w.homes.a), ".a.jsonl.devbox-migrate.tmp"),
        "utf-8"
      )
    ).toBe("keep");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "a.jsonl"), "utf-8")
    ).toBe("A transcript");
  });

  test("a rerun after a partial copy converges", async () => {
    const d = dotfiles();
    putFiles(d.dest(d.w.homes.a), { "a.jsonl": "A transcript" });
    writeFileSync(
      path.join(d.dest(d.w.homes.a), ".memory-half.devbox-migrate.tmp"),
      "A inde"
    );
    const r = await d.rename("--apply", "--yes");
    expect(r.code).toBe(0);
    expect(r.err).toContain("0 conflicts");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "memory/MEMORY.md"), "utf-8")
    ).toBe("A index");
    expect(
      readFileSync(path.join(d.dest(d.w.homes.a), "s1/sub/deep.jsonl"), "utf-8")
    ).toBe("A deep");
  });

  test.skipIf(process.getuid?.() === 0)(
    "a failed copy leaves the database untouched",
    async () => {
      const d = dotfiles();
      const projects = path.join(d.w.homes.a, "projects");
      chmodSync(projects, 0o555);

      try {
        const r = await d.rename("--apply", "--yes");
        expect(r.code).toBe(1);
        expect(r.err).toContain("Error: copying Claude files failed");
        expect(r.err).toContain("the database was not touched");
        expect(d.workspaceRoot()).toBe(d.root);
        const backupDir = d.w.env.T3_BACKUP_DIR;

        if (backupDir === undefined) {
          throw new Error("the world names no backup folder");
        }

        expect(existsSync(backupDir)).toBe(false);
      } finally {
        chmodSync(projects, 0o755);
      }

      const retry = await d.rename("--apply", "--yes");
      expect(retry.code).toBe(0);
      expect(d.workspaceRoot()).toBe(d.to);
    }
  );
});

const session = () => {
  const w = makeWorld();
  const from = path.join(w.home, "one");
  const to = path.join(w.home, "two");
  addProject(w, "p1", "proj", from, [{ cwd: from }]);

  const plan = async (root: string, ...extra: readonly string[]) =>
    await runIn(w, "rename-root", "--project", "p1", "--to", root, ...extra);

  const rename = async (root: string) => await plan(root, "--apply", "--yes");

  const transcript = (root: string) =>
    path.join(w.homes.a, "projects", slug(root), "s1.jsonl");

  const says = (root: string, ...lines: readonly string[]) => {
    putFiles(path.dirname(transcript(root)), {
      "s1.jsonl": lines.map((line) => `${line}\n`).join(""),
    });
  };

  const read = (root: string) => readFileSync(transcript(root), "utf-8");

  return { w, from, to, plan, rename, transcript, says, read };
};

describe("a transcript that is in both folders", () => {
  test("goes back with the turns it got after the rename", async () => {
    const s = session();
    s.says(s.from, "turn 1");
    const there = await s.rename(s.to);
    s.says(s.to, "turn 1", "turn 2");
    utimesSync(s.transcript(s.to), OLD, OLD);
    const back = await s.rename(s.from);

    expect([there.code, back.code]).toEqual([0, 0]);
    expect(rootIn(s.w)).toBe(s.from);
    expect(s.read(s.from)).toBe("turn 1\nturn 2\n");
    expect(lstatSync(s.transcript(s.from)).mtimeMs).toBe(OLD.getTime());
    expect(s.read(s.to)).toBe("turn 1\nturn 2\n");
    expect(back.err).not.toContain("already existed");
  });

  test("keeps the turns only the new folder has", async () => {
    const s = session();
    s.says(s.from, "turn 1");
    s.says(s.to, "turn 1", "turn 2");
    const r = await s.rename(s.to);

    expect(r.code).toBe(0);
    expect(s.read(s.to)).toBe("turn 1\nturn 2\n");
    expect(r.err).not.toContain("already existed");
  });

  test.each([
    [
      "a turn of its own",
      ["turn 1", "turn 2 here"],
      ["turn 1", "turn 2 there"],
    ],
    ["a last turn that only starts the same", ["turn 1"], ["turn 10"]],
  ])(
    "stops the rename and names the thread when each has %s",
    async (_, here, there) => {
      const s = session();
      s.says(s.from, ...here);
      s.says(s.to, ...there);
      const db = new Database(s.w.db, { strict: true });
      db.run(
        `INSERT INTO orchestration_v2_projection_threads (thread_id, project_id, title, payload_json) VALUES ('t1', 'p1', 'Fix the build', '{}')`
      );
      db.run(
        `CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id TEXT PRIMARY KEY, thread_id TEXT, payload_json TEXT NOT NULL)`
      );
      db.run(
        `INSERT INTO orchestration_v2_projection_provider_threads VALUES ('pt1', 't1', '{"nativeThreadRef":{"nativeId":"s1"}}')`
      );
      db.close();
      const kept = [s.read(s.from), s.read(s.to)];
      const r = await s.rename(s.to);

      expect(r.code).toBe(1);
      expect(r.err).not.toContain("Success");
      expect(r.err).toContain("Fix the build");
      expect(r.err).toContain(s.transcript(s.from));
      expect(r.err).toContain(s.transcript(s.to));
      expect(rootIn(s.w)).toBe(s.from);
      expect([s.read(s.from), s.read(s.to)]).toEqual(kept);

      renameSync(s.transcript(s.to), path.join(s.w.base, "set-aside.jsonl"));
      const again = await s.rename(s.to);

      expect(again.code).toBe(0);
      expect(rootIn(s.w)).toBe(s.to);
      expect(s.read(s.to)).toBe(s.read(s.from));
    }
  );

  test("is told of by a dry run, and stops the rename also when T3 Code has no title for it", async () => {
    const s = session();
    s.says(s.from, "turn 1", "turn 2 here");
    s.says(s.to, "turn 1", "turn 2 there");
    const dry = await s.plan(s.to);
    const r = await s.rename(s.to);

    expect(dry.code).toBe(0);
    expect(dry.err).toContain("1 transcript went on in both folders");
    expect(r.code).toBe(1);
    expect(r.err).toContain(s.transcript(s.to));
    expect(rootIn(s.w)).toBe(s.from);
  });
});

test("each folder with turns the new one lacks is named, also when two of them lead to it", async () => {
  const w = makeWorld();

  const [spelled, before, to] = ["a/one", "b/one", "two"].map((at) =>
    path.join(w.home, at)
  );

  if (spelled === undefined || before === undefined || to === undefined) {
    throw new Error("three folders make this world");
  }

  mkdirSync(path.dirname(before), { recursive: true });
  mkdirSync(to);
  symlinkSync(path.dirname(before), path.dirname(spelled));
  symlinkSync(to, before);
  addProject(w, "p1", "proj", spelled, [{ cwd: spelled }]);

  const transcripts = [spelled, before, to].map((root) => {
    const folder = path.join(w.homes.a, "projects", slug(root));
    putFiles(folder, { "s1.jsonl": `only in ${root}\n` });

    return path.join(folder, "s1.jsonl");
  });

  const r = await runIn(
    w,
    "rename-root",
    "--project",
    "p1",
    "--to",
    to,
    "--apply",
    "--yes"
  );

  expect(r.code).toBe(1);
  expect(r.err).toContain("2 transcripts went on in both folders, so");

  for (const transcript of transcripts) {
    expect(r.err.slice(r.err.indexOf("Error:"))).toContain(transcript);
  }
});

test("a memory file cut shorter since the last rename is not taken for the longer one", async () => {
  const s = session();

  const memory = (root: string) =>
    path.join(path.dirname(s.transcript(root)), "memory/MEMORY.md");

  putFiles(path.dirname(memory(s.from)), { "MEMORY.md": "keep\nforget\n" });
  await s.rename(s.to);
  writeFileSync(memory(s.to), "keep\n");
  const back = await s.rename(s.from);

  expect(back.code).toBe(0);
  expect(readFileSync(memory(s.from), "utf-8")).toBe("keep\nforget\n");
  expect(back.err).toContain("1 file already existed with other content");
  expect(back.err.lastIndexOf(memory(s.from))).toBeGreaterThan(
    back.err.indexOf("> Success!")
  );
});

test("a memory file cut shorter in the folder the project goes back to stays cut", async () => {
  const s = session();

  const memory = (root: string) =>
    path.join(path.dirname(s.transcript(root)), "memory/MEMORY.md");

  putFiles(path.dirname(memory(s.from)), { "MEMORY.md": "keep\nforget\n" });
  await s.rename(s.to);
  writeFileSync(memory(s.from), "keep\n");
  const later = new Date(statSync(memory(s.to)).mtimeMs + 1000);
  utimesSync(memory(s.from), later, later);
  const back = await s.rename(s.from);

  expect(back.code).toBe(0);
  expect(readFileSync(memory(s.from), "utf-8")).toBe("keep\n");
  expect(back.err).toContain("1 file already existed with other content");
});

const stranded = () => {
  const w = makeWorld();
  const spelled = path.join(w.home, "Developments", "proj");
  const real = path.join(w.real, "proj");
  addProject(w, "p1", "proj", spelled, [
    { cwd: spelled },
    { cwd: `${spelled}/sub` },
  ]);
  addProject(w, "p2", "plain", path.join(w.home, "plain"), [
    { cwd: path.join(w.home, "plain") },
  ]);
  putFiles(path.join(w.homes.a, "projects", slug(path.join(w.home, "plain"))), {
    "memory/m.md": "m",
  });
  addProject(w, "p3", "gone", path.join(w.home, "Developments", "gone"));
  const db = new Database(w.db, { strict: true });
  db.run(
    "UPDATE projection_projects SET deleted_at = 'x' WHERE project_id = 'p3'"
  );
  db.close();
  putFiles(
    path.join(
      w.homes.a,
      "projects",
      slug(path.join(w.home, "Developments", "gone"))
    ),
    {
      "memory/g.md": "g",
    }
  );
  putFiles(path.join(w.homes.a, "projects", slug(spelled)), {
    "memory/MEMORY.md": "i",
    "memory/one.md": "1",
    "memory/two.md": "2",
    "memory/notes.txt": "not markdown",
  });
  putFiles(path.join(w.homes.a, "projects", slug(real)), {
    "memory/MEMORY.md": "i",
  });
  putFiles(path.join(w.homes.a, "projects", slug(`${spelled}/sub`)), {
    "memory/sub.md": "s",
  });
  addProject(w, "p4", "sibling", path.join(w.home, "elsewhere"), [
    { cwd: `${spelled}c/x` },
  ]);
  putFiles(path.join(w.homes.a, "projects", slug(`${spelled}c/x`)), {
    "memory/z.md": "z",
  });
  putFiles(path.join(w.homes.a, "projects", "-tmp-scratch-1234"), {
    "memory/s.md": "s",
  });
  putFiles(path.join(w.homes.b, "projects", "-unrelated"), {
    "memory/u.md": "u",
  });

  return { w, spelled, real };
};

describe("doctor reports memory stranded by a symlink spelling", () => {
  test("--json lists, per home, the files missing from the live slug", async () => {
    const { w, spelled, real } = stranded();
    const r = await runIn(w, "doctor", "--db", w.db, "--json");
    expect(r.code).toBe(0);
    const report = readJson(DoctorStrandedSchema, r.out);
    expect(report.strandedMemory).toEqual([
      {
        project: "proj",
        projectId: "p1",
        home: w.homes.a,
        cwd: spelled,
        unresolvedSlug: slug(spelled),
        liveSlug: slug(real),
        files: 3,
        missing: 2,
        liveFiles: 1,
      },
      {
        project: "proj",
        projectId: "p1",
        home: w.homes.a,
        cwd: `${spelled}/sub`,
        unresolvedSlug: slug(`${spelled}/sub`),
        liveSlug: slug(`${real}/sub`),
        files: 1,
        missing: 1,
        liveFiles: 0,
      },
    ]);
  });

  test("the report says not to delete, and finds nothing on a clean machine", async () => {
    const { w } = stranded();
    const r = await runIn(w, "doctor", "--db", w.db);
    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "✖ Claude memory under the live slug  3 files only under a symlink spelling"
    );
    expect(r.err).toContain("Delete none of them");
    const clean = makeWorld();
    const ok = await runIn(clean, "doctor", "--db", clean.db, "--json");
    expect(readJson(DoctorStrandedSchema, ok.out).strandedMemory).toEqual([]);
  });

  test("a cwd with a trailing slash is the same path", async () => {
    const { w, spelled } = stranded();
    const db = new Database(w.db, { strict: true });
    db.query(
      "INSERT INTO orchestration_v2_projection_provider_sessions (provider_session_id, thread_id, payload_json, driver) VALUES ('slash', 't', ?, 'claudeAgent')"
    ).run(JSON.stringify({ cwd: `${spelled}/deep/` }));
    db.close();
    putFiles(path.join(w.homes.a, "projects", slug(`${spelled}/deep`)), {
      "memory/d.md": "d",
    });

    const doctorJson = await runIn(w, "doctor", "--db", w.db, "--json");
    const found = readJson(DoctorStrandedSchema, doctorJson.out).strandedMemory;

    expect(found?.map((m) => m.cwd)).toContain(`${spelled}/deep`);
  });

  test("a session with a non-text cwd does not crash the report", async () => {
    const { w } = stranded();
    const db = new Database(w.db, { strict: true });
    db.query(
      "INSERT INTO orchestration_v2_projection_provider_sessions (provider_session_id, thread_id, payload_json, driver) VALUES ('odd', 't', '{\"cwd\":123}', 'claudeAgent')"
    ).run();
    db.close();
    const r = await runIn(w, "doctor", "--db", w.db, "--json");
    expect(r.code).toBe(0);
  });

  test("writes nothing", async () => {
    const { w } = stranded();
    const before = snapshot(w.base);
    const textRun = await runIn(w, "doctor", "--db", w.db);
    expect(textRun.code).toBe(0);
    const jsonRun = await runIn(w, "doctor", "--db", w.db, "--json");
    expect(jsonRun.code).toBe(0);
    expect(snapshot(w.base)).toEqual(before);
    expect(existsSync(path.join(w.base, "backups"))).toBe(false);
  });
});

describe("Claude homes", () => {
  test("--claude-home is where instances without a homePath live", async () => {
    const d = dotfiles();
    const custom = path.join(d.w.base, "custom-claude");
    putFiles(path.join(custom, "projects", slug(d.root)), {
      "c.jsonl": "custom",
    });
    const r = await d.rename("--claude-home", custom, "--apply", "--yes");
    expect(r.code).toBe(0);
    expect(readFileSync(path.join(d.dest(custom), "c.jsonl"), "utf-8")).toBe(
      "custom"
    );
  });

  test("doctor warns when CLAUDE_CONFIG_DIR differs from the home it reads", async () => {
    const w = makeWorld();
    const elsewhere = path.join(w.base, "elsewhere");
    const env = { ...w.env, CLAUDE_CONFIG_DIR: elsewhere };
    const warned = await migrate(env, "doctor", "--db", w.db);
    expect(warned.code).toBe(0);
    expect(warned.err).toContain(
      `WARN! CLAUDE_CONFIG_DIR is ${elsewhere} here`
    );

    const matched = await migrate(
      env,
      "doctor",
      "--db",
      w.db,
      "--claude-home",
      elsewhere
    );

    expect(matched.err).not.toContain("CLAUDE_CONFIG_DIR");
    const plain = await migrate(w.env, "doctor", "--db", w.db);
    expect(plain.err).not.toContain("CLAUDE_CONFIG_DIR");
  });
});
