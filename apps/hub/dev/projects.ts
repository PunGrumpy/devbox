import { createECDH } from "node:crypto";

import { z } from "zod";

import { DEPLOY_STEPS, isDeployStep } from "@/lib/projects";
import type { DeployStep, Project, Release, Watch } from "@/lib/projects";
import { isSshRepo } from "@/lib/repo";

import type { Dataset } from "./datasets";
import { worstNameOf } from "./datasets";
import { refuse } from "./refuse";

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const STALE_MS = 48 * HOUR;
const STEP_MS = 5 * SECOND;
const STUCK_MS = 24 * HOUR;
const LINE_MS = 700;
export const BACKUP_MS = 6 * SECOND;
const KEY_ADDED_MS = 20 * SECOND;
const DAYS = 30;
const DAY_CHECKS = 1440;

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_ACCEPTED = 202;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

/** What a hub may ask of a machine's projects. */
export const PROJECT_OPS = [
  "project",
  "remove-project",
  "deploy",
  "project-log",
  "project-secret",
  "backup-project",
];

const started = Math.floor(performance.timeOrigin);

const commit = (seed: string) =>
  new Bun.CryptoHasher("sha1").update(seed).digest("hex");

const digest = (seed: string) =>
  `sha256:${new Bun.CryptoHasher("sha256").update(seed).digest("hex")}`;

export const ago = (hours: number) =>
  new Date(started - hours * HOUR).toISOString();

const release = (
  project: string,
  number: number,
  hours: number,
  over: Partial<Release> = {}
) =>
  ({
    askedAt: ago(hours),
    askedBy: "made-up-user",
    back: null,
    endedAt: ago(hours - 0.02),
    id: String(number),
    of: commit(`${project}-${number}`),
    outcome: "deployed",
    step: null,
    why: null,
    ...over,
  }) satisfies Release;

const repo = (name: string) => ({
  branch: "main",
  kind: "repo",
  url: `https://github.com/example/${name}`,
});

const watched = (
  days: number,
  bad: Readonly<Record<number, number>> = {},
  over: Partial<Watch> = {}
) =>
  ({
    days: Array.from({ length: days }, (_, index) => {
      const before = days - 1 - index;

      return {
        checks: DAY_CHECKS,
        day: ago(before * 24).slice(0, 10),
        failed: bad[before] ?? 0,
      };
    }),
    since: ago(days * 24),
    up: true,
    why: null,
    ...over,
  }) satisfies Watch;

const volumeOf = (name: string, path: string) =>
  `devbox-${name}-data-${new Bun.CryptoHasher("sha256").update(path).digest("hex").slice(0, 12)}`;

const foldersIn = (name: string, ...paths: readonly string[]) =>
  paths.map((path) => ({ path, volume: volumeOf(name, path) }));

const madeUpKey = (name: string) =>
  `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMadeUpForTheFakeHubMadeUpForTheFakeHub00 devbox-${name}`;

const keyWhy = (url: string) =>
  `git could not read ${url}: git@github.com: Permission denied (publickey). Add the project's deploy key to the repo, if it is not there yet`;

const AT_REST = {
  backup: null,
  data: [],
  deployKey: null,
  sealTo: createECDH("prime256v1").generateKeys("base64url"),
  watch: watched(DAYS),
  health: "/healthz",
  machine: "edge-7",
  online: true,
  port: 3000,
  running: true,
  secrets: [],
} satisfies Partial<Project>;

const UNUSED = "/app/old-uploads";

const setTo = ({
  data,
  domains,
  health,
  name,
  port,
  source,
}: Omit<Project, "spec">) =>
  ({
    data: data.flatMap(({ path }) => (path === UNUSED ? [] : [path])),
    domains: domains.map((domain) => domain.name),
    https: domains.every(({ certificate }) => certificate !== "off"),
    health,
    name,
    port,
    source,
  }) satisfies Project["spec"];

