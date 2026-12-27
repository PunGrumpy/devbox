import { beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.join(import.meta.dir, "..", "..", "..", "daemon.sh");
const HUB = ["--hub", "https://hub.example.com"] as const;
const CODE = "made-up-join-code-0123456789";
const ASSET = "devboxd-linux-x64";

const PLACES = /\/usr\/local\/bin|\/run\/systemd|\/var\/lib\/devbox|\/proc\//gu;

const TOOLS = [
  "cat",
  "cp",
  "chmod",
  "dirname",
  "grep",
  "mkdir",
  "mktemp",
  "readlink",
  "rm",
];

const devboxdOf = (version: string) =>
  `#!/bin/sh\npwd >>"$ROOT/folders"\n[ "$1" != --version ] || { echo ${version}; exit 0; }\necho "${version} $*" >>"$ROOT/enrolls"\n`;

const machine = () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "devboxd-install-"))
  );

  const at = (...parts: readonly string[]) => path.join(root, ...parts);
  const calls = at("calls");
  const binary = at("usr/local/bin/devboxd");

  for (const dir of ["bin", "web", "run/systemd/system", "tmp", "proc/7"]) {
    mkdirSync(at(dir), { recursive: true });
  }

  const stub = (name: string, body: string) => {
    rmSync(at("bin", name), { force: true });
    writeFileSync(at("bin", name), `#!/bin/sh\n${body}\n`);
    chmodSync(at("bin", name), 0o755);
  };

  for (const tool of TOOLS) {
    symlinkSync(Bun.which(tool) ?? tool, at("bin", tool));
  }

  stub("id", "echo 0");
  stub("uname", `[ "$1" = -s ] && echo Linux || echo x86_64`);
  stub("chown", ":");
  stub("sha256sum", `[ $# = 0 ] || exit 2\n${Bun.which("sha256sum")}`);
  stub("mv", `echo mv >>"$ROOT/calls"\n${Bun.which("mv")} "$@"`);
  stub(
    "curl",
    `while [ "$1" != -o ]; do shift; done\ncp "$ROOT/web/\${3##*/}" "$2"`
  );
  stub(
    "systemctl",
    [
      `echo "systemctl $1" >>"$ROOT/calls"`,
      `case $1 in`,
      `  is-active) [ -e "$ROOT/proc/7/exe" ] || [ -L "$ROOT/proc/7/exe" ] ;;`,
      `  show) echo 7 ;;`,
      `  restart) rm "$ROOT/proc/7/exe"; ln -s "$(readlink -f "$ROOT/usr/local/bin/devboxd")" "$ROOT/proc/7/exe" ;;`,
      `esac`,
    ].join("\n")
  );
  symlinkSync(Bun.which("ln") ?? "ln", at("bin", "ln"));

  const script = readFileSync(SCRIPT, "utf-8").replaceAll(
    PLACES,
    (place) => `${root}${place}`
  );

  writeFileSync(at("daemon.sh"), script);

  const release = (text: string, sum = text) => {
    writeFileSync(at("web", ASSET), text);
    writeFileSync(
      at("web", "SHA256SUMS"),
      `${createHash("sha256").update(sum).digest("hex")}  ${ASSET}\n`
    );
  };

  release(devboxdOf("v2"));

  return {
    at,
    binary,
    release,
    stub,
    script,
    installs: (text: string) => {
      mkdirSync(path.dirname(binary), { recursive: true });
      writeFileSync(binary, text, { mode: 0o755 });
    },
    runsOn: (file: string) => {
      symlinkSync(file, at("proc/7/exe"));
    },
    calls: () =>
      existsSync(calls) ? readFileSync(calls, "utf-8").trim().split("\n") : [],
    enrolls: () =>
      existsSync(at("enrolls")) ? readFileSync(at("enrolls"), "utf-8") : "",
    folders: () => readFileSync(at("folders"), "utf-8").trim().split("\n"),
    left: () => [
      ...readdirSync(at("tmp")),
      ...(existsSync(path.dirname(binary))
        ? readdirSync(path.dirname(binary))
        : []),
    ],
    run: (
      args: readonly string[] = HUB,
      { code = CODE, text }: { code?: string; text?: string } = {}
    ) => {
      const ran = Bun.spawnSync(["/bin/sh", "-s", "--", ...args], {
        cwd: root,
        stdin: Buffer.from(text ?? script),
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ROOT: root,
          PATH: at("bin"),
          TMPDIR: at("tmp"),
          DEVBOX_JOIN: code,
        },
      });

      return { code: ran.exitCode, err: ran.stderr.toString() };
    },
  };
};

