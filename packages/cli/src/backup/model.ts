import path from "node:path";

import { SourceName } from "@devbox/machine/backup-plan.ts";
import type { ManifestEntry, Source } from "@devbox/machine/backup-plan.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import type { AbsolutePath } from "@devbox/machine/paths.ts";
import { Result, Schema } from "effect";

export const RESTIC_TAG = "agent-backup";

const SourceLocation = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:~(?:\/.*)?|\$DATA(?:\/.*)?|\/.*)$/u))
);

const SourceLine = Schema.Struct({
  name: SourceName,
  location: SourceLocation,
});

export interface SourceIssue {
  readonly line: number;
  readonly why: string;
}

export interface ParsedSources {
  readonly sources: readonly Source[];
  readonly issues: readonly SourceIssue[];
}

const expand = (location: string, home: string, data: string) => {
  for (const [token, dir] of [
    ["~", home],
    ["$DATA", data],
  ] as const) {
    if (location === token) {
      return dir;
    }

    if (location.startsWith(`${token}/`)) {
      return path.join(dir, location.slice(token.length + 1));
    }
  }

  return location;
};

export const parseSources = (
  text: string,
  home: AbsolutePath,
  data: string = home
) => {
  const sources: Source[] = [];
  const issues: SourceIssue[] = [];
  text.split("\n").forEach((raw, index) => {
    const line = raw.trim();

    if (line === "" || line.startsWith("#")) {
      return;
    }

    const tokens = /^(?<name>\S+)\s+(?<location>\S.*)$/u.exec(line);

    const decoded = Schema.decodeUnknownResult(SourceLine)(
      tokens === null
        ? undefined
        : { name: tokens.groups?.name, location: tokens.groups?.location }
    );

    if (Result.isFailure(decoded)) {
      issues.push({
        line: index + 1,
        why: "expected `<name> <path>`, with a path that starts with ~, $DATA or /",
      });

      return;
    }

    const { name, location } = decoded.success;

    if (sources.some((source) => source.name === name)) {
      issues.push({ line: index + 1, why: `the name ${name} is already used` });

      return;
    }

    sources.push({ name, path: absolutePath(expand(location, home, data)) });
  });

  return { sources, issues } satisfies ParsedSources;
};

export const entriesFromStage = (
  staged: readonly string[],
  sources: readonly Source[],
  isDirectory: (source: Source) => boolean
) => {
  const entries: ManifestEntry[] = [];
  const unknown = new Set<string>();

  for (const file of staged) {
    const [name = "", ...rest] = file.split("/");
    const source = sources.find((candidate) => candidate.name === name);

    if (source === undefined) {
      unknown.add(name);
      continue;
    }

    const relative = rest.join("/");
    entries.push({
      source: name,
      path: source.path,
      relative:
        relative === path.basename(source.path) && !isDirectory(source)
          ? ""
          : relative,
    });
  }

  return { entries, unknown: [...unknown] };
};
