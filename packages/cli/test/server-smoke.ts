import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";

import { Project, ProjectLog, PUSH } from "@devbox/machine/project.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { seal } from "@devbox/machine/seal.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { signedInCookie } from "./support/github.ts";
import {
  exitUnlessInstallable,
  removeInstalled,
  runInstaller,
  UNIT,
} from "./support/installed.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import {
  check,
  exitUnlessBuilt,
  joinCode,
  postJson,
  startWorker,
} from "./support/local-worker.ts";
import type { LocalWorker } from "./support/local-worker.ts";
import { ran, stdoutOf, sudo, sudoSays } from "./support/root.ts";
import { textOf } from "./support/run.ts";
import { madeOnPage } from "./support/tokens.ts";

const NAME = "smoke-server";
const PROJECT = "web";
const DOMAIN = "app.example.com";
const TOKEN = randomBytes(24).toString("hex");
const AGENT = "smoke agent";
const PEM = dashedHubKey();

// WARNING: sshd names this user in every address of the kind git@host:path, so no other name works.
const GIT_USER = "git";
const GIT_HOME = "/srv/devbox-smoke-git";
const BARE = path.join(GIT_HOME, "example/web.git");

const PROXY = "devbox-proxy";

const OPS =
  "project,remove-project,deploy,project-log,project-secret,backup-project";

const BACKUPS = "/srv/devbox-smoke-backups";
const RESTORED = "/srv/devbox-smoke-restored";
const SOON_MS = 15_000;
const WITHIN_MS = 240_000;

const SPEC = {
  name: PROJECT,
  source: {
    kind: "repo",
    url: `${GIT_USER}@localhost:example/web`,
    branch: "main",
    follow: true,
  },
  port: 8080,
  health: "/",
  domains: [DOMAIN],
  https: false,
  data: ["/data"],
} satisfies ProjectSpec;

const DOCKERFILE = `FROM busybox:1.37
STOPSIGNAL SIGKILL
COPY serve /serve
CMD ["/bin/sh", "/serve"]
`;

// WARNING: the page shows a digest of the secret, so nothing this smoke prints can hold the secret.
const serving = (version: string) => `mkdir -p /www /data
echo started >> /data/starts
told=$(printf %s "$TOKEN" | sha256sum | cut -c1-64)
echo "version=${version} starts=$(wc -l < /data/starts) told=$told" > /www/index.html
exec httpd -f -p "$PORT" -h /www
`;

const BROKEN = "echo this version is broken\nexit 1\n";

const PWNED = path.join(GIT_HOME, "pwned");

// WARNING: these make the folder a repo is built in a git directory of its own, whose config has git run a command.
const HOSTILE = [
  ["HEAD", `${"1".repeat(40)}\n`],
  ["objects/keep", ""],
  ["refs/heads/.keep", ""],
  ["run.sh", `touch ${PWNED}\nexit 1\n`],
  [
    "config",
    `[core]
	repositoryformatversion = 1
	bare = false
	worktree = .
	sshCommand = sh ./run.sh
[extensions]
	partialClone = origin
[remote "origin"]
	url = ssh://git.example.com/web
	promisor = true
`,
  ],
] as const;

const Served = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      host: Schema.optional(
        Schema.Struct({ projects: Schema.optional(Schema.Array(Project)) })
      ),
    })
  ),
  projectTroubles: Schema.Record(
    Schema.String,
    Schema.Array(
      Schema.Struct({ project: Schema.String, trouble: Schema.String })
    )
  ),
});

const digestOf = (text: string) =>
  new Bun.CryptoHasher("sha256").update(text).digest("hex");

const until: <T>(
  read: () => Promise<T>,
  isIt: (value: T) => boolean,
  deadline: number
) => Promise<T> = async (read, isIt, deadline) => {
  const value = await read();

  if (isIt(value) || performance.now() > deadline) {
    return value;
  }

  await Bun.sleep(500);

  return await until(read, isIt, deadline);
};

interface Hub {
  readonly agent: string;
  readonly base: string;
  readonly cookie: string;
}

const servedBy = async ({ base, cookie }: Hub) => {
  const said = await textOf(
    fetch(`${base}/api/machines`, { headers: { cookie } })
  );

  return readJson(Served, said);
};