const projects = new Map<string, Project>(
  (
    [
      {
        ...AT_REST,
        backup: { last: { at: ago(9), last: "ok" }, running: false },
        data: foldersIn("shop", "/app/uploads", "/app/search-index", UNUSED),
        deployment: { kept: "3", live: "5", next: null },
        domains: [
          { certificate: "valid", name: "shop.example.com" },
          { certificate: "waiting", name: "www.shop.example.com" },
        ],
        name: "shop",
        releases: [
          release("shop", 5, 3, { back: "2", of: commit("shop-2") }),
          release("shop", 4, 27, {
            outcome: "failed",
            step: "build",
            why: 'the build stopped at "RUN bun run build" with code 1',
          }),
          release("shop", 3, 50, { askedBy: "sam" }),
          release("shop", 2, 120, { askedBy: "agent Codex on edge-7" }),
          release("shop", 1, 400),
        ],
        secrets: ["DATABASE_URL", "PAYMENTS_KEY", "SESSION_SECRET"],
        source: { ...repo("shop"), follow: true },
        watch: watched(DAYS, { 4: 38, 19: 6 }),
      },
      {
        ...AT_REST,
        deployment: { kept: "1", live: "2", next: null },
        domains: [{ certificate: "valid", name: "docs.example.com" }],
        name: "docs",
        secrets: ["API_DATABASE_URL"],
        releases: [
          release("docs", 3, 1, {
            askedBy: "agent Codex on edge-7",
            outcome: "failed",
            step: "check",
            why: "/healthz answered 503 for 60 seconds",
          }),
          release("docs", 2, 72),
          release("docs", 1, 200),
        ],
        source: repo("docs"),
        watch: watched(8),
      },
      {
        ...AT_REST,
        backup: { last: { last: "never" }, running: false },
        data: foldersIn("api", "/data"),
        deployment: { kept: "1", live: "2", next: "3" },
        domains: [{ certificate: "valid", name: "api.example.com" }],
        name: "api",
        port: 8080,
        releases: [
          release("api", 3, 0.02, {
            endedAt: null,
            outcome: "deploying",
            step: "check",
          }),
          release("api", 2, 30),
          release("api", 1, 90),
        ],
        secrets: ["DATABASE_URL"],
        source: repo("api"),
      },
      {
        ...AT_REST,
        deployment: { kept: null, live: null, next: null },
        domains: [{ certificate: "off", name: "sandbox.example.com" }],
        name: "sandbox",
        releases: [
          release("sandbox", 1, 5, {
            of: null,
            outcome: "failed",
            step: "build",
            why: "the repo has no Dockerfile at its root",
          }),
        ],
        running: false,
        source: repo("sandbox"),
        watch: null,
      },
      {
        ...AT_REST,
        backup: { last: { at: ago(75), last: "ok" }, running: false },
        data: foldersIn("status", "/data"),
        deployment: { kept: null, live: "1", next: null },
        domains: [{ certificate: "valid", name: "status.example.org" }],
        machine: "node-8",
        name: "status",
        releases: [release("status", 1, 700, { of: digest("status-1") })],
        source: { image: "registry.example.com/status:2", kind: "image" },
      },
      {
        ...AT_REST,
        deployment: { kept: "1", live: "2", next: null },
        domains: [{ certificate: "valid", name: "inbox.example.org" }],
        machine: "lab-3",
        name: "inbox",
        online: false,
        releases: [release("inbox", 2, 48), release("inbox", 1, 300)],
        source: repo("inbox"),
      },
      {
        ...AT_REST,
        deployment: { kept: "3", live: "4", next: null },
        domains: [{ certificate: "valid", name: "blog.example.org" }],
        machine: "core-4",
        name: "blog",
        releases: [release("blog", 4, 80), release("blog", 3, 300)],
        running: false,
        source: repo("blog"),
        watch: watched(DAYS, { 0: 210 }, { since: ago(3.5), up: false }),
      },
      {
        ...AT_REST,
        deployKey: madeUpKey("intranet"),
        deployment: { kept: null, live: null, next: null },
        domains: [{ certificate: "waiting", name: "intranet.example.org" }],
        name: "intranet",
        releases: [
          release("intranet", 1, 0.3, {
            of: null,
            outcome: "failed",
            step: "build",
            why: keyWhy("git@github.com:example/intranet.git"),
          }),
        ],
        running: false,
        source: {
          branch: "main",
          kind: "repo",
          url: "git@github.com:example/intranet.git",
        },
        watch: null,
      },
      {
        ...AT_REST,
        backup: {
          last: { at: ago(20), last: "failed", workedAt: ago(44) },
          running: false,
        },
        data: foldersIn("forum", "/srv/forum"),
        deployment: { kept: "1", live: "2", next: null },
        domains: [{ certificate: "valid", name: "forum.example.org" }],
        machine: "node-8",
        name: "forum",
        releases: [release("forum", 2, 60), release("forum", 1, 400)],
        secrets: ["SESSION_SECRET"],
        source: repo("forum"),
        watch: watched(
          17,
          { 0: 42 },
          { since: ago(0.7), up: false, why: "/healthz answered 502" }
        ),
      },
    ] satisfies Omit<Project, "spec">[]
  ).map((project) => [project.name, { ...project, spec: setTo(project) }])
);

