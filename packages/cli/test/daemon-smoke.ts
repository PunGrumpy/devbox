import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Inventory } from "@devbox/machine/inventory.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Daemon } from "@devbox/machine/vitals.ts";
import { Effect, Schema } from "effect";

import daemonPackage from "../../daemon/package.json" with { type: "json" };
import { freePort } from "../src/machine/proxy.ts";
import { SIGN_IN_SECRETS, signedInCookie } from "./support/github.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import {
  check,
  DEVBOXD,
  exitUnlessBuilt,
  joinCode,
  postJson,
  ROOT,
  startWorker,
} from "./support/local-worker.ts";
import { textOf } from "./support/run.ts";
import {
  alreadyHere,
  cleanUpWorkspace,
  driveWorkspace,
} from "./support/workspace-smoke.ts";

const UNIT = "devboxd.service";
const BINARY = "/usr/local/bin/devboxd";
const UNIT_FILE = "/etc/systemd/system/devboxd.service";
const SETTINGS = "/etc/devbox/daemon.json";
const JOIN_FILE = "/var/lib/devbox/hub-join";
const ACTION_LOG = "/var/log/devbox/actions.log";

const TARGET = "devbox-smoke-target.service";
const TARGET_FILE = `/etc/systemd/system/${TARGET}`;
const TARGET_SAYS = "devbox smoke target up";
const STOPPED = "devbox-smoke-stopped.service";
const STOPPED_FILE = `/etc/systemd/system/${STOPPED}`;
const ONESHOT = "devbox-smoke-oneshot.service";
const ONESHOT_FILE = `/etc/systemd/system/${ONESHOT}`;
const EXITED = "devbox-smoke-exited.service";
const EXITED_FILE = `/etc/systemd/system/${EXITED}`;
const EXITED_WITHIN_MS = 10_000;

const PRIVATE_KEY = dashedHubKey();
const PEM = PRIVATE_KEY.export({ format: "pem", type: "pkcs8" });
const HUB_KEY = publicKeyOf(PRIVATE_KEY);
const OPS = ["restart-unit", "journal"] as const;

