import { existsSync, readFileSync } from "node:fs";

import { Inventory } from "@devbox/machine/inventory.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { readJson } from "./support/json.ts";
import {
  check,
  DEVBOXD,
  exitUnlessBuilt,
  HUB_TOKEN,
  joinCode,
  loggedInCookie,
  ROOT,
  startWorker,
} from "./support/local-worker.ts";
import { textOf } from "./support/run.ts";

const UNIT = "devboxd.service";
const BINARY = "/usr/local/bin/devboxd";
const UNIT_FILE = "/etc/systemd/system/devboxd.service";
const SETTINGS = "/etc/devbox/daemon.json";
const JOIN_FILE = "/var/lib/devbox/hub-join";

const PATHS = [
  BINARY,
  "/etc/devbox",
  "/var/lib/devbox",
  "/var/log/devbox",
  UNIT_FILE,
] as const;

const NAME = "smoke-root";
const ONLINE_WITHIN_MS = 120_000;

const Machines = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      state: Schema.String,
      host: Schema.optional(
        Schema.Struct({
          root: Schema.Boolean,
          ports: Inventory.fields.ports,
        })
      ),
    })
  ),
});

type Machine = (typeof Machines.Type)["machines"][number];

const ran = async (
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env
) => {
  const child = Bun.spawn([...argv], {
    env,
    cwd: ROOT,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { code, stdout, stderr };
};

const sudo = async (...args: readonly string[]) =>
  await ran(["sudo", "-n", ...args]);

const stdoutOf = async (argv: readonly string[]) => {
  const { stdout } = await ran(argv);

  return stdout.trim();
};

const sudoSays = async (...args: readonly string[]) =>
  await stdoutOf(["sudo", "-n", ...args]);

const unitSays = async (property: string) =>
  await stdoutOf([
    "systemctl",
    "show",
    `--property=${property}`,
    "--value",
    UNIT,
  ]);

const isActive = async () => await stdoutOf(["systemctl", "is-active", UNIT]);

const machinesOf = async (base: string, cookie: string) =>
  readJson(
    Machines,
    await textOf(fetch(`${base}/api/machines`, { headers: { cookie } }))
  ).machines;

const reportsAsRoot = (machine: Machine | undefined) =>
  machine?.state === "online" &&
  machine.host?.root === true &&
  machine.host.ports.some((port) => port.process !== null);

const untilRootOnline: (
  base: string,
  cookie: string,
  deadline: number
) => Promise<Machine | undefined> = async (base, cookie, deadline) => {
  const machines = await machinesOf(base, cookie);
  const machine = machines.find((m) => m.name === NAME);

  if (reportsAsRoot(machine) || performance.now() > deadline) {
    return machine;
  }

  await Bun.sleep(1000);

  return await untilRootOnline(base, cookie, deadline);
};

const install = async (base: string, code: string) => {
  const installed = await ran(
    [
      "sudo",
      "-n",
      "--preserve-env=DEVBOX_JOIN",
      "sh",
      "daemon.sh",
      "--binary",
      DEVBOXD,
      "--hub",
      base,
    ],
    { ...process.env, DEVBOX_JOIN: code }
  );

  const said = `${installed.stdout}${installed.stderr}`;

  check(
    installed.code === 0,
    "sudo sh daemon.sh --binary installs devboxd and enrolls it, with the join code in DEVBOX_JOIN",
    said.replaceAll(code, "<join code>")
  );

  const token = await sudoSays("cat", JOIN_FILE);
  check(token !== "", `enroll saves a join token in ${JOIN_FILE}`);
  check(
    !said.includes(code) && !said.includes(token),
    "daemon.sh and enroll never say the join code or the token"
  );
  console.log(said.replaceAll(/^/gmu, "    ").trimEnd());

  return token;
};

const checkRefusesJoinFlag = async (base: string) => {
  const code = "made-up-code-daemon-sh-refuses";
  const refused = await sudo("sh", "daemon.sh", "--hub", base, "--join", code);
  const said = `${refused.stdout}${refused.stderr}`;

  check(
    refused.code === 1 &&
      said.includes("goes in DEVBOX_JOIN, not --join") &&
      !said.includes(code) &&
      !existsSync(BINARY),
    "sudo sh daemon.sh --join refuses in one line, says to use DEVBOX_JOIN, never says the code, and installs nothing",
    said
  );
};

const checkRunsAsRoot = async () => {
  const active = await isActive();
  check(active === "active", `systemctl is-active ${UNIT} says active`, active);

  const pid = await unitSays("MainPID");

  const uid = readFileSync(`/proc/${pid}/status`, "utf-8")
    .split("\n")
    .find((line) => line.startsWith("Uid:"))
    ?.split(/\s+/u)[1];

  check(
    uid === "0",
    `${UNIT}'s main process runs as uid 0`,
    `pid ${pid}, uid ${uid}`
  );

  const modes = [
    [BINARY, "root:root 755"],
    [SETTINGS, "root:root 600"],
    [JOIN_FILE, "root:root 600"],
  ] as const;

  const actual = await Promise.all(
    modes.map(async ([file]) => await sudoSays("stat", "-c", "%U:%G %a", file))
  );

  for (const [i, [file, mode]] of modes.entries()) {
    check(actual[i] === mode, `${file} is ${mode}`, actual[i]);
  }
};

const checkNoSecrets = async (base: string, secrets: readonly string[]) => {
  const unit = readFileSync(UNIT_FILE, "utf-8");
  const settings = await sudoSays("cat", SETTINGS);

  const journal = await sudoSays(
    "journalctl",
    "--unit",
    UNIT,
    "--no-pager",
    "--output",
    "cat"
  );

  check(!/^User=/mu.test(unit), `${UNIT_FILE} has no User= line`);
  check(
    journal.includes(`devboxd: reporting to ${base}`),
    `journalctl -u ${UNIT} shows devboxd reporting to the local hub`
  );

  for (const [what, text] of [
    [UNIT_FILE, unit],
    [SETTINGS, settings],
    [`journalctl -u ${UNIT}`, journal],
  ] as const) {
    check(
      secrets.every((secret) => !text.includes(secret)),
      `${what} holds neither the join code nor the token`
    );
  }
};

const checkEnrollAgain = async (base: string) => {
  const before = await unitSays("ActiveEnterTimestampMonotonic");
  const again = await sudo("devboxd", "enroll", "--hub", base);
  const after = await unitSays("ActiveEnterTimestampMonotonic");

  check(
    again.code === 0 && before !== "0" && after === before,
    `a second sudo devboxd enroll --hub with the same settings leaves ${UNIT}'s ActiveEnterTimestamp as it was`,
    `${again.code} ${before} ${after} ${again.stderr}`
  );
};

const checkUninstall = async () => {
  const removed = await sudo("devboxd", "uninstall");
  const left = PATHS.filter((p) => existsSync(p));

  check(
    removed.code === 0 && left.length === 0,
    `sudo devboxd uninstall leaves none of ${PATHS.join(", ")}`,
    `${removed.code} ${left.join(", ")} ${removed.stderr}`
  );

  const active = await isActive();
  check(
    active !== "active",
    `systemctl is-active ${UNIT} no longer says active`,
    active
  );
};

const drive = async (base: string) => {
  const cookie = await loggedInCookie(base);
  const code = await joinCode(base, cookie, NAME);
  await checkRefusesJoinFlag(base);
  const startedAt = performance.now();
  const token = await install(base, code);

  await checkRunsAsRoot();

  const machine = await untilRootOnline(
    base,
    cookie,
    startedAt + ONLINE_WITHIN_MS
  );

  const seconds = (performance.now() - startedAt) / 1000;

  check(
    reportsAsRoot(machine) && seconds <= ONLINE_WITHIN_MS / 1000,
    `GET /api/machines shows ${NAME} online within ${ONLINE_WITHIN_MS / 1000} s, as root, with a listening port whose process it names`,
    JSON.stringify(machine)?.slice(0, 300)
  );
  console.log(
    `    ${NAME} showed online ${seconds.toFixed(1)} s after sudo sh daemon.sh started`
  );

  await checkNoSecrets(base, [code, token]);
  await checkEnrollAgain(base);
  await checkUninstall();
};

const cleanUp = async () => {
  if (existsSync(BINARY)) {
    await sudo(BINARY, "uninstall");
  }

  const left = PATHS.filter((p) => existsSync(p));

  if (left.length > 0) {
    await sudo("systemctl", "disable", "--now", UNIT);
    await sudo("rm", "-rf", ...left);
    await sudo("systemctl", "daemon-reload");
    console.log(`    removed what uninstall left: ${left.join(", ")}`);
  }
};

const sudoAsksNothing = async () => {
  if (Bun.which("sudo") === null) {
    return false;
  }

  const { code } = await ran(["sudo", "-n", "true"]);

  return code === 0;
};

if (!((await sudoAsksNothing()) && existsSync("/run/systemd/system"))) {
  const required = process.argv.includes("--require");
  console.log(
    `${required ? "fail" : "skip"}  the daemon smoke needs sudo without a password and a running systemd, since it installs devboxd as a root service`
  );
  process.exit(required ? 1 : 0);
}

const already = PATHS.filter((p) => existsSync(p));

if (already.length > 0) {
  console.error(
    `devboxd is already installed here (${already.join(", ")}), and the daemon smoke would replace and then remove it. Run it on a machine without devboxd, such as CI's Daemon job`
  );
  process.exit(1);
}

exitUnlessBuilt();

const port = await Effect.runPromise(freePort);
const worker = await startWorker(port, { HUB_TOKEN });

try {
  check(worker.ready, "wrangler dev starts the Worker");
  await drive(`http://127.0.0.1:${port}`);
  console.log("daemon smoke passed");
} finally {
  await cleanUp();
  await worker.stop();
}