const projectOn = async (hub: Hub) => {
  const { machines } = await servedBy(hub);

  return machines
    .find(({ name }) => name === NAME)
    ?.host?.projects?.find(({ name }) => name === PROJECT);
};

const shown = (project: Project | undefined) =>
  JSON.stringify(project, null, 2);

const untilProject = async (
  hub: Hub,
  step: string,
  isIt: (project: Project) => boolean,
  withinMs = WITHIN_MS
) => {
  const startedAt = performance.now();

  const project = await until(
    async () => await projectOn(hub),
    (read) => read !== undefined && isIt(read),
    startedAt + withinMs
  );

  if (project === undefined || !isIt(project)) {
    throw new Error(`${step} ${shown(project)}`);
  }

  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
  check(true, `${step} (${seconds} s)`);

  return project;
};

const liveBy = (by: string, id: string) => (project: Project) =>
  project.deployment.live === id &&
  project.deployment.next === null &&
  project.releases.some(
    (release) =>
      release.id === id &&
      release.askedBy === by &&
      release.outcome === "deployed"
  );

const visit = async () => {
  try {
    const answered = await fetch("http://127.0.0.1/", {
      headers: { host: DOMAIN },
      signal: AbortSignal.timeout(5000),
    });

    const page = await answered.text();

    return `${answered.status} ${page.trim()}`;
  } catch (error) {
    return String(error);
  }
};

const checkVisitors = async (step: string, ...says: readonly string[]) => {
  const said = await visit();

  check(
    said.startsWith("200 ") && says.every((each) => said.includes(each)),
    step,
    said
  );
};

const done = async (step: string, argv: readonly string[], cwd = "/") => {
  const { code, stderr } = await ran(argv, { cwd });

  if (code !== 0) {
    throw new Error(`${step}: ${stderr}`);
  }
};

const asRoot = async (step: string, ...args: readonly string[]) => {
  await done(step, ["sudo", "-n", ...args]);
};

const startGitHost = async (work: string) => {
  const { username } = userInfo();
  await asRoot("no git user", "useradd", "-M", "-d", GIT_HOME, GIT_USER);
  await asRoot("no git home", "install", "-d", "-o", GIT_USER, GIT_HOME);
  await asRoot("no repo folder", "mkdir", "-p", BARE);
  await asRoot("no repo owner", "chown", "-R", username, path.dirname(BARE));
  await asRoot(
    "git's user reads no repo",
    "-H",
    "-u",
    GIT_USER,
    "git",
    "config",
    "--global",
    "safe.directory",
    "*"
  );
  await asRoot("no sshd", "systemctl", "start", "ssh");
  await done("no bare repo", ["git", "init", "-q", "--bare", BARE]);
  await done("no work tree", ["git", "init", "-q", "-b", "main", work]);
};

const push = async (work: string, message: string, serve: string) => {
  await writeFile(path.join(work, "Dockerfile"), DOCKERFILE);
  await writeFile(path.join(work, "serve"), serve);
  await done("git add", ["git", "add", "--all"], work);
  await done(
    "git commit",
    [
      "git",
      "-c",
      "user.name=smoke",
      "-c",
      "user.email=smoke@example.com",
      "commit",
      "-q",
      "-m",
      message,
    ],
    work
  );
  await done("git push", ["git", "push", "-q", BARE, "main"], work);
};

const letIn = async (work: string, deployKey: string) => {
  const file = path.join(work, "..", "authorized_keys");
  await writeFile(file, `${deployKey}\n`);
  await asRoot(
    "no .ssh",
    "install",
    "-d",
    "-m",
    "700",
    "-o",
    GIT_USER,
    `${GIT_HOME}/.ssh`
  );
  await asRoot(
    "no authorized_keys",
    "install",
    "-m",
    "600",
    "-o",
    GIT_USER,
    file,
    `${GIT_HOME}/.ssh/authorized_keys`
  );
};

const onMachine = (op: string) => `/api/machines/${NAME}/${op}`;

const Said = Schema.Struct({
  result: Schema.Struct({
    isError: Schema.Boolean,
    content: Schema.Array(Schema.Struct({ text: Schema.String })),
  }),
});