const ENROLL_FLAGS = [`--trust=${HUB_KEY}`, "--ops", OPS.join(",")] as const;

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
      daemon: Schema.optional(Daemon),
      host: Schema.optional(
        Schema.Struct({
          root: Schema.Boolean,
          ports: Inventory.fields.ports,
          ops: Inventory.fields.ops,
          services: Inventory.fields.services,
          os: Inventory.fields.os,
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

const shownOf = async (unit: string, property: string) =>
  await stdoutOf([
    "systemctl",
    "show",
    `--property=${property}`,
    "--value",
    unit,
  ]);

const untilSubState: (
  unit: string,
  want: string,
  deadline: number
) => Promise<string> = async (unit, want, deadline) => {
  const sub = await shownOf(unit, "SubState");

  if (sub === want || performance.now() > deadline) {
    return sub;
  }

  await Bun.sleep(200);

  return await untilSubState(unit, want, deadline);
};

const unitSays = async (property: string) => await shownOf(UNIT, property);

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
      ...ENROLL_FLAGS,
    ],
    { ...process.env, DEVBOX_JOIN: code }
  );

  const said = `${installed.stdout}${installed.stderr}`;

  check(
    installed.code === 0,
    "sudo sh daemon.sh --binary --trust --ops installs devboxd and enrolls it, with the join code in DEVBOX_JOIN",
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

const OS_ID = /^ID=["']?(?<id>[^"'\s]+)["']?\s*$/mu;

const checkOs = (os: { readonly id: string } | undefined) => {
  const here =
    OS_ID.exec(readFileSync("/etc/os-release", "utf-8"))?.groups?.id ?? "linux";

  check(
    os?.id === here,
    `GET /api/machines serves ${NAME}'s host.os with the id this machine's os-release gives, ${here}`,
    JSON.stringify(os)
  );
};

const checkServiceUsage = (machine: Machine | undefined) => {
  const target = machine?.host?.services.find(({ unit }) => unit === TARGET);
  const memory = target?.memory ?? null;
  const pid = target?.pid ?? null;

  check(
    memory !== null && memory > 0 && pid !== null && pid > 0,
    `GET /api/machines serves ${TARGET}, the running throwaway unit, with the bytes its control group uses and its main process`,
    JSON.stringify(target)
  );
  checkOs(machine?.host?.os);

  const listening = (machine?.host?.services ?? []).flatMap(
    ({ unit, ports = [] }) =>
      ports.length === 0
        ? []
        : [
            [
              unit,
              ports
                .map(({ protocol, port }) => `${protocol}/${port}`)
                .join(","),
            ].join(" "),
          ]
  );

  console.log(
    `    ${NAME}: ${TARGET} uses ${memory} bytes as pid ${pid}; services with ports as root: ${listening.join("; ") || "none"}`
  );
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
  const again = await sudo("devboxd", "enroll", "--hub", base, ...ENROLL_FLAGS);
  const after = await unitSays("ActiveEnterTimestampMonotonic");

  check(
    again.code === 0 && before !== "0" && after === before,
    `a second sudo devboxd enroll with the same settings leaves ${UNIT}'s ActiveEnterTimestamp as it was`,
    `${again.code} ${before} ${after} ${again.stderr}`
  );
};

const installTarget = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "devbox-smoke-"));
  const sleep = Bun.which("sleep") ?? "/bin/sleep";

  const service = `ExecStart=/bin/sh -c 'echo ${TARGET_SAYS}; exec ${sleep} infinity'`;

  const units = [
    [TARGET, TARGET_FILE, "restarts", service],
    [STOPPED, STOPPED_FILE, "never starts", service],
    [
      ONESHOT,
      ONESHOT_FILE,
      "runs once and never again",
      "Type=oneshot\nRemainAfterExit=yes\nExecStart=/bin/true",
    ],
    [
      EXITED,
      EXITED_FILE,
      "keeps active once its command exits",
      "Type=simple\nRemainAfterExit=yes\nExecStart=/bin/true",
    ],
  ] as const;

  const installed = await Promise.all(
    units.map(async ([unit, unitFile, does, body]) => {
      const file = path.join(dir, unit);

      await writeFile(
        file,
        `[Unit]\nDescription=A unit the devbox daemon smoke ${does}\n\n[Service]\n${body}\n`
      );

      return await sudo("install", "-m", "0644", file, unitFile);
    })
  );

  const steps = [
    ...installed,
    await sudo("systemctl", "daemon-reload"),
    await sudo("systemctl", "start", TARGET),
    await sudo("systemctl", "start", ONESHOT),
    await sudo("systemctl", "start", EXITED),
  ];

  await rm(dir, { recursive: true, force: true });

  const exited = await untilSubState(
    EXITED,
    "exited",
    performance.now() + EXITED_WITHIN_MS
  );

  const states = [
    await shownOf(TARGET, "ActiveState"),
    await shownOf(STOPPED, "ActiveState"),
    await shownOf(ONESHOT, "ActiveState"),
    await shownOf(EXITED, "ActiveState"),
    exited,
  ];

  const expected = ["active", "inactive", "active", "active", "exited"];

  check(
    steps.every(({ code }) => code === 0) &&
      JSON.stringify(states) === JSON.stringify(expected),
    `${TARGET}, a throwaway unit that runs sleep, starts, ${STOPPED}, one like it, is installed and stays stopped, ${ONESHOT}, a oneshot that stays active once /bin/true exits, ran once, and ${EXITED}, Type=simple with RemainAfterExit=yes, is active (exited) within ${EXITED_WITHIN_MS / 1000} s`,
    `${states.join(" ")} ${steps.map(({ stderr }) => stderr).join(" ")}`
  );
};

const THROWAWAY = [
  [TARGET, TARGET_FILE],
  [STOPPED, STOPPED_FILE],
  [ONESHOT, ONESHOT_FILE],
  [EXITED, EXITED_FILE],
] as const;

const removeTarget = async () => {
  const there = THROWAWAY.filter(([, file]) => existsSync(file));

  await Promise.all(
    there.map(async ([unit, file]) => {
      await sudo("systemctl", "stop", unit);
      await sudo("rm", "-f", file);
    })
  );

  if (there.length > 0) {
    await sudo("systemctl", "daemon-reload");
  }
};

