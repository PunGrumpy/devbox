import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { manifestWanting } from "./support/manifest.ts";

const ROOT = path.join(import.meta.dir, "..", "..", "..");
const INSTALL = path.join(ROOT, "install.sh");
const base = mkdtempSync(path.join(tmpdir(), "devbox-install-"));

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "a",
  GIT_AUTHOR_EMAIL: "a@example.com",
  GIT_COMMITTER_NAME: "a",
  GIT_COMMITTER_EMAIL: "a@example.com",
  GIT_TERMINAL_PROMPT: "0",
};

const git = (dir: string, ...args: readonly string[]) => {
  const ran = Bun.spawnSync(["git", "-C", dir, ...args], {
    env: { PATH: process.env.PATH ?? "", ...GIT_ENV },
    stdout: "pipe",
    stderr: "pipe",
  });

  if (ran.exitCode !== 0) {
    throw new Error(ran.stderr.toString());
  }

  return ran.stdout.toString().trim();
};

const put = (file: string, text: string, mode = 0o644) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  chmodSync(file, mode);
};

const commit = (repo: string, note: string, wants = Bun.version) => {
  put(path.join(repo, "note"), note);
  put(path.join(repo, "packages/cli/src/cli.ts"), "");
  put(path.join(repo, "packages/cli/package.json"), manifestWanting(wants));
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", note);
};

let made = 0;

const box = (name = "home") => {
  made += 1;
  const at = path.join(base, String(made));
  const home = path.join(at, name);
  const repo = path.join(at, "origin");
  const log = path.join(at, "calls");
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  commit(repo, "one");

  const bun = (install = "exit 0") => {
    put(
      path.join(home, ".bun/bin/bun"),
      [
        "#!/bin/sh",
        'while [ "$1" = --no-env-file ] || [ "$1" = --config=/dev/null ]; do shift; done',
        `if [ "$1" = -e ]; then exec '${process.execPath}' "$@"; fi`,
        `if [ "$1" = --version ]; then echo ${Bun.version}; exit; fi`,
        `if [ "$1" = install ]; then echo "$*" >>'${log}'; ${install}; fi`,
        "if [ -t 0 ]; then from=terminal; else from=$(cat); fi",
        "shift",
        `echo "devbox $* <$from\${DEVBOX_ASK:+ asking of $DEVBOX_ASK}" >>'${log}'`,
        "",
      ].join("\n"),
      0o755
    );
  };

  bun();

  const env = {
    PATH: process.env.PATH ?? "",
    HOME: home,
    DEVBOX_REPO: repo,
    ...GIT_ENV,
  };

  const calls = () =>
    existsSync(log) ? readFileSync(log, "utf-8").trim().split("\n") : [];

  const run = (more: Record<string, string> = {}) => {
    const ran = Bun.spawnSync(["/bin/sh", INSTALL, "up", "--apps", "rex"], {
      env: { ...env, ...more },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });

    return { code: ran.exitCode, err: ran.stderr.toString() };
  };

  return {
    at,
    bun,
    calls,
    env,
    home,
    repo,
    run,
    dir: path.join(home, ".devbox"),
    command: path.join(home, ".local/bin/devbox"),
  };
};

const RAN = "devbox up --apps rex <";

const DONE = { code: 0, err: "" };

const HOMES = ["home", "my home", "o'brien"] as const;

const twiceIn = (name: string) => {
  const b = box(name);
  const first = b.run();
  commit(b.repo, "two");
  const second = b.run();
  const ran = Bun.spawnSync([b.command, "machines"], { stdin: "ignore" });

  return {
    first,
    second,
    code: ran.exitCode,
    said: b.calls().at(-1),
    note: readFileSync(path.join(b.dir, "note"), "utf-8"),
    left: readdirSync(b.home).toSorted(),
  };
};

const linkedHome = () => {
  const b = box();
  const link = path.join(b.at, "link");
  symlinkSync(b.home, link);

  return [b.run({ HOME: link }), b.run({ HOME: link })];
};

const failedDownload = () => {
  const b = box();
  const failed = b.run({ DEVBOX_REPO: `${b.repo}-gone` });
  const left = readdirSync(b.home);
  const next = b.run();

  return { failed, left, next, said: b.calls().at(-1) };
};

const editedCheckout = () => {
  const b = box();
  b.run();
  writeFileSync(path.join(b.dir, "note"), "mine");
  git(b.repo, "commit", "-q", "--amend", "-m", "another past");
  commit(b.repo, "two");
  const r = b.run();

  return {
    ...r,
    stays: `could not update ${b.dir}, so it stays on ${git(b.dir, "rev-parse", "--short", "HEAD")}`,
    note: readFileSync(path.join(b.dir, "note"), "utf-8"),
    said: b.calls().at(-1),
  };
};