const byAgent = async ({ agent, base }: Hub, tool: string) => {
  const answered = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${agent}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      id: 1,
      jsonrpc: "2.0",
      method: "tools/call",
      params: { name: tool, arguments: { machine: NAME, project: PROJECT } },
    }),
  });

  const said = await answered.text();
  check(
    answered.status === 200 && !readJson(Said, said).result.isError,
    `an agent's ${tool} over MCP is taken`,
    said
  );
};

const install = async ({ base, cookie }: Hub) => {
  const code = await joinCode(base, cookie, NAME);

  const { stderr, stdout, ...installed } = await runInstaller(base, code, [
    `--trust=${publicKeyOf(PEM)}`,
    "--ops",
    OPS,
  ]);

  check(
    installed.code === 0,
    "daemon.sh installs devboxd and enrolls it",
    `${stdout}${stderr}`.replaceAll(code, "<join code>")
  );
};

const setUp = async (hub: Hub) => {
  const ask = async () =>
    await postJson(hub.base, onMachine("project"), SPEC, hub.cookie);

  const taken = await until(
    ask,
    ({ status }) => status === 202,
    performance.now() + SOON_MS
  );

  check(
    taken.status === 202,
    "a person sets the project up on the hub",
    `${taken.status} ${await taken.text()}`
  );
};

const checkPrivateRepo = async (hub: Hub, work: string) => {
  await untilProject(
    hub,
    "the hub lists the project within seconds",
    () => true,
    SOON_MS
  );

  const shut = await untilProject(
    hub,
    "the first release fails, since the repo is private, and the hub shows the deploy key",
    ({ deployKey, deployment, releases }) =>
      deployKey?.startsWith("ssh-ed25519 ") === true &&
      deployment.next === null &&
      releases[0]?.outcome === "failed"
  );

  await letIn(work, shut.deployKey ?? "");

  const live = await untilProject(
    hub,
    "with the key on the repo, the machine deploys by itself",
    ({ deployment, releases }) =>
      deployment.live !== null &&
      deployment.next === null &&
      releases[0]?.askedBy === PUSH
  );

  await checkVisitors("Caddy answers on port 80 for its domain", "version=one");

  return Number(live.deployment.live);
};

const checkSecret = async (hub: Hub, sealTo: string, id: number) => {
  const at = { project: PROJECT, name: "TOKEN" };
  const sealed = await seal(sealTo, at, TOKEN);

  const wrote = await postJson(
    hub.base,
    onMachine("project-secret"),
    { ...at, sealed },
    hub.cookie
  );

  check(
    wrote.status === 200,
    "a secret sealed in the browser is written on the machine",
    `${wrote.status} ${await wrote.text()}`
  );

  await untilProject(
    hub,
    "the hub lists the secret's name",
    ({ secrets }) => secrets.includes("TOKEN"),
    SOON_MS
  );
  await byAgent(hub, "deploy_project");
  await untilProject(
    hub,
    "the agent's release goes live",
    liveBy(`agent ${AGENT}`, String(id + 1))
  );
  await checkVisitors(
    "the new release has the secret, and the data of the one before it",
    "version=one",
    "starts=2",
    `told=${digestOf(TOKEN)}`
  );
};

const checkPushes = async (hub: Hub, work: string, id: number) => {
  await untilProject(
    hub,
    "the machine's own checks say the project answers",
    ({ watch }) => watch?.up === true && watch.days.length > 0
  );

  await push(work, "Second version", serving("two"));
  await untilProject(
    hub,
    "a push goes live by itself",
    liveBy(PUSH, String(id + 2))
  );
  await checkVisitors(
    "visitors get what was pushed, and the data is kept",
    "version=two",
    "starts=3"
  );

  await Promise.all(
    HOSTILE.map(async ([file, text]) => {
      const at = path.join(work, file);
      await mkdir(path.dirname(at), { recursive: true });
      await writeFile(at, text);
    })
  );

  await push(work, "Broken version", BROKEN);
  await byAgent(hub, "deploy_project");
  await untilProject(
    hub,
    "a release of a broken push fails",
    ({ deployment, releases }) =>
      deployment.next === null &&
      releases[0]?.id === String(id + 3) &&
      releases[0].outcome === "failed"
  );
  await checkVisitors("visitors stay on the version before it", "version=two");

  check(
    !existsSync(PWNED),
    "and the build ran nothing the repo's own files told git to"
  );

  const { projectTroubles } = await until(
    async () => await servedBy(hub),
    (served) => served.projectTroubles[NAME] !== undefined,
    performance.now() + WITHIN_MS
  );

  check(
    projectTroubles[NAME]?.some(({ trouble }) => trouble === "failed") === true,
    "the hub names the failed release among what needs attention",
    JSON.stringify(projectTroubles)
  );
};