interface Deploy {
  readonly at: number;
  readonly back: boolean;
  readonly stepMs: number;
  readonly until: DeployStep | null;
}

const deploys = new Map<string, Deploy>([
  [
    "api",
    {
      at: started - 2 * STUCK_MS,
      back: false,
      stepMs: STUCK_MS,
      until: null,
    },
  ],
]);

const backups = new Map<string, number>();
const keyed = new Map<string, number>();

const WHY = {
  build: 'the build stopped at "RUN bun run build" with code 1',
  check: "/healthz answered 503 for 60 seconds",
  settle: "/healthz answered 503 once visitors reached it",
  start: "the container exited with code 1 each of the 3 times it was started",
  switch: "the proxy did not take the new address",
} satisfies Record<DeployStep, string>;

const change = (project: Project, id: string, over: Partial<Release>) =>
  project.releases.map((each) =>
    each.id === id ? { ...each, ...over } : each
  );

const visitorsHave = (
  { domains, health, https, port, source }: Project["spec"],
  certificate = "valid"
) => ({
  health,
  port,
  source,
  domains: domains.map((name) => ({
    name,
    certificate: https ? certificate : "off",
  })),
});

const wantsKey = ({ deployKey, releases }: Project) =>
  deployKey !== null && releases.length === 1;

const moved = (project: Project) => {
  const deploy = deploys.get(project.name);
  const { live, next } = project.deployment;

  if (deploy === undefined || next === null) {
    return project;
  }

  const index =
    Math.floor((Date.now() - deploy.at) / deploy.stepMs) +
    (deploy.back ? 1 : 0);

  const step = DEPLOY_STEPS[index] ?? null;

  const failedAt =
    deploy.until !== null && index > DEPLOY_STEPS.indexOf(deploy.until)
      ? deploy.until
      : null;

  if (failedAt === null && step !== null) {
    return { ...project, releases: change(project, next, { step }) };
  }

  deploys.delete(project.name);

  const endedAt = new Date().toISOString();

  return failedAt === null
    ? {
        ...project,
        ...visitorsHave(project.spec),
        data: [
          ...project.data,
          ...foldersIn(project.name, ...project.spec.data).filter(
            ({ path }) => !project.data.some((each) => each.path === path)
          ),
        ],
        deployment: { kept: live, live: next, next: null },
        releases: change(project, next, {
          endedAt,
          outcome: "deployed",
          step: null,
        }),
        running: true,
        watch: project.watch ?? watched(1),
      }
    : {
        ...project,
        deployment: { ...project.deployment, next: null },
        releases: change(project, next, {
          endedAt,
          of: wantsKey(project) ? null : (project.releases[0]?.of ?? null),
          outcome: "failed",
          step: failedAt,
          why: wantsKey(project)
            ? keyWhy(project.spec.source.url ?? "")
            : WHY[failedAt],
        }),
      };
};

const backedUp = (project: Project) => {
  const at = backups.get(project.name);

  if (at === undefined || Date.now() - at < BACKUP_MS) {
    return project;
  }

  backups.delete(project.name);

  return {
    ...project,
    backup: {
      last: { at: new Date().toISOString(), last: "ok" as const },
      running: false,
    },
  };
};