const otherRepo = () => {
  const b = box();
  b.run();
  const other = path.join(b.at, "other");
  cpSync(b.repo, other, { recursive: true });

  return b.run({ DEVBOX_REPO: other });
};

const notDevbox = () => {
  const b = box();
  put(path.join(b.dir, "letter"), "mine");

  return { ...b.run(), left: readdirSync(b.dir) };
};

const halfClone = () => {
  const b = box();
  mkdirSync(b.dir);
  git(b.dir, "init", "-q");

  return b.run();
};

const linkedFolder = () => {
  const b = box();
  const volume = path.join(b.at, "volume");
  mkdirSync(volume);
  symlinkSync(volume, b.dir);

  return { ...b.run(), filled: existsSync(path.join(volume, ".git")) };
};

const lostExecuteBit = () => {
  const b = box();
  b.run();
  chmodSync(b.command, 0o644);
  b.run();

  return (statSync(b.command).mode & 0o111) === 0o111;
};

const failedDependencies = () => {
  const b = box();
  b.bun("exit 1");
  const failed = b.run();
  const ran = b.calls().filter((call) => call.startsWith("devbox"));
  b.bun();

  return { failed, ran, next: b.run(), said: b.calls().at(-1) };
};

const oldBun = () => {
  const b = box();
  commit(b.repo, "newer", "99.0.0");

  return { ...b.run(), calls: b.calls() };
};

const oldBunSetUp = () => {
  const b = box();
  b.run();
  const before = git(b.dir, "rev-parse", "HEAD");
  commit(b.repo, "newer", "99.0.0");
  const calls = b.calls().length;
  const refused = b.run();
  const ranNothing = b.calls().length === calls;
  const same = git(b.dir, "rev-parse", "HEAD") === before;
  commit(b.repo, "older again");

  return { refused, ranNothing, same, next: b.run() };
};

const inAProject = () => {
  const b = box();
  const project = path.join(b.at, "project");
  put(path.join(project, ".env"), "T3_HOME=/theirs\n");
  put(path.join(project, "bunfig.toml"), 'preload = ["./theirs.ts"]\n');
  put(path.join(project, "theirs.ts"), 'console.log("theirs ran");\n');
  put(
    path.join(b.repo, "packages/cli/src/cli.ts"),
    'console.log(process.env.T3_HOME ?? "not theirs");\n'
  );
  git(b.repo, "commit", "-qam", "two");
  put(
    path.join(b.home, ".bun/bin/bun"),
    `#!/bin/sh\n[ "$1" = install ] || exec '${process.execPath}' "$@"\n`,
    0o755
  );

  return [["/bin/sh", INSTALL], [b.command]].map((command) =>
    Bun.spawnSync(command, {
      cwd: project,
      env: b.env,
      stdin: "ignore",
    }).stdout.toString()
  );
};

const CUTS = 24;

const cutShort = () => {
  const b = box();
  const script = readFileSync(INSTALL, "utf-8").trimEnd();

  for (let i = 1; i <= CUTS; i += 1) {
    const cut = script.slice(0, Math.floor((script.length * i) / (CUTS + 1)));

    Bun.spawnSync(["/bin/sh", "-s", "--", "up"], {
      env: b.env,
      stdin: Buffer.from(cut),
      stdout: "ignore",
      stderr: "ignore",
    });
  }

  return { left: readdirSync(b.home), calls: b.calls() };
};

const scenes = () => ({
  twice: new Map(HOMES.map((name) => [name, twiceIn(name)])),
  linkedHome: linkedHome(),
  failedDownload: failedDownload(),
  editedCheckout: editedCheckout(),
  otherRepo: otherRepo(),
  notDevbox: notDevbox(),
  halfClone: halfClone(),
  linkedFolder: linkedFolder(),
  lostExecuteBit: lostExecuteBit(),
  failedDependencies: failedDependencies(),
  oldBun: oldBun(),
  oldBunSetUp: oldBunSetUp(),
  cutShort: cutShort(),
  inAProject: inAProject(),
});

