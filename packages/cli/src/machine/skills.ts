import { createHash } from "node:crypto";

import { Result, Schema } from "effect";

export const SKILLS_LIST_URL =
  "https://raw.githubusercontent.com/PunGrumpy/dotfiles/main/home/run_onchange_after_40-install-agent-skills.sh.tmpl";

const Source = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(
      /^(?!.*\.\.)(?:[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*|https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9_./-]+)$/u
    )
  )
);

const SkillName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/u))
);

export const SkillSource = Schema.Struct({
  repo: Source,
  skills: Schema.Array(SkillName),
});

export type SkillSource = typeof SkillSource.Type;

export interface SkillsList {
  readonly sources: readonly SkillSource[];
  readonly rejected: readonly string[];
  readonly hash: string;
}

const tokens = (line: string) => {
  const [, repo, ...rest] = line.trim().split(/\s+/u);
  const [flag, ...skills] = rest;

  if (rest.length === 0) {
    return { repo, skills: [] };
  }

  return flag === "--skill" ? { repo, skills } : undefined;
};

export const parseSkillsList = (text: string) => {
  const lines = text
    .split("\n")
    .filter((line) => line.startsWith("skill "))
    .map((line) => line.replace("git@github.com:", "https://github.com/"));

  const sources: SkillSource[] = [];
  const rejected: string[] = [];

  for (const line of lines) {
    const decoded = Schema.decodeUnknownResult(SkillSource)(tokens(line));

    if (Result.isSuccess(decoded)) {
      sources.push(decoded.success);
    } else {
      rejected.push(line);
    }
  }

  return {
    sources,
    rejected,
    hash: createHash("sha256").update(lines.join("\n")).digest("hex"),
  } satisfies SkillsList;
};

export const skillsStamp = (list: SkillsList, agents: readonly string[]) =>
  `${list.hash} ${agents.join(",")}`;

export const skillsAddArgs = (
  source: SkillSource,
  agents: readonly string[]
) => [
  "npx",
  "-y",
  "skills",
  "add",
  source.repo,
  ...(source.skills.length === 0 ? [] : ["--skill", ...source.skills]),
  "--global",
  "--yes",
  "--copy",
  "--agent",
  ...agents,
];

/** Takes skills off every agent `skills` put them on. */
export const skillsRemoveArgs = (skills: readonly string[]) => [
  "npx",
  "-y",
  "skills",
  "remove",
  ...skills,
  "--global",
  "--yes",
];