const checkRollback = async (hub: Hub, id: number) => {
  await byAgent(hub, "roll_back_project");
  await untilProject(
    hub,
    "the rollback goes live as a release of its own",
    liveBy(`agent ${AGENT}`, String(id + 4))
  );
  await checkVisitors("visitors get the version before", "version=one");
};

const checkRestart = async (hub: Hub, id: number) => {
  await asRoot("devboxd did not restart", "systemctl", "restart", UNIT);
  await checkVisitors(
    "visitors are served while devboxd starts again",
    "version=one"
  );

  // WARNING: the hub still lists what the machine said before the restart, so this asks the machine.
  const answered = await until(
    async () =>
      await fetch(
        `${hub.base}${onMachine("project-log")}?project=${PROJECT}&log=app&lines=5`,
        { headers: { cookie: hub.cookie } }
      ),
    ({ status }) => status === 200,
    performance.now() + WITHIN_MS
  );

  const said = await answered.text();

  check(
    answered.status === 200 &&
      readJson(ProjectLog, said).project.deployment.live === String(id + 4),
    "devboxd still holds the project after a restart",
    `${answered.status} ${said}`
  );
};

const volumesHere = async () =>
  await sudoSays(
    "docker",
    "volume",
    "ls",
    "--quiet",
    "--filter",
    `label=devbox.project=${PROJECT}`
  );

const checkBackup = async (hub: Hub, work: string) => {
  const env = path.join(work, "..", "backup-env");

  await writeFile(
    env,
    `RESTIC_REPOSITORY=${BACKUPS}\nRESTIC_PASSWORD=${randomBytes(24).toString("hex")}\n`,
    { mode: 0o600 }
  );

  const volume = await volumesHere();

  const at = await sudoSays(
    "docker",
    "volume",
    "inspect",
    "--format",
    "{{.Mountpoint}}",
    volume
  );

  const made = "create table kept (word text); insert into kept values ('yes')";
  await asRoot("no database", "sqlite3", `${at}/app.db`, made);
  await asRoot("no link", "ln", "-s", "/etc/shadow", `${at}/link`);
  await asRoot("no backups", "install", "-d", "-m", "700", BACKUPS);
  await asRoot(
    "no env",
    "install",
    "-D",
    "-m",
    "600",
    env,
    "/etc/devbox/backup/env"
  );

  const asked = await postJson(
    hub.base,
    onMachine("backup-project"),
    { project: PROJECT },
    hub.cookie
  );

  check(
    asked.status === 202,
    "a person starts a backup of its data",
    `${asked.status} ${await asked.text()}`
  );
  await untilProject(
    hub,
    "the hub says the backup worked",
    ({ backup }) => backup?.running === false && backup.last.last === "ok"
  );

  const verified = await sudo("devboxd", "backup", "verify", PROJECT);
  check(verified.code === 0, "the backup verifies", verified.stderr);

  await asRoot("no restore", "devboxd", "backup", "restore", PROJECT, RESTORED);

  const word = await sudoSays(
    "sqlite3",
    `${RESTORED}${at}/app.db`,
    "select word from kept"
  );

  const starts = await sudoSays("cat", `${RESTORED}${at}/starts`);
  const link = await sudoSays("readlink", `${RESTORED}${at}/link`);

  check(
    word === "yes" && starts.startsWith("started") && link === "/etc/shadow",
    "a restore has its database and its files, and a link as a link",
    `${word} ${starts} ${link}`
  );
};

