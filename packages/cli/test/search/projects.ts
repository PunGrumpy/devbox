import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { ProjectRecordJson, releaseOf } from "@devbox/daemon/deploy/record.ts";
import type { ProjectRecord } from "@devbox/daemon/deploy/record.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { Schema } from "effect";

import type { Behaviour } from "../support/docker.ts";
import { serverWith, WEB } from "../support/projects.ts";
import { living, looksAt, troubleAt } from "./living.ts";
import type { Trouble } from "./living.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const START = Date.parse("2026-12-01T00:00:00Z");

const NAMES = ["web", "api"] as const;

const DOMAINS = ["a.example.com", "b.example.com"] as const;

const IMAGE = "ghcr.io/example/app:1";

const SECRET = "made-up-secret-in-the-env-file";

const SOURCES = ["public", "private", "image"] as const;

const PRIVATE_URL = "git@git.example.com:example/web.git";

const WORDS = [
  "build",
  "image",
  "network",
  "pull",
  "reload",
  "rename",
  "rm",
  "run",
  "stop",
  "tag",
  "update",
  "wget",
] as const;

const troubleIn = troubleAt(WORDS);

type Step =
  | { readonly do: "goes wrong"; readonly how: Trouble }
  | {
      readonly do: "settle";
      readonly name: (typeof NAMES)[number];
      readonly source: (typeof SOURCES)[number];
      readonly domain: number;
      readonly data: boolean;
    }
  | { readonly do: "deploy"; readonly name: (typeof NAMES)[number] }
  | { readonly do: "roll back"; readonly name: (typeof NAMES)[number] }
  | { readonly do: "remove"; readonly name: (typeof NAMES)[number] }
  | {
      readonly do: "push";
      readonly behaviour: Behaviour;
    }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "exits"; readonly container: number }
  | { readonly do: "goes bad"; readonly name: (typeof NAMES)[number] }
  | { readonly do: "prune" }
  | { readonly do: "reboot" };

const KINDS = [
  "settle",
  "settle",
  "settle",
  "deploy",
  "deploy",
  "roll back",
  "roll back",
  "remove",
  "push",
  "push",
  "push",
  "wait",
  "wait",
  "wait",
  "wait",
  "exits",
  "goes bad",
  "goes bad",
  "prune",
  "reboot",
] as const satisfies readonly Step["do"][];

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  settle: (random) => ({
    do: "settle",
    name: random.pick(NAMES),
    source: random.pick(SOURCES),
    domain: random.int(DOMAINS.length),
    data: random.chance(0.3),
  }),
  deploy: (random) => ({ do: "deploy", name: random.pick(NAMES) }),
  "roll back": (random) => ({ do: "roll back", name: random.pick(NAMES) }),
  remove: (random) => ({ do: "remove", name: random.pick(NAMES) }),
  push: (random) => ({
    do: "push",
    behaviour: random.pick([
      "well",
      "well",
      "well",
      "unbuildable",
      "exits",
      "answers-500",
    ]),
  }),
  wait: (random) => ({
    do: "wait",
    ms: random.pick([500, 3000, 30_000, 70_000, 300_000]),
  }),
  "goes wrong": (random) => ({ do: "goes wrong", how: troubleIn(random) }),
  exits: (random) => ({ do: "exits", container: random.int(4) }),
  "goes bad": (random) => ({ do: "goes bad", name: random.pick(NAMES) }),
  prune: () => ({ do: "prune" }),
  reboot: () => ({ do: "reboot" }),
};

const specOf = ({
  data,
  domain,
  name,
  source,
}: Extract<Step, { do: "settle" }>) => {
  const sources = {
    public: WEB.source,
    private: { ...WEB.source, url: PRIVATE_URL },
    image: { kind: "image", image: IMAGE },
  } as const;

  return {
    ...WEB,
    name,
    source: sources[source],
    domains: [DOMAINS[domain] ?? DOMAINS[0]],
    data: data ? ["/app/data"] : [],
  } satisfies ProjectSpec;
};

const DEVBOX = /^devbox-(?<name>web|api)-(?<release>\d+)$/u;

