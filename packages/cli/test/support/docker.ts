import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Ran } from "@devbox/machine/host.ts";

import { ok } from "./host.ts";
import type { FakeMachine } from "./host.ts";

/** How a version of a project or an image of a database behaves, `well` unless a test says. */
export type Behaviour =
  | "well"
  | "unbuildable"
  | "exits"
  | "answers-500"
  | "never-ready";

export interface FakeContainer {
  readonly image: string;
  readonly labels: ReadonlyMap<string, string>;
  readonly address: string;
  readonly args: readonly string[];
  running: boolean;
  /** Whether docker waits to start it again after it exited. */
  restarting: boolean;
  startedAt: string;
  restart: string;
}

/** Docker, git and Caddy, as devboxd meets them on a machine that runs projects. */
export interface FakeDocker {
  answers: boolean;
  /** Whether docker takes no container off the machine. */
  isStuck: boolean;
  /** Whether something else holds port 80, so the proxy is made and does not start. */
  portHeld: boolean;
  readonly networks: Map<string, Set<string>>;
  readonly containers: Map<string, FakeContainer>;
  /** Each image by its tag or digest, and the version it holds. */
  readonly images: Map<string, string>;
  /** The digest each image has at its registry. */
  readonly registry: Map<string, string>;
  /** The commit each branch is at, by `<url>.git refs/heads/<branch>`. */
  readonly branches: Map<string, string>;
  readonly behaviours: Map<string, Behaviour>;
  /** Each volume, and its labels. */
  readonly volumes: Map<string, ReadonlyMap<string, string>>;
  /** The deploy keys a git host lets read its private repos, each as its public half. */
  readonly letIn: Set<string>;
  /** Who may log in to each database's volume, and what PostgreSQL checks the password by, null once it is shut out. */
  readonly logins: Map<string, Map<string, string | null>>;
  /** What each login's own database holds, by the volume it is in. */
  readonly rows: Map<string, Map<string, string>>;
  /** The logins whose `pg_dump` or `pg_restore` fails. */
  readonly dumpFails: Set<string>;
  /** Whether each `pg_dump` and `pg_restore` is stopped halfway, which `docker exec` ends with 0. */
  dumpStops: boolean;
  /** Whether PostgreSQL refuses what devboxd tells it. */
  sqlFails: boolean;
  /** The domains Caddy holds a certificate for. */
  readonly certificates: Set<string>;
  /** What every container has written. */
  said: string;
  /** Where each domain goes, as the Caddyfile Caddy last loaded says. */
  sites: ReadonlyMap<string, string>;
}

type GitEnv = Readonly<Record<string, string>>;

const PROXY = "devbox-proxy";

const PORT_HELD = "Error: failed to bind host port 0.0.0.0:80";

const failed = (stderr: string, code = 1) =>
  ({ code, stderr, stdout: "" }) satisfies Ran;

const valuesOf = (args: readonly string[], flag: string) =>
  args.flatMap((arg, i) => (arg === flag ? [args[i + 1] ?? ""] : []));

const labelsIn = (args: readonly string[]) =>
  new Map(
    valuesOf(args, "--label").map((label) => {
      const [key = "", value = ""] = label.split("=", 2);

      return [key, value] as const;
    })
  );

const statusOf = (container: FakeContainer | undefined) => {
  if (container?.restarting === true) {
    return "restarting";
  }

  return container?.running === true ? "running" : "exited";
};

const filteredBy = (args: readonly string[]) => {
  const [filter = ""] = valuesOf(args, "--filter");
  const [, label = "", value] = filter.split("=");

  return (labels: ReadonlyMap<string, string>) =>
    value === undefined ? labels.has(label) : labels.get(label) === value;
};

