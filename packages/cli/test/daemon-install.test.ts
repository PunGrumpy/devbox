import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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

/** What daemon.sh names outside its own PATH, each put under the fake machine's root. */
const PLACES = ["/usr/local/bin", "/run/systemd", "/var/lib/devbox", "/proc/"];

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
  "sha256sum",
];

const devboxdOf = (version: string) =>
  `#!/bin/sh\n[ "$1" != --version ] || { echo ${version}; exit 0; }\necho "${version} $*" >>"$ROOT/enrolls"\n`;

/**
 * daemon.sh on a machine of its own: every path it names is under a folder of the test, every
 * command it runs is one of `TOOLS` or a stub, and nothing on the real machine changes.
 */
const machine = () => {
  const root = mkdtempSync(path.join(tmpdir(), "devboxd-install-"));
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
      `  restart) rm "$ROOT/proc/7/exe"; ln -s "$ROOT/usr/local/bin/devboxd" "$ROOT/proc/7/exe" ;;`,
      `esac`,
    ].join("\n")
  );
  symlinkSync(Bun.which("ln") ?? "ln", at("bin", "ln"));

  const script = PLACES.reduce(
    (text, place) => text.replaceAll(place, `${root}${place}`),
    readFileSync(SCRIPT, "utf-8")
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

describe("daemon.sh", () => {
  test("installs the release whose sum matches, then enrolls with every argument but its own, and never says the code", () => {
    const m = machine();
    const ran = m.run([...HUB, "--name", "edge 7"]);

    expect(ran.code).toBe(0);
    expect(readFileSync(m.binary, "utf-8")).toBe(devboxdOf("v2"));
    expect(m.enrolls()).toBe(
      "v2 enroll --hub https://hub.example.com --name edge 7\n"
    );
    expect(m.left()).toEqual(["devboxd"]);
    expect(ran.err).not.toContain(CODE);
  });

  test.each<
    readonly [string, (m: ReturnType<typeof machine>) => unknown, string]
  >([
    [
      "a build that is not the one SHA256SUMS names",
      (m) => {
        m.release(devboxdOf("v2"), "another build");
      },
      "does not match its sum",
    ],
    [
      "a release with no sum for it",
      (m) => {
        writeFileSync(m.at("web", "SHA256SUMS"), "");
      },
      "does not match its sum",
    ],
    [
      "a download that fails",
      (m) => {
        m.stub("curl", "exit 22");
      },
      "cannot download",
    ],
    [
      "a build that does not run here",
      (m) => {
        m.release("#!/bin/sh\nexit 1\n");
      },
      "does not run on this machine",
    ],
    [
      "a disk with no room for it",
      (m) => {
        m.stub("cp", `[ "\${2%.new.*}" = "$2" ] || exit 1\ncat "$1" >"$2"`);
      },
      "nothing was installed",
    ],
  ])(
    "with %s, says so and leaves the devboxd that runs as it was",
    (_, breaks, says) => {
      const m = machine();
      m.installs(devboxdOf("v1"));
      m.runsOn(m.binary);
      breaks(m);
      const ran = m.run();

      expect({ code: ran.code, says: ran.err.includes(says) }).toEqual({
        code: 1,
        says: true,
      });
      expect(readFileSync(m.binary, "utf-8")).toBe(devboxdOf("v1"));
      expect(m.calls()).toEqual([]);
      expect(m.enrolls()).toBe("");
      expect(m.left()).toEqual(["devboxd"]);
    }
  );

  test.each([
    { args: [], code: CODE, says: "name the hub" },
    { args: HUB, code: "", says: "no code came in DEVBOX_JOIN" },
    { args: [...HUB, "--join", CODE], code: "", says: "not --join" },
    { args: [...HUB, "--binary"], code: CODE, says: "--binary needs a value" },
  ])(
    "given $args, refuses before it changes anything",
    ({ says, ...given }) => {
      const m = machine();
      const ran = m.run(given.args, { code: given.code });

      expect({ code: ran.code, says: ran.err.includes(says) }).toEqual({
        code: 1,
        says: true,
      });
      expect(ran.err).not.toContain(CODE);
      expect(existsSync(m.binary)).toBe(false);
      expect(m.left()).toEqual([]);
    }
  );

  test("updates a machine that joined before with no code, and restarts devboxd onto the new build", () => {
    const m = machine();
    m.installs(devboxdOf("v1"));
    m.runsOn(m.at("usr/local/bin/devboxd (deleted)"));
    mkdirSync(m.at("var/lib/devbox"), { recursive: true });
    writeFileSync(m.at("var/lib/devbox/hub-join"), "made-up-join-token");

    expect(m.run(HUB, { code: "" }).code).toBe(0);
    expect(m.calls()).toContain("systemctl restart");
    expect(m.enrolls()).toStartWith("v2 enroll");
  });

  test("run again after it stopped between the new build and the restart, restarts devboxd, and then never again", () => {
    const m = machine();
    m.installs(devboxdOf("v2"));
    m.runsOn(m.at("usr/local/bin/devboxd (deleted)"));

    expect(m.run().code).toBe(0);
    expect(m.calls()).toEqual([
      "systemctl is-active",
      "systemctl show",
      "systemctl restart",
    ]);
    expect(m.run().code).toBe(0);
    expect(m.calls().filter((call) => call.endsWith("restart"))).toHaveLength(
      1
    );
    expect(m.calls()).not.toContain("mv");
  });

  test("clears what a run that was killed left beside the binary", () => {
    const m = machine();
    m.installs(devboxdOf("v1"));
    writeFileSync(`${m.binary}.new.99999999`, "half a build");

    expect(m.run().code).toBe(0);
    expect(m.left()).toEqual(["devboxd"]);
  });

  test("stopped by a signal, leaves no half of a download behind", () => {
    const m = machine();
    m.stub("curl", "kill -TERM $PPID");

    expect(m.run().code).toBe(1);
    expect(m.left()).toEqual([]);
  });

  test("cut short anywhere on its way down the pipe, changes nothing", () => {
    const m = machine();
    const lines = m.script.split("\n");

    for (let kept = 1; kept < lines.length - 2; kept += 7) {
      m.run(HUB, { text: lines.slice(0, kept).join("\n") });
    }

    expect(existsSync(m.binary)).toBe(false);
    expect(m.calls()).toEqual([]);
    expect(m.left()).toEqual([]);
  });
});