const demo = () => {
  for (const project of projects.values()) {
    projects.set(project.name, backedUp(moved(project)));
  }

  for (const [name, at] of keyed) {
    const project = projects.get(name);

    if (Date.now() < at || project?.deployment.next !== null) {
      continue;
    }

    keyed.delete(name);
    begin(project, { ...fresh(project), askedBy: "a push" });
  }

  return [...projects.values()];
};

/** What the worst case calls the shop, as long as a project's name can be. */
export const LONG_PROJECT = "customer-onboarding-eu-west-1-st";

const LONG_BRANCH =
  "feature/PLAT-1284-move-invoice-rendering-out-of-the-request-path";

const ODD_BRANCHES = new Map([
  ["api", "renovate/@types/node"],
  ["blog", "feature/c++-build"],
  ["docs", "fix/#1284-login"],
]);

const onOddBranch = (project: Project) => {
  const branch = ODD_BRANCHES.get(project.name);

  return branch === undefined
    ? project
    : ({
        ...project,
        source: { ...project.source, branch },
        spec: {
          ...project.spec,
          source: { ...project.spec.source, branch },
        },
      } satisfies Project);
};

const MAX_DOMAINS = 5;
const MAX_FOLDERS = 5;

const LONG_FOLDERS = Array.from(
  { length: MAX_FOLDERS },
  (_, index) => `/var/lib/${"customer-invoice-attachments/".repeat(3)}${index}`
);

const ENV_PARTS = ["ADYEN", "BRAINTREE", "PAYPAL", "STRIPE"] as const;

const ENV_ENDS = [
  "API_KEY",
  "CLIENT_ID",
  "CLIENT_SECRET",
  "MERCHANT_ACCOUNT",
  "WEBHOOK_SIGNING_KEY",
  "WEBHOOK_URL",
] as const;

const LONG_SECRETS = [
  "CUSTOMER_ONBOARDING_PRIMARY_READ_WRITE_DATABASE_CONNECTION_URL_1",
  "STRIPE_WEBHOOK_SIGNING_SECRET_FOR_THE_EUROPEAN_MARKETPLACE_ACCOUNT_LIVE",
  "X",
  ...ENV_PARTS.flatMap((part) =>
    ENV_ENDS.map((end) => `CUSTOMER_ONBOARDING_EU_WEST_1_${part}_${end}`)
  ),
];

const LONG_DOMAINS = [
  "xn--12c1fe0br.example.com",
  "pr-1284-customer-onboarding-invoice-rendering-eu-west-1-preview.preview.platform.example.com",
  ...[1, 2, 3].map(
    (number) =>
      `invoices-and-receipts-invoices-and-receipts-${number}.eu-west-1.staging.example.com`
  ),
];

const LONG_HEALTH = "/api/internal/v1/health/readiness/database-and-queue";

const LONG_WHY = `the build stopped at "RUN --mount=type=cache,target=/root/.cache/${"nested/".repeat(9)} bun run build --filter=@example/${LONG_PROJECT}" with code 1`;

const LONG_SOURCE = {
  branch: LONG_BRANCH,
  kind: "repo",
  url: `https://git.example.com/platform/billing/reconciliation/services/${LONG_PROJECT}.git`,
};

const HOURS_TAKEN = new Map([
  ["2", 3],
  ["3", 0],
]);

const taking = ({ askedAt, endedAt, id }: Release) => {
  const hours = HOURS_TAKEN.get(id);

  return hours === undefined
    ? endedAt
    : new Date(Date.parse(askedAt) + hours * HOUR).toISOString();
};

const CLOCK_AHEAD_HOURS = 1 / 6;

const clockAhead = (project: Project) => ({
  ...project,
  releases: project.releases.map((each, index) =>
    index === 0
      ? {
          ...each,
          askedAt: ago(-CLOCK_AHEAD_HOURS),
          endedAt: ago(-CLOCK_AHEAD_HOURS),
        }
      : each
  ),
});

