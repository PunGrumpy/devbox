import { beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import path from "node:path";

import { reportHere } from "@devbox/daemon/report.ts";
import { fitSkills, SKILLS_BYTES } from "@devbox/daemon/skills.ts";
import { fleetSnapshot, Report } from "@devbox/machine/fleet.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import {
  keepable,
  WorkspaceFrame,
  WorkspaceHalf,
} from "@devbox/machine/wire.ts";
import { agentLine, bytesOf } from "@devbox/machine/workspace.ts";
import { DateTime, Schema } from "effect";

import { crowdedMachine } from "./support/crowd.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";
import {
  linkTo,
  sharedSkills,
  withClaudeHomes,
  writeLock,
  writeSkill,
} from "./support/skill-homes.ts";
import { startSpoke } from "./support/spoke.ts";
import { halfLineOf, optionsFor } from "./support/t3.ts";

const reportFrom = async (m: FakeMachine) =>
  await runWith(
    m,
    reportHere({ ...optionsFor(m), kind: "vm", trusts: () => [] }, null)
  );

const reportIn = (frame: string) => Schema.decodeUnknownSync(Report)(frame);

const halfIn = (line: string) =>
  Schema.decodeUnknownSync(WorkspaceFrame)(line).workspace;

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

const SAID: SkillsHere = {
  rev: "0123456789ab",
  count: 1000,
  unsourced: 1000,
  repos: 100,
  broken: 1000,
  unread: 1000,
  unseen: {},
  unlisted: 0,
  readAt: "2026-12-29T18:44:47.041Z",
};

describe("what a machine says of its skills", () => {
  let full = makeMachine();

  beforeAll(() => {
    full = crowdedMachine({ accounts: 12, runs: 5, skills: 80 });

    for (const i of range(1000)) {
      writeSkill(sharedSkills(full), `skill-${i}`);
    }

    for (const i of range(12)) {
      const home = path.join(
        full.home,
        ".agent-accounts",
        `claudeAgent_team-${i}`
      );

      writeSkill(path.join(home, "skills"), `skill-${i}`);
    }
  });

  test("names every one of 12 accounts beside 1,000 skills, in at most 1,000 bytes of a half and a report", async () => {
    const { value: frame } = await reportFrom(full);
    const half = halfIn(await halfLineOf(full));
    expect(keepable(frame)).toBe(true);

    for (const skills of [reportIn(frame).skills, half.skills]) {
      expect(skills).toMatchObject({ count: 1000, unlisted: 0 });

      expect(Object.values(skills?.unseen ?? {})).toEqual(
        range(12).map(() => 999)
      );

      expect(bytesOf(JSON.stringify(skills))).toBeLessThanOrEqual(SKILLS_BYTES);
    }
  });

  test("leaves out the accounts that miss the fewest when their names are long, and counts them", () => {
    const unseen = Object.fromEntries(
      range(40).map((i) => [`${"ก".repeat(60)}${i}`, i + 1])
    );

    const fitted = fitSkills({ ...SAID, unseen }, SKILLS_BYTES, bytesOf);
    const missed = Object.values(fitted.unseen);

    expect(bytesOf(JSON.stringify(fitted))).toBeLessThanOrEqual(SKILLS_BYTES);
    expect(missed.length).toBeGreaterThan(2);
    expect(missed).toEqual(range(missed.length).map((i) => 40 - i));
    expect(fitted.unlisted).toBe(40 - missed.length);
  });

  test("keeps its counts where there is room for no account", () => {
    const some = { ...SAID, unseen: { claudeAgent: 3, claudeAgent_team: 4 } };

    expect(fitSkills(some, 0, bytesOf)).toEqual({ ...SAID, unlisted: 2 });
  });
});

const PRIVATE = "zanzibar-harbour";

const withPrivateNames = () => {
  const m = makeMachine();
  const dir = sharedSkills(m);
  const home = path.join(m.home, ".claude-team");
  withClaudeHomes(m, { claudeAgent_team: home });

  writeSkill(dir, PRIVATE, `Asks ${PRIVATE} for tea.`);
  write(path.join(dir, PRIVATE, `${PRIVATE}.md`), PRIVATE);
  writeSkill(dir, "whistle");
  write(path.join(dir, `${PRIVATE}-notes`, "notes.md"), PRIVATE);
  linkTo(path.join(dir, `${PRIVATE}-gone`), path.join(m.base, PRIVATE));
  mkdirSync(path.join(m.home, PRIVATE));
  writeSkill(path.join(home, "skills"), `${PRIVATE}-own`);

  return m;
};

const spokeSays = async (m: FakeMachine) => {
  const { base, spoke } = await startSpoke(m);

  try {
    const response = await fetch(`${base}/api/spoke`);

    return { answer: await response.text(), logged: spoke.err() };
  } finally {
    await spoke.stop();
  }
};

describe("the name of a skill", () => {
  const locks = {
    "a lock that names its repo": (m: FakeMachine) => {
      writeLock(m, { [PRIVATE]: `${PRIVATE}/skills` });
    },
    "a lock that is no JSON": (m: FakeMachine) => {
      write(path.join(m.home, ".agents", ".skill-lock.json"), `{${PRIVATE}`);
    },
  };

  for (const [what, make] of Object.entries(locks)) {
    test(`is in no byte a machine sends and no line it logs, with ${what}`, async () => {
      const m = withPrivateNames();
      make(m);

      const { err, value: frame } = await reportFrom(m);
      const half = await halfLineOf(m);
      const { answer, logged } = await spokeSays(m);

      expect(reportIn(frame).skills).toMatchObject({ count: 3, broken: 2 });
      expect(halfIn(half).skills).toMatchObject({ count: 3, broken: 2 });
      expect(answer).toContain('"broken":2');

      for (const sent of [frame, half, answer, err, logged]) {
        expect(sent).not.toContain(PRIVATE);
      }
    });
  }
});

const withOne = () => {
  const m = makeMachine();
  writeSkill(sharedSkills(m), "whistle");

  return m;
};

describe("a machine and a hub of different ages", () => {
  test("go on as before when the hub never heard of the summary", async () => {
    const m = withOne();
    const now = halfIn(await halfLineOf(m));
    const { skills, ...rest } = now;
    const { skills: _added, ...before } = WorkspaceHalf.fields;

    expect(skills?.count).toBe(1);
    expect(Schema.decodeUnknownSync(Schema.Struct(before))(now)).toEqual(rest);
  });

  test("carry it past a devboxd that never heard of it", async () => {
    const line = agentLine(await halfLineOf(withOne()));

    expect(line.kind).toBe("half");
    expect(JSON.stringify(line)).toContain("unsourced");
  });

  test("give the hub's snapshot what a report says, and nothing from one that does not say", async () => {
    const { value: frame } = await reportFrom(withOne());
    const report = reportIn(frame);
    const { skills, ...older } = report;
    const now = DateTime.makeUnsafe("2026-12-29T18:45:00.000Z");

    const machineFrom = (each: Report) =>
      fleetSnapshot([{ receivedAt: now, report: each }], now).machines[0];

    expect(skills?.count).toBe(1);
    expect(machineFrom(report)?.skills).toEqual(skills);
    expect(machineFrom(older)?.name).toBe(report.name);
    expect(machineFrom(older)?.skills).toBeUndefined();
  });
});