type Machine = ReturnType<typeof machine>;

const SPOILED = {
  "does not match its sum": (m) => {
    m.release(devboxdOf("v2"), "another build");
  },
  "cannot download": (m) => {
    m.stub("curl", "exit 22");
  },
  "does not run on this machine": (m) => {
    m.release("#!/bin/sh\nexit 1\n");
  },
  "nothing was installed": (m) => {
    m.stub("cp", `[ "\${2%.new.*}" = "$2" ] || exit 1\ncat "$1" >"$2"`);
  },
} satisfies Readonly<Record<string, (m: Machine) => void>>;

const REFUSED = [
  { args: [], code: CODE, says: "name the hub" },
  { args: HUB, code: "", says: "no code came in DEVBOX_JOIN" },
  { args: [...HUB, "--join", CODE], code: "", says: "not --join" },
  { args: [...HUB, "--binary"], code: CODE, says: "--binary needs a value" },
] as const;

const ownBuild = () => {
  const m = machine();
  writeFileSync(m.at("mine"), devboxdOf("v3"));
  const { code } = m.run([...HUB, "--binary", "mine"]);

  return { code, enrolls: m.enrolls(), folders: m.folders() };
};

const fresh = () => {
  const m = machine();
  const ran = m.run([...HUB, "--name", "edge 7"]);

  return { m, ran };
};

const spoiled = () =>
  Object.entries(SPOILED).map(([says, spoil]) => {
    const m = machine();
    m.installs(devboxdOf("v1"));
    m.runsOn(m.binary);
    spoil(m);
    const { code, err } = m.run();

    return {
      code,
      says: err.includes(says) ? says : err,
      binary: readFileSync(m.binary, "utf-8"),
      calls: m.calls(),
      enrolls: m.enrolls(),
      left: m.left(),
    };
  });

const refused = () =>
  REFUSED.map(({ args, code, says }) => {
    const m = machine();
    const ran = m.run(args, { code });

    return {
      code: ran.code,
      says: ran.err.includes(says) ? says : ran.err,
      told: ran.err.includes(CODE),
      left: m.left(),
    };
  });

const updated = () => {
  const m = machine();
  m.installs(devboxdOf("v1"));
  m.runsOn(m.at("usr/local/bin/devboxd (deleted)"));
  mkdirSync(m.at("var/lib/devbox"), { recursive: true });
  writeFileSync(m.at("var/lib/devbox/hub-join"), "made-up-join-token");
  const ran = m.run(HUB, { code: "" });

  return { m, ran };
};

const linked = () => {
  const m = machine();
  mkdirSync(m.at("usr"), { recursive: true });
  mkdirSync(m.at("var/usrlocal"), { recursive: true });
  symlinkSync(m.at("var/usrlocal"), m.at("usr/local"));
  m.installs(devboxdOf("v2"));
  m.runsOn(m.at("var/usrlocal/bin/devboxd"));
  const { code } = m.run();

  return { code, calls: m.calls() };
};

const stoppedBeforeRestart = () => {
  const m = machine();
  m.installs(devboxdOf("v2"));
  m.runsOn(m.at("usr/local/bin/devboxd (deleted)"));
  const codes = [m.run().code];
  const first = m.calls();
  codes.push(m.run().code);

  return { codes, first, all: m.calls() };
};