const UNREAD = {
  first: [
    { line: 1, why: 'starts with "export"' },
    { line: 4, why: 'has no "="' },
    { line: 5, why: 'has no name before the "="' },
    {
      line: 9,
      why: 'needs a name of only A-Z, a-z, 0-9 and "_", with no digit first and no space in it or after it',
    },
    { line: 12, why: "is not UTF-8 text" },
  ],
  more: 27,
} satisfies Project["unreadLines"];

const UNREAD_WHY =
  'line 1 of /etc/devbox/projects/docs.env is not NAME=value: it starts with "export". 31 more lines cannot be read either';

const badlyWritten = (project: Project) => {
  if (project.name === "docs") {
    return {
      ...project,
      releases: project.releases.map((each) =>
        each.outcome === "failed"
          ? { ...each, step: "start", why: UNREAD_WHY }
          : each
      ),
      unreadLines: UNREAD,
    };
  }

  return project.name === "api"
    ? { ...project, secrets: [...project.secrets, ...project.secrets] }
    : project;
};

const worst = () =>
  demo().map((project) => {
    const elsewhere = {
      ...badlyWritten(
        onOddBranch(project.name === "status" ? clockAhead(project) : project)
      ),
      machine: worstNameOf(project.machine),
    };

    return project.name === "shop"
      ? {
          ...elsewhere,
          domains: LONG_DOMAINS.map((name, index) => ({
            certificate: index % 2 === 0 ? "waiting" : "revoked-by-the-issuer",
            name,
          })),
          health: LONG_HEALTH,
          name: LONG_PROJECT,
          releases: project.releases.map((each) => ({
            ...each,
            askedBy: "aleksandra-wisniewska-kowalczyk-dev-ops",
            endedAt: taking(each),
            why: each.why === null ? null : LONG_WHY,
          })),
          backup: { last: { last: "never" as const }, running: true },
          data: foldersIn(LONG_PROJECT, ...LONG_FOLDERS, UNUSED),
          secrets: LONG_SECRETS,
          source: LONG_SOURCE,
          spec: {
            ...project.spec,
            data: LONG_FOLDERS,
            domains: LONG_DOMAINS,
            health: LONG_HEALTH,
            name: LONG_PROJECT,
            source: { ...LONG_SOURCE, follow: true },
          },
        }
      : elsewhere;
  });

const FLEET = 240;

const many = () => {
  const each = demo();

  return Array.from({ length: FLEET }, (_, index) => index).flatMap((index) => {
    const from = each[index % each.length];
    const number = String(index + 1).padStart(3, "0");

    return from === undefined
      ? []
      : [
          {
            ...from,
            machine: `node-${number}`,
            name: `project-${number}`,
          },
        ];
  });
};

const listIn = (dataset: Dataset) => {
  switch (dataset) {
    case "worst": {
      return worst();
    }

    case "alone":
    case "apart":
    case "busy":
    case "copies":
    case "crowd":
    case "dozen":
    case "folders":
    case "empty":
    case "few":
    case "odd":
    case "quiet":
    case "together":
    case "yours": {
      return [];
    }

    case "one": {
      return demo().flatMap((project) =>
        project.name === "shop"
          ? [
              {
                ...project,
                domains: project.domains.slice(0, 1),
                releases: project.releases.slice(0, 1),
              },
            ]
          : []
      );
    }

    case "many": {
      return many();
    }

    case "demo": {
      return demo();
    }

    default: {
      return dataset satisfies never;
    }
  }
};

const REPORT_MS = SECOND;

const reports = new Map<
  Dataset,
  { readonly at: number; readonly projects: readonly Project[] }
>();

/**
 * What the fake hub deploys in `dataset`, as its machines last reported it, which is up to a second
 * behind what they do, as on a real hub.
 */
export const projectsIn = (dataset: Dataset) => {
  const last = reports.get(dataset);

  const now =
    last !== undefined && Date.now() - last.at < REPORT_MS
      ? last
      : { at: Date.now(), projects: listIn(dataset) };

  reports.set(dataset, now);

  return {
    generatedAt: new Date(now.at).toISOString(),
    projects: now.projects,
  };
};