const Journal = Schema.Struct({
  unit: Schema.String,
  lines: Schema.Array(Schema.String),
  cut: Schema.Boolean,
});

const Logged = Schema.Struct({
  op: Schema.String,
  key: Schema.String,
  event: Schema.String,
  status: Schema.optional(Schema.Number),
});

const machinePath = (op: string) => `/api/machines/${NAME}/${op}`;

const ASKED = [
  "restart-unit",
  "restart-unit",
  "restart-unit",
  "restart-unit",
  "journal",
] as const;

const checkRestart = async (base: string, cookie: string) => {
  const before = await shownOf(TARGET, "ActiveEnterTimestampMonotonic");

  const restarted = await postJson(
    base,
    machinePath("restart-unit"),
    { unit: TARGET },
    cookie
  );

  const said = await restarted.text();
  const after = await shownOf(TARGET, "ActiveEnterTimestampMonotonic");
  const state = await shownOf(TARGET, "ActiveState");

  check(
    restarted.status === 200 &&
      before !== "0" &&
      after !== before &&
      state === "active",
    `a restart-unit of ${TARGET} through the hub, signed by HUB_KEY, restarts it: its ActiveEnterTimestampMonotonic moves`,
    `${restarted.status} ${said} ${before} ${after} ${state}`
  );
};

const checkStoppedRefused = async (base: string, cookie: string) => {
  const refused = await postJson(
    base,
    machinePath("restart-unit"),
    { unit: STOPPED },
    cookie
  );

  const said = await refused.text();
  const state = await shownOf(STOPPED, "ActiveState");

  check(
    refused.status === 409 &&
      said.includes("does not see that unit running a process or failed") &&
      state === "inactive",
    `a restart-unit of ${STOPPED}, installed and never started, answers 409 through the hub, and it is still not running`,
    `${refused.status} ${said} ${state}`
  );
};

const checkOneshotRefused = async (base: string, cookie: string) => {
  const before = await shownOf(ONESHOT, "ActiveEnterTimestampMonotonic");

  const refused = await postJson(
    base,
    machinePath("restart-unit"),
    { unit: ONESHOT },
    cookie
  );

  const said = await refused.text();
  const after = await shownOf(ONESHOT, "ActiveEnterTimestampMonotonic");

  check(
    refused.status === 409 &&
      said.includes("one-off job") &&
      before !== "0" &&
      after === before,
    `a restart-unit of ${ONESHOT}, an active oneshot, answers 409 through the hub, and its ActiveEnterTimestampMonotonic does not move`,
    `${refused.status} ${said} ${before} ${after}`
  );
};

const checkExitedRefused = async (base: string, cookie: string) => {
  const before = await shownOf(EXITED, "ActiveEnterTimestampMonotonic");

  const refused = await postJson(
    base,
    machinePath("restart-unit"),
    { unit: EXITED },
    cookie
  );

  const said = await refused.text();
  const after = await shownOf(EXITED, "ActiveEnterTimestampMonotonic");

  check(
    refused.status === 409 &&
      said.includes("does not see that unit running a process or failed") &&
      before !== "0" &&
      after === before,
    `a restart-unit of ${EXITED}, Type=simple and active (exited), answers 409 through the hub, and its ActiveEnterTimestampMonotonic does not move`,
    `${refused.status} ${said} ${before} ${after}`
  );
};

const checkJournal = async (base: string, cookie: string) => {
  const read = await fetch(
    `${base}${machinePath("journal")}?unit=${TARGET}&lines=20`,
    { headers: { cookie } }
  );

  const said = await read.text();

  check(
    read.status === 200 &&
      readJson(Journal, said).lines.some((line) => line.includes(TARGET_SAYS)),
    `a journal read of ${TARGET} through the hub answers its lines`,
    `${read.status} ${said.slice(0, 300)}`
  );
};

const uptime = () =>
  Number(readFileSync("/proc/uptime", "utf-8").split(" ")[0] ?? "0");