const killedBefore = () => {
  const m = machine();
  m.installs(devboxdOf("v1"));
  writeFileSync(`${m.binary}.new.99999999`, "half a build");
  const { code } = m.run();

  return { code, left: m.left() };
};

const signalled = () =>
  ["HUP", "INT", "TERM"].map((signal) => {
    const m = machine();
    m.stub("curl", `kill -${signal} $PPID`);
    const { code } = m.run();

    return { signal, code, left: m.left() };
  });

const cutShort = () => {
  const m = machine();
  const lines = m.script.split("\n");

  for (let kept = 1; kept < lines.length - 2; kept += 7) {
    m.run(HUB, { text: lines.slice(0, kept).join("\n") });
  }

  return { calls: m.calls(), left: m.left() };
};

const runs = () => ({
  cutShort: cutShort(),
  fresh: fresh(),
  killedBefore: killedBefore(),
  linked: linked(),
  ownBuild: ownBuild(),
  refused: refused(),
  signalled: signalled(),
  spoiled: spoiled(),
  stoppedBeforeRestart: stoppedBeforeRestart(),
  updated: updated(),
});

describe("daemon.sh", () => {
  let on: ReturnType<typeof runs>;

  beforeAll(() => {
    on = runs();
  }, 60_000);

  test("installs the release whose sum matches, then enrolls with every argument but its own, and never says the code", () => {
    const { m, ran } = on.fresh;

    expect(ran.code).toBe(0);
    expect(readFileSync(m.binary, "utf-8")).toBe(devboxdOf("v2"));
    expect(m.enrolls()).toBe(
      "v2 enroll --hub https://hub.example.com --name edge 7\n"
    );
    expect(m.left()).toEqual(["devboxd"]);
    expect(ran.err).not.toContain(CODE);
  });

  test("installs a build of your own from the folder you are in, and runs none in that folder", () => {
    expect(on.ownBuild).toEqual({
      code: 0,
      enrolls: "v3 enroll --hub https://hub.example.com\n",
      folders: ["/", "/"],
    });
  });

  test("with a wrong sum, a failed download, a build that does not run or a full disk, says so and leaves the devboxd that runs as it was", () => {
    expect(on.spoiled).toEqual(
      Object.keys(SPOILED).map((says) => ({
        says,
        code: 1,
        binary: devboxdOf("v1"),
        calls: [],
        enrolls: "",
        left: ["devboxd"],
      }))
    );
  });

  test("with no hub, no code, a code in an argument or half a flag, refuses before it changes anything", () => {
    expect(on.refused).toEqual(
      REFUSED.map(({ says }) => ({ says, code: 1, told: false, left: [] }))
    );
  });

  test("updates a machine that joined before with no code, and restarts devboxd onto the new build", () => {
    const { m, ran } = on.updated;

    expect(ran.code).toBe(0);
    expect(m.calls()).toContain("systemctl restart");
    expect(m.enrolls()).toStartWith("v2 enroll");
  });

  test("run again after it stopped between the new build and the restart, restarts devboxd, and then never again", () => {
    const { all, codes, first } = on.stoppedBeforeRestart;

    expect(codes).toEqual([0, 0]);
    expect(first).toEqual([
      "systemctl is-active",
      "systemctl show",
      "systemctl restart",
    ]);
    expect(all.filter((call) => call.endsWith("restart"))).toHaveLength(1);
    expect(all).not.toContain("mv");
  });

  test("where /usr/local is a link, leaves a devboxd that runs this build as it is", () => {
    expect(on.linked).toEqual({
      code: 0,
      calls: ["systemctl is-active", "systemctl show"],
    });
  });

  test("clears what a run that was killed left beside the binary, and what a signal stops half way", () => {
    expect(on.killedBefore).toEqual({ code: 0, left: ["devboxd"] });
    expect(on.signalled).toEqual(
      ["HUP", "INT", "TERM"].map((signal) => ({ signal, code: 1, left: [] }))
    );
  });

  test("cut short anywhere on its way down the pipe, changes nothing", () => {
    expect(on.cutShort).toEqual({ calls: [], left: [] });
  });
});