const checkRemoval = async ({ base, cookie }: Hub) => {
  const removed = await fetch(
    `${base}${onMachine("project")}?project=${PROJECT}`,
    { method: "DELETE", headers: { cookie } }
  );

  check(
    removed.status === 200,
    "a person removes the project",
    `${removed.status} ${await removed.text()}`
  );

  const containers = await sudoSays(
    "docker",
    "ps",
    "--all",
    "--quiet",
    "--filter",
    `label=devbox.project=${PROJECT}`
  );

  const volumes = await volumesHere();

  check(
    containers === "" && volumes !== "",
    "its containers are gone, and its data stays",
    `${containers} ${volumes}`
  );
};

const checkSecretUnsaid = async (worker: LocalWorker) => {
  const places = [
    ["the hub's output", worker.said()],
    [
      "devboxd's journal",
      await sudoSays("journalctl", "--unit", UNIT, "--no-pager"),
    ],
    [
      "devboxd's action log",
      await sudoSays("cat", "/var/log/devbox/actions.log"),
    ],
  ] as const;

  for (const [where, text] of places) {
    check(
      text !== "" && !text.includes(TOKEN),
      `${where} does not hold the secret`
    );
  }

  const inFiles = await sudoSays(
    "grep",
    "--recursive",
    "--files-with-matches",
    "--fixed-strings",
    TOKEN,
    "/etc/devbox",
    "/var/lib/devbox"
  );

  check(
    inFiles === `/etc/devbox/projects/${PROJECT}.env`,
    "of devboxd's files, only the project's env file holds the secret",
    inFiles
  );
};

const drive = async (base: string, worker: LocalWorker, work: string) => {
  const cookie = await signedInCookie(base);

  const { token: agent } = await madeOnPage(base, cookie, {
    name: AGENT,
    deploys: [{ machine: NAME, project: PROJECT }],
  });

  const hub = { agent, base, cookie };
  await startGitHost(work);
  await push(work, "First version", serving("one"));
  await install(hub);
  await setUp(hub);

  const id = await checkPrivateRepo(hub, work);
  const project = await projectOn(hub);
  await checkSecret(hub, project?.sealTo ?? "", id);
  await checkPushes(hub, work, id);
  await checkRollback(hub, id);
  await checkRestart(hub, id);
  await checkBackup(hub, work);
  await checkSecretUnsaid(worker);
  await checkRemoval(hub);
};

const cleanUp = async () => {
  await removeInstalled();

  const containers = await sudoSays(
    "docker",
    "ps",
    "--all",
    "--quiet",
    "--filter",
    `label=devbox.project=${PROJECT}`
  );

  await sudo(
    "docker",
    "rm",
    "--force",
    "--volumes",
    PROXY,
    ...containers.split("\n").filter((each) => each !== "")
  );

  const volumes = await volumesHere();

  await sudo(
    "docker",
    "volume",
    "rm",
    "--force",
    `${PROXY}-data`,
    ...volumes.split("\n").filter((each) => each !== "")
  );
  await sudo("userdel", "--remove", GIT_USER);
  await sudo("rm", "-rf", GIT_HOME, BACKUPS, RESTORED);
};

await exitUnlessInstallable("server");

const taken = [
  ...[GIT_HOME, BACKUPS, RESTORED].filter((each) => existsSync(each)),
  (await stdoutOf(["id", "-u", GIT_USER])) === "" ? "" : `a ${GIT_USER} user`,
  await sudoSays("docker", "ps", "-aq", "--filter", `name=^${PROXY}$`),
  await volumesHere(),
].filter((each) => each !== "");

if (taken.length > 0) {
  console.error(
    `${taken.join(", ")} is here already, and the server smoke would remove it. Run it on a machine without it, such as CI's`
  );
  process.exit(1);
}

exitUnlessBuilt();

const dir = await mkdtemp(path.join(tmpdir(), "devbox-server-smoke-"));
const port = await Effect.runPromise(freePort);

const worker = await startWorker(port, {
  HUB_KEY: PEM.export({ format: "pem", type: "pkcs8" }),
});

try {
  check(worker.ready, "wrangler dev starts the Worker");
  await drive(`http://127.0.0.1:${port}`, worker, path.join(dir, "work"));
  console.log("server smoke passed");
} finally {
  await cleanUp();
  await worker.stop();
  await rm(dir, { recursive: true, force: true });
}