describe("install.sh run again", () => {
  let on: ReturnType<typeof scenes>;

  beforeAll(() => {
    on = scenes();
  }, 60_000);

  test.each([...HOMES])(
    "in a home named %p, twice, it leaves one devbox that runs",
    (name) => {
      expect(on.twice.get(name)).toEqual({
        first: DONE,
        second: DONE,
        code: 0,
        said: "devbox machines <",
        note: "two",
        left: [".bun", ".devbox", ".local"],
      });
    }
  );

  test("in a home that is a link", () => {
    expect(on.linkedHome).toEqual([DONE, DONE]);
  });

  test("a download that fails leaves nothing behind, and the next run downloads it", () => {
    const { failed, left, next, said } = on.failedDownload;
    expect(failed.code).toBe(1);
    expect(failed.err).toContain("could not download devbox");
    expect(left).toEqual([".bun"]);
    expect(next.code).toBe(0);
    expect(said).toBe(RAN);
  });

  test("local edits and a remote that went another way stay as they are, and devbox still runs", () => {
    const r = on.editedCheckout;
    expect(r.code).toBe(0);
    expect(r.err).toContain(r.stays);
    expect(r.note).toBe("mine");
    expect(r.said).toBe(RAN);
  });

  test("a DEVBOX_REPO the checkout does not come from is not ignored in silence", () => {
    expect(on.otherRepo.code).toBe(0);
    expect(on.otherRepo.err).toContain(
      "came from another repository than DEVBOX_REPO"
    );
  });

  test("a directory that is not devbox is left alone", () => {
    const r = on.notDevbox;
    expect(r.code).toBe(1);
    expect(r.err).toContain("holds something that is not devbox");
    expect(r.left).toEqual(["letter"]);
  });

  test("a clone an older installer left half done says what to do", () => {
    expect(on.halfClone.code).toBe(1);
    expect(on.halfClone.err).toContain(
      "is not a whole copy of devbox. Move it away"
    );
  });

  test("an empty directory linked to is filled", () => {
    expect(on.linkedFolder.code).toBe(0);
    expect(on.linkedFolder.filled).toBe(true);
  });

  test("a command left without its execute bit is written again", () => {
    expect(on.lostExecuteBit).toBe(true);
  });

  test("dependencies that do not install stop it, and the next run installs them", () => {
    const { failed, next, ran, said } = on.failedDependencies;
    expect(failed.code).toBe(1);
    expect(failed.err).toContain(
      "dependencies did not install. Run this again"
    );
    expect(ran).toEqual([]);
    expect(next.code).toBe(0);
    expect(said).toBe(RAN);
  });

  test("a Bun older than devbox needs is named with how to update it", () => {
    const r = on.oldBun;
    expect(r.code).toBe(1);
    expect(r.err).toContain("devbox needs Bun >=99.0.0");
    expect(r.err).toContain("Run `bun upgrade`, then this again");
    expect(r.calls).toEqual([]);
  });

  test("on a machine that is set up, a Bun too old for the new code leaves the old code there", () => {
    const { next, ranNothing, refused, same } = on.oldBunSetUp;
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("devbox needs Bun >=99.0.0");
    expect({ ranNothing, same }).toEqual({ ranNothing: true, same: true });
    expect(next).toEqual(DONE);
  });

  test("in a project's folder, devbox takes no settings and runs no code from it", () => {
    expect(on.inAProject).toEqual(["not theirs\n", "not theirs\n"]);
  });

  test("a download of the script cut short anywhere changes nothing", () => {
    expect(on.cutShort).toEqual({ left: [".bun"], calls: [] });
  });
});

const paste = async (setUp: boolean) => {
  const b = box();

  if (setUp) {
    put(path.join(b.home, ".config/devbox/machine.json"), "{}");
  }

  const ran = Bun.spawn(
    ["/bin/sh", "-c", `cat '${INSTALL}' | sh -s -- up --apps rex`],
    { env: b.env, terminal: { cols: 80, rows: 24 } }
  );

  return { code: await ran.exited, said: b.calls().at(-1) };
};

const overSsh = () => {
  const b = box();
  put(path.join(b.home, ".config/devbox/machine.json"), "{}");

  return { code: b.run().code, said: b.calls().at(-1) };
};

const pastes = async () => ({
  setUp: await paste(true),
  fresh: await paste(false),
  ssh: overSsh(),
});

describe("the line a hub shows, pasted into a terminal", () => {
  let on: Awaited<ReturnType<typeof pastes>>;

  beforeAll(async () => {
    on = await pastes();
  }, 60_000);

  test("on a machine that is set up, devbox up can ask there", () => {
    expect(on.setUp).toEqual({ code: 0, said: `${RAN}terminal` });
  });

  test("on a fresh machine it can ask there too, about root alone", () => {
    expect(on.fresh).toEqual({
      code: 0,
      said: `${RAN}terminal asking of root`,
    });
  });

  test("over ssh with no terminal it has none either", () => {
    expect(on.ssh).toEqual({ code: 0, said: RAN });
  });
});
