import { isDeepStrictEqual } from "node:util";

import type { Answer } from "@devbox/machine/http.ts";
import { Effect, Option, Schema } from "effect";

import { machineOver, workerOver } from "../support/devboxd.ts";
import { readJson } from "../support/json.ts";
import type { Random, Search } from "./search.ts";

const API = "https://api.github.com/repos/example/web";
const VALUE = "madeUpValue";

const STATUSES = [200, 301, 403, 404, 429, 500, null] as const;

const NAMES = ["DATABASE_URL", "API_KEY", "PORT", "_x1", "SMTP_PASS"] as const;

const QUOTES = ['"', "'", "`"] as const;

const BLOCKS = [
  `${VALUE}==`,
  `${VALUE}=`,
  `  ${VALUE} = x`,
  `export ${VALUE}=`,
  "-----BEGIN PRIVATE KEY-----",
  `# ${VALUE}=`,
  "",
] as const;

const VALUES = [
  "",
  VALUE,
  `postgres://${VALUE}?a=b`,
  `"${VALUE}"`,
  `'${VALUE}' # ${VALUE}='`,
  `"${VALUE}\\"${VALUE}="`,
  `${VALUE}'s=`,
  `-----BEGIN KEY-----...`,
  `# "${VALUE}`,
  `-----BEGIN KEY-----\n${VALUE}==\n${VALUE}=\n-----END KEY-----`,
] as const;

const NOISE = [
  "",
  `# ${VALUE}=1`,
  `# don't "${VALUE}`,
  `1${VALUE}=x`,
  `${VALUE} without a sign`,
] as const;

type Step =
  | { readonly in: "env"; readonly name: string; readonly value: string }
  | {
      readonly in: "env";
      readonly name: string;
      readonly quote: string;
      readonly block: readonly string[];
    }
  | { readonly in: "env"; readonly noise: string }
  | { readonly in: "docker"; readonly line: string; readonly port: number }
  | {
      readonly in: "github";
      readonly page: number;
      readonly status: (typeof STATUSES)[number];
    }
  | { readonly in: "lines"; readonly end: string };

const envOf: (random: Random) => Step = (random) => {
  const name = random.pick(NAMES);

  if (random.chance(0.3)) {
    return { in: "env", noise: random.pick(NOISE) };
  }

  return random.chance(0.5)
    ? { name, in: "env", value: random.pick(VALUES) }
    : {
        name,
        in: "env",
        quote: random.pick(QUOTES),
        block: Array.from({ length: 1 + random.int(3) }, () =>
          random.pick(BLOCKS)
        ),
      };
};

const dockerOf: (random: Random) => Step = (random) => {
  const port = random.pick([0, 53, 3000, 8080, 65_535, 65_536]);

  return {
    port,
    in: "docker",
    line: random.pick([
      "FROM oven/bun",
      "FROM a AS b",
      `EXPOSE ${port}`,
      `expose ${port}/tcp`,
      `EXPOSE ${port}/udp`,
      `# EXPOSE ${port}`,
      "EXPOSE $PORT",
      `RUN echo EXPOSE ${port}`,
    ]),
  };
};

const PAGES = [
  API,
  `${API}/contents/?ref=trunk`,
  `${API}/contents/Dockerfile?ref=trunk`,
  `${API}/contents/.env.example?ref=trunk`,
] as const;

const REFUSED: ReadonlyMap<number | null, number> = new Map([
  [301, 404],
  [403, 429],
  [404, 404],
  [429, 429],
  [500, 502],
  [null, 502],
]);

const Said = Schema.Struct({
  branch: Schema.String,
  dockerfile: Schema.Boolean,
  env: Schema.Array(Schema.String),
  port: Schema.NullOr(Schema.Int),
});

const textOf = (step: Extract<Step, { readonly in: "env" }>) => {
  if ("noise" in step) {
    return step.noise;
  }

  return "value" in step
    ? `${step.name}=${step.value}`
    : `${step.name}=${step.quote}${step.block.join("\n")}${step.quote}`;
};

const portOf = (lines: readonly Extract<Step, { readonly in: "docker" }>[]) => {
  let found: number | null = null;

  for (const { line, port } of lines) {
    if (line.startsWith("FROM ")) {
      found = null;
    } else if (
      (line === `EXPOSE ${port}` || line === `expose ${port}/tcp`) &&
      port > 0 &&
      port < 65_536
    ) {
      found ??= port;
    }
  }

  return found;
};

/**
 * Both hubs say the same of a repo: the names its example env file sets, the first port its
 * Dockerfile's last stage exposes, or why they could not read it. No part of a value on one line, of
 * one that opens with a quote or of a key block is in either's answer. Other values over many lines
 * may give a line of theirs as a name.
 */
export const repo: Search<Step> = {
  steps: (random) => [
    ...Array.from({ length: 1 + random.int(8) }, () => envOf(random)),
    ...Array.from({ length: random.int(6) }, () => dockerOf(random)),
    ...(random.chance(0.2)
      ? [
          {
            in: "github",
            page: random.int(PAGES.length),
            status: random.pick(STATUSES),
          } as const,
        ]
      : []),
    ...(random.chance(0.3) ? [{ in: "lines", end: "\r\n" } as const] : []),
  ],

  broken: async (steps) => {
    const end = steps.some((step) => step.in === "lines") ? "\r\n" : "\n";
    const env = steps.filter((step) => step.in === "env");
    const docker = steps.filter((step) => step.in === "docker");
    const github = steps.find((step) => step.in === "github");

    const bodies = [
      JSON.stringify({ default_branch: "trunk" }),
      JSON.stringify(
        ["Dockerfile", ".env.example"].map((name) => ({ name, type: "file" }))
      ),
      docker.map(({ line }) => line).join(end),
      env.map(textOf).join("\n").replaceAll("\n", end),
    ];

    const request = (url: string) => {
      const at = PAGES.map(String).indexOf(url);
      const status = github?.page === at ? github.status : 200;

      return Effect.succeed(
        Option.map(
          Option.fromNullOr(status),
          (answered) =>
            ({
              status: answered,
              body: bodies[at] ?? "",
            }) satisfies Answer
        )
      );
    };

    const replies = await Promise.all(
      [machineOver, workerOver].map(
        async (over) =>
          await over({ request }).ask(
            "GET",
            `/api/repo?url=${encodeURIComponent("https://github.com/example/web")}`
          )
      )
    );

    const [one, other] = replies;

    if (one === undefined || !isDeepStrictEqual(one, other)) {
      return "the two hubs do not say the same";
    }

    const text = String(one.body);

    if (text.includes(VALUE)) {
      return "gave away a part of a value";
    }

    const refused =
      github === undefined ? undefined : REFUSED.get(github.status);

    if (one.status !== (refused ?? 200)) {
      return "answered with another status than it should";
    }

    if (refused !== undefined) {
      return null;
    }

    const names = env.flatMap((step) =>
      "name" in step && step.name !== "PORT" ? [step.name] : []
    );

    return isDeepStrictEqual(readJson(Said, text), {
      branch: "trunk",
      dockerfile: true,
      env: [...new Set(names)],
      port: portOf(docker),
    })
      ? null
      : "does not say what the repo's files do";
  },
};