const HALF_WRITTEN = /\.tmp$|\/(?:Caddyfile|\w+\.caddy)\.[\w-]+$/u;

const SHARED_FILE =
  /^(?:seal\.json|proxy\/(?:Caddyfile|sites\/(?:web|api)\.caddy))$/u;

const nameOfLive = ({ deployment, name }: ProjectRecord) =>
  `devbox-${name}-${deployment.live}`;

const isClock = (step: Step) =>
  step.do === "goes wrong" && step.how.do === "clock is set";

const FAULTS = new Set<Step["do"]>([
  "goes wrong",
  "exits",
  "goes bad",
  "prune",
  "reboot",
]);

const filesUnder: (dir: string) => readonly string[] = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap(
        (entry) =>
          entry.isFile() ? [path.join(entry.parentPath, entry.name)] : []
      )
    : [];

const world = () => {
  const server = serverWith();
  const { docker, etc, m, state } = server;
  const dir = path.join(state, "projects");
  const answered = new Set<string>();
  let broke: string | null = null;
  let ranBefore = new Set<string>();
  let versions = 0;
  let isFaulty = false;

  const must = (holds: boolean, why: string) => {
    broke ??= holds ? null : why;
  };

  const records = () =>
    (existsSync(dir) ? readdirSync(dir) : [])
      .filter((name) => name.endsWith(".json"))
      .map((name) =>
        Schema.decodeUnknownSync(ProjectRecordJson)(
          readFileSync(path.join(dir, name), "utf-8")
        )
      );

  const runs = (name: string) => docker.containers.get(name)?.running === true;

  const targetOf = ({ name }: ProjectRecord) =>
    [...docker.sites.values()]
      .map((to) => to.split(":")[0] ?? "")
      .find((to) => DEVBOX.exec(to)?.groups?.name === name);

  const filedOf = ({ name }: ProjectRecord) => {
    const file = path.join(state, "proxy", "sites", `${name}.caddy`);

    return existsSync(file)
      ? /reverse_proxy (?<to>[^:\s]+)/u.exec(readFileSync(file, "utf-8"))
          ?.groups?.to
      : undefined;
  };

  const checkVisitorsOf = (record: ProjectRecord) => {
    const { live } = record.deployment;
    const to = targetOf(record);

    must(
      to === undefined || answered.has(to),
      "visitors were sent to a version that never answered"
    );

    if (live !== null && runs(`devbox-${record.name}-${live}`)) {
      must(
        to !== undefined,
        "visitors of a version that runs were sent nowhere"
      );
      must(
        to === undefined || runs(to),
        "visitors were sent to a version that does not run"
      );
    }
  };

  const checkVisitors = () => {
    for (const record of records().filter(({ leaving }) => !leaving)) {
      checkVisitorsOf(record);
    }
  };

  const checkStopped = (container: string) => {
    const name = DEVBOX.exec(container)?.groups?.name;
    const record = records().find((each) => each.name === name);

    must(
      record === undefined ||
        record.leaving ||
        !ranBefore.has(container) ||
        targetOf(record) !== container,
      "devboxd stopped the version visitors were on"
    );
  };

  const { answer } = m;

  m.answer = (url, request) => {
    const said = answer(url, request);

    if (said?.status === 200) {
      for (const [name, { address }] of docker.containers) {
        if (address === new URL(url).hostname) {
          answered.add(name);
        }
      }
    }

    return said;
  };

  const seeSite = (file: string) => {
    if (path.dirname(file) === path.join(state, "proxy", "sites")) {
      looks.saw(path.basename(file, ".caddy"));
    }
  };

  const box = living(
    server,
    START,
    (argv, { code }) => {
      looks.ran(argv);

      if (argv[0] === "ssh-keygen") {
        const file = argv.at(-1) ?? "";
        docker.letIn.add(readFileSync(`${file}.pub`, "utf-8").trim());
      }

      if (argv[1] === "container" && argv[2] === "stop") {
        checkStopped(argv.at(-1) ?? "");
      }

      if (argv.includes("reload") && code === 0) {
        checkVisitors();
      }

      ranBefore = new Set([...docker.containers.keys()].filter(runs));
    },
    seeSite
  );

  const looks = looksAt("devbox.project", box);

  const isBuilding = ({ deployment, name, releases }: ProjectRecord) =>
    deployment.next === null
      ? !docker.images.has(`devbox/${name}:${deployment.live}`)
      : releases[0].step === "build";

  const checkLooks = () => {
    for (const record of records()) {
      const isLate = looks.isLate(record.name);
      must(
        !isLate || record.leaving || isBuilding(record),
        "devboxd left a project alone while it waited for something else"
      );
    }
  };

  const publish = (behaviour: Behaviour) => {
    versions += 1;
    const commit = versions.toString(16).padStart(40, "0");
    const digest = `ghcr.io/example/app@sha256:${versions.toString(16).padStart(64, "0")}`;
    docker.branches.set(`${WEB.source.url}.git refs/heads/main`, commit);
    docker.branches.set(`${PRIVATE_URL} refs/heads/main`, commit);
    docker.registry.set(IMAGE, digest);
    docker.behaviours.set(commit, behaviour);
    docker.behaviours.set(digest, behaviour);
  };

  const exits = (at: number) => {
    const container = [...docker.containers]
      .filter(([name]) => runs(name) && DEVBOX.test(name))
      .at(at)?.[1];

    if (container !== undefined) {
      container.running = false;
      ranBefore = new Set([...docker.containers.keys()].filter(runs));
    }
  };

  const reboot = async () => {
    await box.stop();

    for (const container of docker.containers.values()) {
      container.running = false;
    }

    docker.sites = new Map();

    for (const [name, { restart }] of docker.containers) {
      if (restart === "unless-stopped") {
        m.respond(["docker", "container", "start", name]);
      }
    }

    await box.start();
  };

  const prune = () => {
    const used = new Set(
      [...docker.containers.values()].map(({ image }) =>
        docker.images.get(image)
      )
    );

    for (const [name, version] of docker.images) {
      if (!used.has(version)) {
        docker.images.delete(name);
      }
    }
  };

  const checkContainers = (all: readonly ProjectRecord[]) => {
    const wanted = new Set(all.map(nameOfLive));

    must(
      [...docker.containers.keys()].every(
        (name) => !DEVBOX.test(name) || wanted.has(name)
      ),
      "a container was left behind"
    );
  };

  const checkImages = (all: readonly ProjectRecord[]) => {
    const wanted = new Set(
      all.flatMap((record) =>
        [record.deployment.live, record.deployment.kept].flatMap((id) => [
          `devbox/${record.name}:${id}`,
          releaseOf(record, id)?.of,
        ])
      )
    );

    for (const image of docker.images.keys()) {
      must(
        wanted.has(image),
        image.startsWith("devbox/")
          ? "an image of a release was left behind"
          : "an image was left behind under the name it was pulled as"
      );
    }
  };

  const checkFiles = (names: ReadonlySet<string>) => {
    const files = filesUnder(state)
      .filter((file) => !HALF_WRITTEN.test(file))
      .map((file) => path.relative(state, file));

    for (const file of files) {
      const [top = "", second = ""] = file.split("/");

      const isOfProject =
        ["keys", "projects", "watch"].includes(top) &&
        names.has(second.replace(/\.(?:json|pub)$/u, ""));

      must(
        isOfProject || SHARED_FILE.test(file),
        `a file was left behind in ${top}`
      );
    }
  };

  const checkProject = (record: ProjectRecord) => {
    const { live, next } = record.deployment;
    const to = targetOf(record);
    must(!record.leaving, "a removal never ended");
    must(next === null, "a deploy never ended");
    must(
      live === null || runs(nameOfLive(record)),
      "the live version does not run"
    );
    must(
      to === (live === null ? undefined : nameOfLive(record)),
      "visitors do not reach the live version"
    );
    must(
      to === filedOf(record),
      "the next reload would send visitors elsewhere"
    );
    must(
      isFaulty ||
        record.releases.every(
          ({ of, outcome }) =>
            outcome !== "failed" || docker.behaviours.get(of ?? "") !== "well"
        ),
      "a deploy nothing stood in the way of failed"
    );
  };

  const checkRest = () => {
    const all = records();
    const names = new Set(all.map(({ name }) => name));

    for (const record of all) {
      checkProject(record);
    }

    checkContainers(all);
    checkImages(all);
    checkFiles(names);
    must(
      [...docker.networks.keys()].every(
        (network) =>
          network.startsWith("devbox--") ||
          names.has(network.slice("devbox-".length))
      ),
      "a network was left behind"
    );
    must(
      ![...m.calls.map((argv) => argv.join(" ")), ...box.out]
        .join("\n")
        .includes(SECRET),
      "a secret is in a command or a log"
    );
  };

  const isBusy = () => {
    checkLooks();

    return records().some(
      ({ deployment, leaving }) => leaving || deployment.next !== null
    );
  };

  const by = "octocat";

  const act = async (step: Step) => {
    switch (step.do) {
      case "settle": {
        await box.ask(({ projects }) =>
          projects.settle({ by, spec: specOf(step) })
        );
        break;
      }

      case "deploy": {
        await box.ask(({ projects }) =>
          projects.deploy({ by, project: step.name, release: null })
        );
        break;
      }

      case "roll back": {
        const kept = records().find(({ name }) => name === step.name)
          ?.deployment.kept;

        if (kept !== null && kept !== undefined) {
          await box.ask(({ projects }) =>
            projects.deploy({ by, project: step.name, release: kept })
          );
        }

        break;
      }

      case "remove": {
        await box.ask(({ projects }) => projects.remove(step.name));
        break;
      }

      case "push": {
        publish(step.behaviour);
        break;
      }

      case "wait": {
        await box.pass(step.ms);
        break;
      }

      case "exits": {
        exits(step.container);
        break;
      }

      case "goes bad": {
        const newest = records().find(({ name }) => name === step.name)
          ?.releases[0].of;

        if (newest !== null && newest !== undefined) {
          docker.behaviours.set(newest, "answers-500");
        }

        break;
      }

      case "prune": {
        prune();
        break;
      }

      case "reboot": {
        await reboot();
        break;
      }

      case "goes wrong": {
        await box.goesWrong(step.how);
        break;
      }

      default: {
        return step satisfies never;
      }
    }
  };

  return {
    start: async () => {
      mkdirSync(path.join(etc, "projects"), { recursive: true });

      for (const name of NAMES) {
        writeFileSync(
          path.join(etc, "projects", `${name}.env`),
          `KEY=${SECRET}\n`,
          {
            mode: 0o600,
          }
        );
      }

      publish("well");
      await box.start();
    },
    play: async (step: Step) => {
      isFaulty ||= FAULTS.has(step.do) && !isClock(step);
      await act(step);
      checkLooks();

      return broke;
    },
    end: async () => {
      await box.heals(isBusy);
      checkRest();

      return broke;
    },
    out: box.out,
    close: async () => {
      await box.stop();
      rmSync(m.base, { recursive: true, force: true });
    },
  };
};

/**
 * Whatever is asked of a machine's projects and goes wrong meanwhile, visitors reach a version that
 * answered, the live one runs on until the next takes its place, none waits for what is done for
 * another, and once things stop going wrong
 * the machine is as the records say, with nothing left behind.
 */
export const projects: Search<Step> = {
  steps: (random) => [
    {
      do: "settle",
      name: "web",
      source: random.pick(SOURCES),
      domain: 0,
      data: false,
    },
    { do: "wait", ms: random.pick([500, 30_000]) },
    ...Array.from({ length: 4 + random.int(16) }, () =>
      STEPS[random.chance(0.35) ? "goes wrong" : random.pick(KINDS)](random)
    ),
  ],

  broken: async (steps) => {
    const { close, end, play, start } = world();

    try {
      await start();

      return (await firstBroken(steps, play)) ?? (await end());
    } finally {
      await close();
    }
  },
};
