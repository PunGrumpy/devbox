import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";

import { write } from "./files.ts";
import type { FakeMachine } from "./host.ts";
import { writeT3 } from "./t3.ts";

/** What a machine without skills says of them, but for the hash and the time. */
export const NO_SKILLS = {
  count: 0,
  unsourced: 0,
  repos: 0,
  broken: 0,
  unread: 0,
  unseen: {},
  unlisted: 0,
};

/** The folder most skills of `m` are in. */
export const sharedSkills = (m: FakeMachine) =>
  path.join(m.home, ".agents", "skills");

/** Writes a skill that an agent can read, in its own folder in `dir`. */
export const writeSkill = (dir: string, name: string, says = "Boil water.") => {
  write(
    path.join(dir, name, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${says}\n---\n\n${says}\n`
  );
};

/** Links `at` to `to`, and makes the folder the link goes in. */
export const linkTo = (at: string, to: string) => {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(to, at);
};

/** The lock file as the `skills` command writes it, with where each skill came from. */
export const writeLock = (
  m: FakeMachine,
  from: Readonly<Record<string, string>>
) => {
  write(
    path.join(m.home, ".agents", ".skill-lock.json"),
    JSON.stringify({
      version: 3,
      skills: Object.fromEntries(
        Object.entries(from).map(([name, source]) => [
          name,
          {
            source,
            sourceType: "github",
            sourceUrl: `https://github.com/${source}.git`,
            skillFolderHash: "0f1e2d3c",
          },
        ])
      ),
      dismissed: {},
    })
  );
};

/** Gives `m` a T3 Code with a Claude account for each of `homes`, by id, and the home it uses. */
export const withClaudeHomes = (
  m: FakeMachine,
  homes: Readonly<Record<string, string>>
) => {
  for (const dir of Object.values(homes)) {
    mkdirSync(dir, { recursive: true });
  }

  writeT3(path.join(m.home, ".t3"), {
    settings: {
      providerInstances: Object.fromEntries(
        Object.entries(homes).map(([id, homePath]) => [
          id,
          { config: { homePath }, driver: "claudeAgent", enabled: true },
        ])
      ),
    },
  });
};