const troublesOf = ({ backup, deployment, name, releases, watch }: Project) => {
  const ended = releases.find(({ endedAt }) => endedAt !== null);

  return [
    ...(watch?.up === false
      ? [{ project: name, since: watch.since, trouble: "down", why: watch.why }]
      : []),
    ...(ended?.outcome === "failed"
      ? [
          {
            live: deployment.live,
            project: name,
            release: ended.id,
            trouble: "failed",
          },
        ]
      : []),
    ...(backup?.last.last === "failed"
      ? [
          {
            at: backup.last.at,
            project: name,
            trouble: "backup",
            workedAt: backup.last.workedAt,
          },
        ]
      : []),
    ...(backup?.last.last === "ok" &&
    Date.now() - Date.parse(backup.last.at) > STALE_MS
      ? [{ project: name, trouble: "stale", workedAt: backup.last.at }]
      : []),
  ];
};

/** What the fake hub finds wrong with the projects of `dataset`, by machine, as a hub on Cloudflare does. */
export const troublesIn = (dataset: Dataset) =>
  Object.fromEntries(
    [
      ...Map.groupBy(projectsIn(dataset).projects, ({ machine }) => machine),
    ].flatMap(([machine, each]) => {
      const troubles = each.flatMap(troublesOf);

      return troubles.length === 0 ? [] : [[machine, troubles]];
    })
  );

const accept = (project: string, id: string) =>
  Response.json({ project, release: id }, { status: HTTP_ACCEPTED });

const stopsAt = (project: Project, back: boolean) => {
  if (wantsKey(project)) {
    return "build";
  }

  return project.name === "docs" && !back ? "check" : null;
};

const begin = (before: Project, coming: Release) => {
  const back = coming.back !== null;

  const project = {
    ...before,
    deployment: { ...before.deployment, next: coming.id },
    releases: [coming, ...before.releases].slice(0, 10),
  } satisfies Project;

  projects.set(project.name, project);

  if (wantsKey(project) && project.spec.source.follow === true) {
    keyed.set(project.name, Date.now() + KEY_ADDED_MS);
  }

  deploys.set(project.name, {
    back,
    at: Date.now(),
    stepMs: STEP_MS,
    until: stopsAt(project, back),
  });

  return accept(project.name, coming.id);
};

const fresh = (project: Pick<Project, "name" | "releases">) => {
  const number = Number(project.releases[0]?.id ?? "0") + 1;

  return {
    ...release(project.name, number, 0),
    askedAt: new Date().toISOString(),
    endedAt: null,
    outcome: "deploying",
  } satisfies Release;
};

const RUNNING = "a deploy of that project is already on its way";

const deploySchema = z.object({
  project: z.string(),
  release: z.string().optional(),
});

const deploy = (body: z.infer<typeof deploySchema>) => {
  const project = projects.get(body.project);

  if (project === undefined) {
    return refuse(HTTP_NOT_FOUND, NO_PROJECT);
  }

  const { kept, next } = project.deployment;

  if (next !== null) {
    return refuse(HTTP_CONFLICT, RUNNING);
  }

  if (body.release === undefined) {
    return begin(project, fresh(project));
  }

  const back = project.releases.find(({ id }) => id === body.release);

  return back === undefined || back.id !== kept
    ? refuse(
        HTTP_CONFLICT,
        "that release is not on this machine any more, and only the one before the live one is kept"
      )
    : begin(project, { ...fresh(project), back: back.id, of: back.of });
};

const specSchema = z.object({
  data: z.array(z.string()).max(MAX_DOMAINS),
  domains: z.array(z.string()).min(1).max(MAX_DOMAINS),
  health: z.string(),
  https: z.boolean(),
  name: z.string(),
  port: z.number(),
  source: z.object({
    branch: z.string().optional(),
    follow: z.boolean().optional(),
    image: z.string().optional(),
    kind: z.string(),
    url: z.string().optional(),
  }),
});

const NEVER_BACKED_UP = {
  last: { last: "never" },
  running: false,
} satisfies Project["backup"];