const checkRebootRefused = async (base: string, cookie: string) => {
  const upBefore = uptime();

  const refused = await postJson(base, machinePath("reboot"), {}, cookie);

  const said = await refused.text();
  await Bun.sleep(3000);
  const active = await isActive();

  check(
    refused.status === 403 &&
      said.includes("does not allow reboot") &&
      active === "active" &&
      uptime() > upBefore,
    "a reboot, which this machine's --ops leaves out, answers 403 through the hub, and the machine stays up",
    `${refused.status} ${said} ${active}`
  );
};

const checkActionLog = async (secrets: readonly string[]) => {
  const text = await sudoSays("cat", ACTION_LOG);

  const lines = text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => readJson(Logged, line));

  const asked = lines
    .filter(({ event }) => event === "asked")
    .map(({ op }) => op);

  const refusedRestarts = lines.filter(
    ({ op, event, status }) =>
      op === "restart-unit" && event === "answered" && status === 409
  );

  check(
    JSON.stringify(asked) === JSON.stringify(ASKED) &&
      refusedRestarts.length === 3 &&
      lines.some(
        ({ op, event, status }) =>
          op === "reboot" && event === "refused" && status === 403
      ),
    `${ACTION_LOG} holds a line asking for each op the hub was let do, the restarts of a stopped unit, a oneshot and an active (exited) unit each answered 409, and the refused reboot`,
    text
  );

  const modes = await Promise.all(
    [ACTION_LOG, path.dirname(ACTION_LOG)].map(
      async (file) => await sudoSays("stat", "-c", "%U:%G %a", file)
    )
  );

  check(
    modes[0] === "root:root 600" && modes[1] === "root:root 700",
    `${ACTION_LOG} is root:root 600, in a directory that is root:root 700`,
    modes.join(", ")
  );
  check(
    [...secrets, TARGET_SAYS].every((secret) => !text.includes(secret)),
    `${ACTION_LOG} holds no join code, token or key, and no journal text`
  );
};

const checkOps = async (
  base: string,
  cookie: string,
  secrets: readonly string[]
) => {
  await checkRestart(base, cookie);
  await checkStoppedRefused(base, cookie);
  await checkOneshotRefused(base, cookie);
  await checkExitedRefused(base, cookie);
  await checkJournal(base, cookie);
  await checkRebootRefused(base, cookie);
  await checkActionLog(secrets);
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
  const cookie = await signedInCookie(base);
  const code = await joinCode(base, cookie, NAME);
  await checkRefusesJoinFlag(base);
  await installTarget();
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
    reportsAsRoot(machine) &&
      JSON.stringify(machine?.host?.ops) === JSON.stringify(OPS) &&
      seconds <= ONLINE_WITHIN_MS / 1000,
    `GET /api/machines shows ${NAME} online within ${ONLINE_WITHIN_MS / 1000} s, as root, with a listening port whose process it names and the ops it allows`,
    JSON.stringify(machine)?.slice(0, 300)
  );
  console.log(
    `    ${NAME} showed online ${seconds.toFixed(1)} s after sudo sh daemon.sh started`
  );
  check(
    machine?.daemon?.version === daemonPackage.version,
    `GET /api/machines serves ${NAME}'s daemon.version, ${daemonPackage.version}, as the devboxd daemon.sh installed sends it`,
    JSON.stringify(machine?.daemon)
  );

  checkServiceUsage(machine);
  await checkNoSecrets(base, [code, token]);
  await checkOps(base, cookie, [code, token, ...SIGN_IN_SECRETS, PEM]);
  await checkEnrollAgain(base);
  await checkUninstall();
  await driveWorkspace(base, cookie, HUB_KEY);
  await checkUninstall();
};

const cleanUp = async () => {
  await removeTarget();
  await cleanUpWorkspace();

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

const smokes = await alreadyHere();

if (smokes.length > 0) {
  console.error(
    `${smokes.join(", ")} is here already, and the daemon smoke would remove it. Run it on a machine without it, such as CI's Daemon job`
  );
  process.exit(1);
}

exitUnlessBuilt();

const port = await Effect.runPromise(freePort);
const worker = await startWorker(port, { HUB_KEY: PEM });

try {
  check(worker.ready, "wrangler dev starts the Worker");
  await drive(`http://127.0.0.1:${port}`);
  console.log("daemon smoke passed");
} finally {
  await cleanUp();
  await worker.stop();
}