const SITE = /^(?<domains>[^{]+) \{\n\treverse_proxy (?<to>\S+)\n\}\n$/u;

const loadedFrom = (dir: string) => {
  const sites = new Map<string, string>();
  const files = existsSync(dir) ? readdirSync(dir) : [];

  for (const file of files.filter((name) => name.endsWith(".caddy"))) {
    const groups = SITE.exec(
      readFileSync(path.join(dir, file), "utf-8")
    )?.groups;

    if (groups === undefined) {
      return null;
    }

    for (const domain of (groups.domains ?? "").split(", ")) {
      if (sites.has(domain)) {
        return null;
      }

      sites.set(domain, groups.to ?? "");
    }
  }

  return sites;
};

const remake = (rows: Map<string, string>, statements: string) => {
  const dropped = /drop database if exists (?<login>\w+) with/u.exec(statements)
    ?.groups?.login;

  if (dropped !== undefined) {
    rows.delete(dropped);
  }

  const owned = /create database (?<login>\w+) owner/u.exec(statements)?.groups
    ?.login;

  if (owned !== undefined && !rows.has(owned)) {
    rows.set(owned, "");
  }
};

/** Where this docker keeps `volume`, on a machine whose files are under `base`. */
export const mountpointIn = (base: string, volume: string) =>
  path.join(base, "docker/volumes", volume, "_data");

/** Puts docker, git and Caddy on `m`, whose devboxd keeps its state in `state`. */
export const withDocker = (m: FakeMachine, state: string) => {
  const docker: FakeDocker = {
    answers: true,
    isStuck: false,
    portHeld: false,
    networks: new Map(),
    containers: new Map(),
    images: new Map(),
    registry: new Map(),
    branches: new Map(),
    behaviours: new Map(),
    volumes: new Map(),
    letIn: new Set(),
    logins: new Map(),
    rows: new Map(),
    dumpFails: new Set(),
    dumpStops: false,
    sqlFails: false,
    certificates: new Set(),
    said: "",
    sites: new Map(),
  };

  let made = 0;

  const versionIn = (container: FakeContainer) =>
    docker.images.get(container.image) ?? "";

  const doesExit = (container: FakeContainer) =>
    docker.behaviours.get(versionIn(container)) === "exits";

  const load = () => {
    docker.sites = loadedFrom(path.join(state, "proxy", "sites")) ?? new Map();
  };

  const run = (args: readonly string[]) => {
    const [name = ""] = valuesOf(args, "--name");
    const [network] = valuesOf(args, "--network");
    const image = args.at(-1) ?? "";

    if (!(docker.images.has(image) || name === PROXY)) {
      return failed(
        args.includes("never")
          ? `Error response from daemon: No such image: ${image}`
          : `pulled ${image} from a stranger`
      );
    }

    if (docker.containers.has(name)) {
      return failed(`Error: the container name "/${name}" is already in use`);
    }

    made += 1;

    const container: FakeContainer = {
      image,
      args,
      address: `172.18.0.${made}`,
      labels: labelsIn(args),
      running: true,
      restarting: false,
      startedAt: `start-${made}`,
      restart: valuesOf(args, "--restart")[0] ?? "no",
    };

    const isHeldUp = name === PROXY && docker.portHeld;
    container.running = !(isHeldUp || doesExit(container));
    docker.containers.set(name, container);

    if (isHeldUp) {
      return failed(PORT_HELD);
    }

    if (network !== undefined) {
      docker.networks.get(network)?.add(name);
    }

    if (name === PROXY) {
      load();
    }

    return ok(`${name}\n`);
  };

  const networksOf = (name: string) =>
    [...docker.networks].flatMap(([network, members]) =>
      members.has(name) ? [network] : []
    );

  const described = (name: string) => {
    const container = docker.containers.get(name);

    return {
      State: {
        Status: statusOf(container),
        StartedAt: container?.startedAt,
        ExitCode: container?.running === true ? 0 : 3,
      },
      Config: { Labels: Object.fromEntries(container?.labels ?? []) },
      NetworkSettings: {
        Networks: Object.fromEntries(
          networksOf(name).map((network) => [
            network,
            { IPAddress: container?.address },
          ])
        ),
      },
    };
  };

  const containerTo = (verb: string, args: readonly string[]) => {
    if (verb === "inspect" && !args.includes("--format")) {
      const gone = args.filter((each) => !docker.containers.has(each));

      return {
        code: gone.length === 0 ? 0 : 1,
        stdout: JSON.stringify(
          args.flatMap((each) =>
            docker.containers.has(each) ? [described(each)] : []
          )
        ),
        stderr: gone
          .map(
            (each) => `Error response from daemon: No such container: ${each}`
          )
          .join("\n"),
      };
    }

    const name = args.at(-1) ?? "";
    const container = docker.containers.get(name);

    if (container === undefined) {
      return failed(`Error: No such container: ${name}`);
    }

    if (verb === "inspect") {
      const status = container.running ? "running" : "exited";

      return ok(`${[status, ...networksOf(name)].join(" ")}\n`);
    }

    if (verb === "start" && docker.portHeld) {
      return failed(PORT_HELD);
    }

    if (verb === "start") {
      made += 1;
      container.running = true;
      container.startedAt = `start-${made}`;
      load();
    }

    if (verb === "stop") {
      container.running = false;
    }

    if (verb === "update") {
      container.restart = valuesOf(args, "--restart")[0] ?? container.restart;
    }

    if (verb === "rm" && docker.isStuck) {
      return failed(`Error response from daemon: cannot remove ${name}`);
    }

    if (verb === "rm") {
      docker.containers.delete(name);

      for (const members of docker.networks.values()) {
        members.delete(name);
      }
    }

    return ok();
  };

  const networkTo = (verb: string, args: readonly string[]) => {
    if (verb === "create") {
      docker.networks.set(args.at(-1) ?? "", new Set());

      return ok();
    }

    const [network = "", member = ""] = args.filter(
      (arg) => !arg.startsWith("--")
    );

    const members = docker.networks.get(network);

    if (members === undefined) {
      return failed(`Error response from daemon: network ${network} not found`);
    }

    if (docker.containers.get(member)?.restarting === true) {
      return failed(
        `Error response from daemon: Container ${member} is restarting, wait until the container is running`
      );
    }

    if (verb === "connect") {
      members.add(member);
    }

    if (verb === "disconnect") {
      members.delete(member);
    }

    if (verb === "rm" && members.size > 0) {
      return failed(`Error: network ${network} has active endpoints`);
    }

    if (verb === "rm") {
      docker.networks.delete(network);
    }

    return ok();
  };

  const imageTo = (verb: string, args: readonly string[]) => {
    const image = args.at(-1) ?? "";

    if (verb === "ls" && image === "devbox/*") {
      return ok(
        [...docker.images.keys()]
          .flatMap((tag) =>
            /^devbox\/[^/@]+$/u.test(tag) ? [`${tag.replace(":", "\t")}\n`] : []
          )
          .join("")
      );
    }

    if (verb === "ls") {
      const tags = [...docker.images.keys()].filter((tag) =>
        tag.startsWith(`${image}:`)
      );

      return ok(tags.map((tag) => `${tag.slice(image.length + 1)}\n`).join(""));
    }

    const version = docker.images.get(image);

    if (version === undefined) {
      return failed(`Error response from daemon: No such image: ${image}`);
    }

    if (verb === "inspect") {
      const digest = version.slice(version.indexOf("@"));

      const names = [...docker.images]
        .flatMap(([name, held]) =>
          held === version ? [`${name.split(/[:@]/u)[0]}${digest}`] : []
        )
        .toSorted();

      return ok(`${names.join("\n")}\n`);
    }

    docker.images.delete(image);

    const [repo = ""] = image.split(/[:@]/u);

    if (image.includes("@")) {
      for (const [name, held] of docker.images) {
        if (held === version && name.startsWith(`${repo}:`)) {
          docker.images.delete(name);
        }
      }

      return ok();
    }

    const isTagged = [...docker.images].some(
      ([name, held]) => held === version && name.startsWith(`${repo}:`)
    );

    if (!isTagged && version.startsWith(`${repo}@`)) {
      docker.images.delete(version);
    }

    return ok();
  };

  const pull = (image: string) => {
    const digest = image.includes("@") ? image : docker.registry.get(image);

    if (digest === undefined) {
      return failed(`Error: manifest for ${image} not found`);
    }

    docker.images.set(image, digest);
    docker.images.set(digest, digest);

    return ok(`Pulled ${image}\n`);
  };

  const buildFrom = (args: readonly string[]) => {
    const from = args.at(-1) ?? "";

    const commit = from.startsWith("/")
      ? readFileSync(path.join(from, "Dockerfile"), "utf-8")
      : (from.split("#")[1] ?? "");

    const [tag = ""] = valuesOf(args, "--tag");

    if (docker.behaviours.get(commit) === "unbuildable") {
      return failed("ERROR: failed to solve: exit code 1");
    }

    docker.images.set(tag, commit);

    return ok(`Built ${commit}\n`);
  };

  const isReady = (name: string) => {
    const server = docker.containers.get(name);

    return server?.running === true &&
      docker.behaviours.get(versionIn(server)) !== "never-ready"
      ? ok()
      : failed("", 2);
  };

  const inPsql = (args: readonly string[], statements: string) => {
    const name = args[args.indexOf("psql") - 1] ?? "";

    if (docker.containers.get(name)?.running !== true) {
      return failed(`Error response from daemon: ${name} is not running`);
    }

    if (docker.sqlFails) {
      return failed("ERROR:  could not write to the log", 3);
    }

    const logins = docker.logins.get(name) ?? new Map<string, string | null>();
    docker.logins.set(name, logins);

    const rows = docker.rows.get(name) ?? new Map<string, string>();
    docker.rows.set(name, rows);

    if (statements.includes("select datname")) {
      return ok([...rows].map(([login]) => `${login}|100\n`).join(""));
    }

    remake(rows, statements);

    const entered =
      /alter role (?<who>\w+) with login .*password '(?<password>[^']+)'/u.exec(
        statements
      )?.groups;

    if (entered?.who !== undefined) {
      logins.set(entered.who, entered.password ?? null);
    }

    const out = /alter role (?<who>\w+) with nologin/u.exec(statements)?.groups
      ?.who;

    if (out !== undefined && logins.has(out)) {
      logins.set(out, null);
    }

    return ok();
  };

  const piped = (file: string, argv: readonly string[]) => {
    const name = argv.find((arg) => docker.rows.has(arg)) ?? "";
    const rows = docker.rows.get(name);
    const login = argv.at(-1)?.replace("--dbname=", "") ?? "";

    if (docker.containers.get(name)?.running !== true) {
      return failed("Error response from daemon: container is not running");
    }

    if (docker.dumpFails.has(login)) {
      return failed("pg_dump: error: connection to server was lost");
    }

    if (argv.includes("pg_restore") && rows?.get(login) !== "") {
      return failed("pg_restore: error: relation already exists");
    }

    const isDump = argv.includes("pg_dump");

    if (isDump) {
      writeFileSync(file, `dump of ${rows?.get(login) ?? ""}`);
    } else {
      rows?.set(login, readFileSync(file, "utf-8").replace("dump of ", ""));
    }

    const word = argv[argv.indexOf("devbox-word") + 1] ?? "";

    if (docker.dumpStops) {
      return ok();
    }

    return isDump ? { ...ok(), stderr: word } : ok(word);
  };

  const inProxy = (args: readonly string[]) => {
    if (docker.containers.get(PROXY)?.running !== true) {
      return failed(`Error: No such container: ${PROXY}`);
    }

    if (args[1] === "wget") {
      return ok(
        JSON.stringify([...docker.sites.values()].map((dial) => ({ dial })))
      );
    }

    if (args[1] === "find") {
      return ok(
        [...docker.certificates]
          .map((name) => `/data/caddy/certificates/ca/${name}/${name}.crt\n`)
          .join("")
      );
    }

    const loaded = loadedFrom(path.join(state, "proxy", "sites"));

    if (loaded === null) {
      return failed("Error: adapting config using caddyfile");
    }

    docker.sites = loaded;

    return ok();
  };

  const ps = (args: readonly string[]) => {
    const isAsked = filteredBy(args);

    return ok(
      [...docker.containers]
        .flatMap(([name, { labels }]) => (isAsked(labels) ? [`${name}\n`] : []))
        .join("")
    );
  };

  const tag = ([from = "", to = ""]: readonly string[]) => {
    docker.images.set(to, docker.images.get(from) ?? "");

    return ok();
  };

  const volumeTo = (verb: string, args: readonly string[]) => {
    if (verb === "create") {
      const name = args.at(-1) ?? "";
      docker.volumes.set(name, docker.volumes.get(name) ?? labelsIn(args));
      mkdirSync(mountpointIn(m.base, name), { recursive: true });

      return ok(`${name}\n`);
    }

    if (verb === "inspect" || verb === "rm") {
      const name = args.at(-1) ?? "";
      const labels = docker.volumes.get(name);

      if (labels === undefined) {
        return failed(
          `Error response from daemon: get ${name}: no such volume`
        );
      }

      if (verb === "rm") {
        docker.volumes.delete(name);
        docker.logins.delete(name);
        docker.rows.delete(name);
        rmSync(mountpointIn(m.base, name), { recursive: true });

        return ok(`${name}\n`);
      }

      const [format = ""] = valuesOf(args, "--format");
      const label = /Labels "(?<label>[^"]+)"/u.exec(format)?.groups?.label;

      return ok(
        `${label === undefined ? mountpointIn(m.base, name) : (labels.get(label) ?? "")}\n`
      );
    }

    const isAsked = filteredBy(args);

    return ok(
      [...docker.volumes]
        .flatMap(([name, labels]) =>
          isAsked(labels)
            ? [
                `${name}\t${labels.get("devbox.project") ?? ""}\t${labels.get("devbox.data") ?? ""}\n`,
              ]
            : []
        )
        .join("")
    );
  };

  const byName = new Map<string, (args: readonly string[]) => Ran>([
    ["ps", ps],
    ["run", run],
    ["tag", tag],
    ["build", buildFrom],
    [
      "exec",
      (args) => {
        if (args.includes("psql")) {
          return inPsql(
            args,
            m.stdin.get(["docker", "exec", ...args].join(" ")) ?? ""
          );
        }

        return args[1] === "pg_isready"
          ? isReady(args[0] ?? "")
          : inProxy(args);
      },
    ],
    ["version", () => ok("29.1.0\n")],
    ["pull", ([image = ""]) => pull(image)],
    ["container", ([verb = "", ...rest]) => containerTo(verb, rest)],
    ["image", ([verb = "", ...rest]) => imageTo(verb, rest)],
    ["network", ([verb = "", ...rest]) => networkTo(verb, rest)],
    ["volume", ([verb = "", ...rest]) => volumeTo(verb, rest)],
  ]);

  const DENIED = failed(
    "git@git.example.com: Permission denied (publickey).",
    128
  );

  const isLetIn = (url: string, env: GitEnv) => {
    const file = /-i '(?<file>[^']+)'/u.exec(env.GIT_SSH_COMMAND ?? "")?.groups
      ?.file;

    return (
      !url.startsWith("git@") ||
      (file !== undefined &&
        docker.letIn.has(readFileSync(`${file}.pub`, "utf-8").trim()))
    );
  };

  const fetched = (args: readonly string[], env: GitEnv) => {
    const [, dir = "", verb = ""] = args;

    if (verb === "init") {
      mkdirSync(path.join(dir, ".git"));
    }

    if (verb === "fetch" && !isLetIn(args.at(-2) ?? "", env)) {
      return DENIED;
    }

    if (verb === "fetch") {
      writeFileSync(path.join(dir, ".git/FETCH_HEAD"), args.at(-1) ?? "");
    }

    if (verb === "checkout") {
      writeFileSync(
        path.join(dir, "Dockerfile"),
        readFileSync(path.join(dir, ".git/FETCH_HEAD"))
      );
    }

    return ok();
  };

  const lsRemote = (args: readonly string[], env: GitEnv) => {
    const [url = "", ref = ""] = args.slice(-2);

    if (!isLetIn(url, env)) {
      return DENIED;
    }

    const listed = [...docker.branches]
      .flatMap(([at, commit]) => {
        const name = at.replace(`${url} `, "");

        return name === ref || name.endsWith(`/${ref}`)
          ? [`${commit}\t${name}\n`]
          : [];
      })
      .toReversed();

    return listed.length === 0 ? failed("", 2) : ok(listed.join(""));
  };

  const command = ([program, ...args]: readonly string[], env: GitEnv = {}) => {
    if (program === "git") {
      return args.includes("ls-remote")
        ? lsRemote(args, env)
        : fetched(args, env);
    }

    if (program === "ssh-keygen") {
      const [file = ""] = valuesOf(args, "-f");
      made += 1;
      writeFileSync(file, "the private half", { mode: 0o600 });
      writeFileSync(
        `${file}.pub`,
        `ssh-ed25519 key-${made} ${valuesOf(args, "-C")[0]}\n`
      );

      return ok();
    }

    if (program !== "docker") {
      return;
    }

    if (
      args[0] === "build" &&
      args.at(-1)?.startsWith("/") === true &&
      env.GIT_DIR !== "/dev/null"
    ) {
      return failed("git ran what the repo's own config says");
    }

    return docker.answers
      ? byName.get(args[0] ?? "")?.(args.slice(1))
      : failed("Cannot connect to the Docker daemon");
  };

  const inShell = (argv: readonly string[], env: GitEnv) => {
    const [what, first = "", ...rest] = argv.slice(3);

    if (what === "devbox-deploy") {
      const ran = command(rest, env) ?? failed("no such command");
      appendFileSync(first, ran.stdout + ran.stderr);

      return { ...ran, stdout: "", stderr: "" };
    }

    if (what === "devbox-dump") {
      return piped(first, rest);
    }

    if (what !== "devbox-logs") {
      return;
    }

    return docker.containers.has(rest[0] ?? "")
      ? ok(docker.said)
      : failed("Error: No such container");
  };

  m.respond = (argv, env = {}) => {
    if (argv[0] === "/bin/sh") {
      return inShell(argv, env);
    }

    if (argv[0] === "tail") {
      const file = argv.at(-1) ?? "";

      return existsSync(file)
        ? ok(readFileSync(file, "utf-8"))
        : failed("tail: cannot open");
    }

    return command(argv, env);
  };

  m.answer = (url) => {
    const at = new URL(url);

    const container = [...docker.containers.values()].find(
      ({ address }) => address === at.hostname
    );

    if (container?.running !== true) {
      return;
    }

    const isWell =
      docker.behaviours.get(versionIn(container)) !== "answers-500";

    return { status: isWell ? 200 : 500, body: "" };
  };

  return docker;
};