const setUp = (machine: string, spec: z.infer<typeof specSchema>) => {
  const wanted = new Set(spec.domains);

  const taken = [...projects.values()].some(
    (other) =>
      other.machine === machine &&
      other.name !== spec.name &&
      other.domains.some(({ name }) => wanted.has(name))
  );

  if (taken) {
    return refuse(
      HTTP_CONFLICT,
      "another project on this machine already answers on one of those domains"
    );
  }

  const before = projects.get(spec.name);

  if (before !== undefined && before.deployment.next !== null) {
    return refuse(HTTP_CONFLICT, RUNNING);
  }

  const project = {
    ...(before?.deployment.live === null || before === undefined
      ? {
          backup: spec.data.length === 0 ? null : NEVER_BACKED_UP,
          data: [],
          deployKey: isSshRepo(spec.source.url ?? "")
            ? madeUpKey(spec.name)
            : null,
          deployment: { kept: null, live: null, next: null },
          machine,
          name: spec.name,
          online: true,
          releases: before?.releases ?? [],
          running: false,
          sealTo: AT_REST.sealTo,
          secrets: before?.secrets ?? [],
          watch: null,
          ...visitorsHave(spec, "waiting"),
        }
      : before),
    spec,
  } satisfies Project;

  return begin(project, fresh(project));
};

const LINES = {
  build: [
    "Building 9f3c1e7 of main",
    "#1 load build definition from Dockerfile",
    "#2 FROM docker.io/oven/bun:1.4",
    "#3 COPY package.json bun.lock ./",
    "#4 RUN bun install --frozen-lockfile",
    "#5 COPY . .",
    "#6 RUN bun run build",
    "#7 exporting to image",
  ],
  check: ["Checking /healthz on port 3000"],
  settle: ["The release before it is stopped, and kept"],
  start: ["Starting the container beside the live one"],
  switch: ["Visitors go to this release"],
} satisfies Record<DeployStep, readonly string[]>;

const deployLines = (one: Release) => {
  const last = isDeployStep(one.step) ? DEPLOY_STEPS.indexOf(one.step) : -1;

  const lines = DEPLOY_STEPS.slice(
    one.back === null ? 0 : 1,
    last === -1 ? DEPLOY_STEPS.length : last + 1
  ).flatMap((step) => LINES[step]);

  if (one.outcome === "failed") {
    return [
      ...lines,
      "",
      "The container's last lines:",
      "error: cannot reach the search index",
      "",
      `Failed: ${one.why ?? ""}`,
    ];
  }

  return one.outcome === "deploying"
    ? lines.slice(
        0,
        Math.floor((Date.now() - Date.parse(one.askedAt)) / LINE_MS)
      )
    : lines;
};

const APP_LINES = [
  "listening on :3000",
  "GET /healthz 200 1ms",
  "GET / 200 14ms",
  "GET /products/42 200 31ms",
  "GET /healthz 200 1ms",
];

const LINE_MAX = 1000;

const LONG_LINES = [
  ...APP_LINES,
  `{"level":"error","msg":"could not render the invoice","stack":"${"at renderInvoice (/app/packages/invoices/dist/render.js:1284:42) ".repeat(20)}`.slice(
    0,
    LINE_MAX
  ),
  "ลูกค้า: ห้างหุ้นส่วนจำกัด ตัวอย่าง ชำระเงินแล้ว",
  "العميل: شركة المثال دفع الفاتورة",
  "お客様: 株式会社サンプル 支払い済み",
  "",
  ".",
];

const readLog = (url: URL, project: Project) => {
  const log = url.searchParams.get("log") ?? "deploy";
  const { live, next } = project.deployment;
  const newest = next ?? project.releases[0]?.id ?? "";

  const id =
    url.searchParams.get("release") ??
    (log === "app" ? (live ?? newest) : newest);

  const one = project.releases.find((each) => each.id === id);
  const appLines = project.name === LONG_PROJECT ? LONG_LINES : APP_LINES;
  const all = log === "app" ? appLines : deployLines(one ?? fresh(project));

  return Response.json({
    log,
    project,
    cut: false,
    lines: one === undefined ? [] : all,
    release: id,
  });
};

const bodyOf = async (request: Request) => {
  const body: unknown = await request.json().catch(() => null);

  return body;
};

/** The name the demo knows a project by, for one the worst case wrote. */
export const demoName = (name: string) =>
  name === LONG_PROJECT ? "shop" : name;

/** Writes a database's address to a project's env file as `env`, and says whether it was free to. */
export const putAddress = (named: string, env: string, replace: boolean) => {
  const project = projects.get(named);

  if (project === undefined || (!replace && project.secrets.includes(env))) {
    return false;
  }

  projects.set(named, {
    ...project,
    secrets: [...new Set([...project.secrets, env])].toSorted(),
  });

  return true;
};

/** Takes a database's address out of a project's env file. */
export const takeAddress = (named: string, env: string) => {
  const project = projects.get(named);

  if (project !== undefined) {
    projects.set(named, {
      ...project,
      secrets: project.secrets.filter((each) => each !== env),
    });
  }
};

const NO_PROJECT = "this machine has no project of that name";

const secretSchema = z.object({
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/u),
  project: z.string(),
  sealed: z.string().min(1).nullable(),
});

const setSecret = ({
  name,
  project: named,
  sealed,
}: z.infer<typeof secretSchema>) => {
  const project = projects.get(demoName(named));

  if (project === undefined) {
    return refuse(HTTP_NOT_FOUND, NO_PROJECT);
  }

  const others = project.secrets.filter((each) => each !== name);

  projects.set(project.name, {
    ...project,
    secrets: sealed === null ? others : [...others, name].toSorted(),
  });

  return Response.json({ name, project: named }, { status: HTTP_OK });
};

const backUp = (named: string) => {
  const project = projects.get(demoName(named));

  if (project === undefined) {
    return refuse(HTTP_NOT_FOUND, NO_PROJECT);
  }

  if (project.backup === null) {
    return refuse(
      HTTP_CONFLICT,
      "no backups of projects are set up on this machine"
    );
  }

  if (project.backup.running) {
    return refuse(HTTP_CONFLICT, "a backup of that project already runs");
  }

  backups.set(project.name, Date.now());
  projects.set(project.name, {
    ...project,
    backup: { ...project.backup, running: true },
  });

  return Response.json({ backingUp: named }, { status: HTTP_ACCEPTED });
};

/** What a machine's devboxd answers to `op` on its projects, as the hub passes it on. */
export const projectOp = async (
  request: Request,
  url: URL,
  { dataset, machine, op }: { dataset: Dataset; machine: string; op: string }
) => {
  if (op === "project-log") {
    const wanted = url.searchParams.get("project");
    const project = listIn(dataset).find(({ name }) => name === wanted);

    return project === undefined
      ? refuse(HTTP_NOT_FOUND, NO_PROJECT)
      : readLog(url, project);
  }

  if (op === "deploy") {
    const asked = deploySchema.safeParse(await bodyOf(request));

    return asked.success
      ? deploy({ ...asked.data, project: demoName(asked.data.project) })
      : refuse(HTTP_BAD_REQUEST, "a deploy names a project");
  }

  if (op === "project-secret") {
    const asked = secretSchema.safeParse(await bodyOf(request));

    return asked.success
      ? setSecret(asked.data)
      : refuse(
          HTTP_BAD_REQUEST,
          "a secret's name is letters, digits and '_', 64 at most, and its value comes sealed"
        );
  }

  if (op === "backup-project") {
    const asked = deploySchema.safeParse(await bodyOf(request));

    return asked.success
      ? backUp(asked.data.project)
      : refuse(HTTP_BAD_REQUEST, "a backup names a project");
  }

  if (request.method === "DELETE") {
    const name = url.searchParams.get("project") ?? "";
    const next = projects.get(demoName(name))?.deployment.next;

    if (next === undefined) {
      return refuse(HTTP_NOT_FOUND, NO_PROJECT);
    }

    if (next !== null) {
      return refuse(HTTP_CONFLICT, RUNNING);
    }

    projects.delete(demoName(name));

    return Response.json({ removed: name });
  }

  const spec = specSchema.safeParse(await bodyOf(request));

  return spec.success
    ? setUp(machine, { ...spec.data, name: demoName(spec.data.name) })
    : refuse(
        HTTP_BAD_REQUEST,
        "that is not a project: name, source, port, health, domains, https and data"
      );
};
