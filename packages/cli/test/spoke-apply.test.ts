import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { choicesOf, withChoices } from "@devbox/daemon/apply.ts";
import { OLD_SKILL_IDS } from "@devbox/machine/old-skill-ids.ts";
import { publicKeyOf, signRequest } from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Chosen, SpokeAnswer } from "@devbox/machine/vitals.ts";
import { Effect, Result, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { makeMachine, SELF } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { devbox, start, withT3 } from "./support/run.ts";
import { REFUSED_SKILLS } from "./support/skills.ts";

const ChallengeSchema = Schema.Struct({ nonce: Schema.String });
const ErrorSchema = Schema.Struct({ error: Schema.String });
const AppsFile = Schema.Struct({ apps: Schema.Array(Schema.String) });

const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);
const HERDR = "https://herdr.dev/install.sh";

const CHOICES = {
  agents: "claude",
  apps: "herdr",
  tools: "none",
  skills: null,
};

describe("the flags an apply runs devbox up with", () => {
  test("adds the three choices to flags that named none of them", () => {
    expect(withChoices(["--spoke", "--name", "edge-7"], CHOICES)).toEqual([
      "--spoke",
      "--name",
      "edge-7",
      "--agents",
      "claude",
      "--apps",
      "herdr",
      "--tools",
      "none",
    ]);
  });

  test("replaces a choice given as two words or as one, and keeps every other flag in order", () => {
    expect(
      withChoices(
        [
          "--agents",
          "codex",
          "--spoke",
          "--apps=rex,orca",
          "--tools",
          "go",
          "--name",
          "edge-7",
        ],
        CHOICES
      )
    ).toEqual([
      "--spoke",
      "--name",
      "edge-7",
      "--agents",
      "claude",
      "--apps",
      "herdr",
      "--tools",
      "none",
    ]);
  });

  test("adds the skills the hub named, in place of any the flags named, and none when it named none", () => {
    expect(
      withChoices(["--skills", "emil", "--skills=craft", "--spoke"], {
        ...CHOICES,
        skills: "grilling,tstack",
      })
    ).toEqual([
      "--spoke",
      "--agents",
      "claude",
      "--apps",
      "herdr",
      "--tools",
      "none",
      "--skills",
      "grilling,tstack",
    ]);

    expect(withChoices(["--spoke"], CHOICES)).not.toContain("--skills");
  });

  test("keeps a legacy --rex, which the --apps beside it overrides", () => {
    expect(
      withChoices(["--rex", "--spoke"], { ...CHOICES, apps: "none" })
    ).toEqual([
      "--rex",
      "--spoke",
      "--agents",
      "claude",
      "--apps",
      "none",
      "--tools",
      "none",
    ]);
  });
});

const skillsOf = (skills: string) =>
  Result.map(
    choicesOf({ agents: "none", apps: "none", tools: "none", skills }),
    (choices) => choices.skills
  );

describe("what an apply may ask for", () => {
  test("each list is rebuilt from the ids it parses to, in catalog order and once each, and the skills in the order named", () => {
    expect(
      choicesOf({
        agents: " codex , claude,codex",
        apps: "herdr,t3",
        tools: "rust,node",
        skills: "emil, tstack,emil",
      })
    ).toEqual(
      Result.succeed({
        agents: "claude,codex",
        apps: "t3,herdr",
        tools: "node,rust",
        skills: "emil,tstack",
      })
    );
  });

  test("skills are rebuilt from the refs they parse to: old ids when they are exactly a set of them, else refs", () => {
    expect(
      skillsOf(" acme/skills@two, ACME/skills@two,acme/other,grilling")
    ).toEqual(
      Result.succeed("acme/skills@two,acme/other,mattpocock/skills@grilling")
    );
    expect(skillsOf("acme/skills@two,acme/skills")).toEqual(
      Result.succeed("acme/skills")
    );
    expect(
      skillsOf(
        "emilkowalski/skills@review-animations,mattpocock/skills@grilling,emilkowalski/skills@emil-design-eng"
      )
    ).toEqual(Result.succeed("emil,grilling"));
    expect(skillsOf("emilkowalski/skills@review-animations")).toEqual(
      Result.succeed("emilkowalski/skills@review-animations")
    );
    expect(skillsOf("none")).toEqual(Result.succeed("none"));
  });

  test("no skills from a hub too old to name them asks for no change to them", () => {
    expect(
      choicesOf({ agents: "claude", apps: "none", tools: "none" })
    ).toEqual(
      Result.succeed({
        agents: "claude",
        apps: "none",
        tools: "none",
        skills: null,
      })
    );
  });

  test("a missing list, pick, an unknown id or a shell word is refused", () => {
    for (const fields of [
      { apps: "none", tools: "none" },
      { agents: "pick", apps: "none", tools: "none" },
      { agents: "claude", apps: "herdr,vim", tools: "none" },
      { agents: "claude;rm -rf ~", apps: "none", tools: "none" },
      { agents: "claude", apps: "none", tools: "$(id)" },
      { agents: "", apps: "none", tools: "none" },
      { agents: "claude", apps: "none", tools: "none", skills: "pick" },
      { agents: "claude", apps: "none", tools: "none", skills: "emil,vim" },
      { agents: "claude", apps: "none", tools: "none", skills: "emil;id" },
      { agents: "claude", apps: "none", tools: "none", skills: "" },
    ] satisfies Fields[]) {
      expect(Result.isFailure(choicesOf(fields))).toBe(true);
    }
  });

  test("a skill with a quote, a space, $, a backtick, ;, |, a newline or a leading - is refused, alone or in a list", () => {
    for (const skill of REFUSED_SKILLS) {
      for (const skills of [skill, `grilling,${skill}`]) {
        expect(
          Result.isFailure(
            choicesOf({ agents: "none", apps: "none", tools: "none", skills })
          )
        ).toBe(true);
      }
    }
  });
});

const waitForSpoke = async (err: () => string, attempts = 100) => {
  if (attempts <= 0 || err().includes("spoke:")) {
    return;
  }

  await Bun.sleep(20);
  await waitForSpoke(err, attempts - 1);
};

const up = async (m: FakeMachine, ...args: readonly string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const machineFile = (m: FakeMachine) =>
  path.join(m.home, ".config/devbox/machine.json");

const appsFile = (m: FakeMachine) =>
  path.join(m.home, ".config/devbox/apps.json");

const savedApps = (m: FakeMachine) =>
  readJson(AppsFile, readFileSync(appsFile(m), "utf-8")).apps;

const setUp = async (...args: readonly string[]) => {
  const m = makeMachine({ userBus: true });
  m.respond = (argv) =>
    argv[0] === "systemd-detect-virt"
      ? { code: 0, stdout: "kvm\n", stderr: "" }
      : undefined;

  const r = await up(
    m,
    "--spoke",
    `--trust=${KEY}`,
    "--name",
    "edge-7",
    "--no-setup",
    "--agents",
    "none",
    "--tools",
    "none",
    ...args
  );

  expect(r.code).toBe(0);

  return m;
};

const running = async (m: FakeMachine) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), `--trust=${KEY}`],
    { machine: m }
  );

  await waitForSpoke(() => spoke.err());

  return { spoke, base: `http://127.0.0.1:${port}` };
};

const apply = async (base: string, fields: Fields) => {
  const challenge = await fetch(`${base}/api/challenge`);
  const { nonce } = readJson(ChallengeSchema, await challenge.text());
  const signed = signRequest(hubKey, new Date(), nonce, "apply", fields);

  return await fetch(`${base}/api/do`, {
    method: "POST",
    headers: { "content-type": "application/json", ...signed.headers },
    body: signed.body,
  });
};

const chosenOf = async (base: string) => {
  const response = await fetch(`${base}/api/spoke`);

  return Schema.decodeUnknownSync(SpokeAnswer)(await response.text()).chosen;
};

const startedUps = (m: FakeMachine) => {
  const runs = m.calls
    .filter((argv) => argv[0] === "<detached>")
    .map((argv) => argv.slice(SELF.length + 2));

  m.processes = [];

  return runs;
};

describe("an apply a trusted hub signed", () => {
  test("runs devbox up with the machine's own flags and the new choices, and the spoke then reports them", async () => {
    const m = await setUp();

    const recorded = readJson(
      Schema.Struct({ up: Schema.Array(Schema.String) }),
      readFileSync(machineFile(m), "utf-8")
    ).up;

    const { spoke, base } = await running(m);

    try {
      expect(await chosenOf(base)).toEqual({
        agents: [],
        apps: ["t3"],
        tools: [],
        skills: [],
        skillRefs: [],
      });

      const response = await apply(base, {
        agents: "none",
        apps: "t3,herdr",
        tools: "none",
      });

      expect(response.status).toBe(202);

      const { asked, run } = Schema.decodeUnknownSync(
        Schema.Struct({ asked: Schema.Boolean, run: Schema.String })
      )(await response.json());

      expect(asked).toBe(true);
      const reportResponse = await fetch(`${base}/api/spoke`);

      const report = Schema.decodeUnknownSync(SpokeAnswer)(
        await reportResponse.text()
      );

      const reportedRun = report.runs?.[0]?.id;

      if (reportedRun === undefined) {
        throw new Error("the spoke did not report its accepted Apply run");
      }

      expect(run).toBe(reportedRun);
      expect(spoke.err()).toContain(
        "spoke: the hub asked to change what this machine has, running devbox up again"
      );

      const [flags, ...more] = startedUps(m);
      expect(more).toEqual([]);
      expect(flags).toEqual([
        ...recorded,
        "--agents",
        "none",
        "--apps",
        "t3,herdr",
        "--tools",
        "none",
      ]);

      const done = await up(m, ...(flags ?? []));
      expect(done.code).toBe(0);
      expect(
        m.calls.some((argv) => argv[0] === "curl" && argv.at(-1) === HERDR)
      ).toBe(true);
      expect(await chosenOf(base)).toEqual({
        agents: [],
        apps: ["t3", "herdr"],
        tools: [],
        skills: [],
        skillRefs: [],
      });
    } finally {
      await spoke.stop();
    }
  });

  test("an apply that names old ids runs devbox up with --skills rebuilt from them, and the spoke then reports them both ways", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const response = await apply(base, {
        agents: "none",
        apps: "t3",
        tools: "none",
        skills: " emil,grilling,emil",
      });

      expect(response.status).toBe(202);

      const [flags] = startedUps(m);
      expect(flags?.slice(-2)).toEqual(["--skills", "emil,grilling"]);

      const done = await up(m, ...(flags ?? []));
      expect(done.code).toBe(0);
      const chosen = await chosenOf(base);
      expect(chosen?.skills).toEqual(["emil", "grilling"]);
      expect(chosen?.skillRefs).toEqual([
        "emilkowalski/skills@emil-design-eng",
        "emilkowalski/skills@review-animations",
        "mattpocock/skills@grilling",
      ]);
    } finally {
      await spoke.stop();
    }
  });

  test("an apply that names refs runs devbox up with --skills rebuilt from them, and the spoke reports them as refs and its old ids as null", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const response = await apply(base, {
        agents: "none",
        apps: "t3",
        tools: "none",
        skills: "acme/skills, grilling,acme/skills@two",
      });

      expect(response.status).toBe(202);

      const [flags] = startedUps(m);
      expect(flags?.slice(-2)).toEqual([
        "--skills",
        "acme/skills,mattpocock/skills@grilling",
      ]);

      const done = await up(m, ...(flags ?? []));
      expect(done.code).toBe(0);
      const chosen = await chosenOf(base);
      expect(chosen?.skills).toBeNull();
      expect(chosen?.skillRefs).toEqual([
        "acme/skills",
        "mattpocock/skills@grilling",
      ]);
    } finally {
      await spoke.stop();
    }
  });

  test("an apply whose skills carry a shell word is refused, and starts nothing", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const statuses = await Promise.all(
        REFUSED_SKILLS.map(async (skills) => {
          const response = await apply(base, {
            agents: "none",
            apps: "t3",
            tools: "none",
            skills,
          });

          return response.status;
        })
      );

      expect(statuses).toEqual(REFUSED_SKILLS.map(() => 400));
      expect(startedUps(m)).toEqual([]);
    } finally {
      await spoke.stop();
    }
  });

  test("an apply from a hub that names no skills passes no --skills, so the machine keeps the ones it saved", async () => {
    const m = await setUp("--skills", "tstack");
    const { spoke, base } = await running(m);

    try {
      const response = await apply(base, {
        agents: "none",
        apps: "t3",
        tools: "none",
      });

      expect(response.status).toBe(202);

      const [flags] = startedUps(m);
      expect(flags).not.toContain("--skills");

      const done = await up(m, ...(flags ?? []));
      expect(done.code).toBe(0);
      const chosen = await chosenOf(base);
      expect(chosen?.skills).toEqual(["tstack"]);
    } finally {
      await spoke.stop();
    }
  });

  test("a spoke a system unit runs, without XDG_RUNTIME_DIR, gives its run the user's runtime directory, so the run starts Orca", async () => {
    const m = await setUp();
    m.env = {};
    const { spoke, base } = await running(m);

    try {
      const response = await apply(base, {
        agents: "none",
        apps: "orca",
        tools: "none",
      });

      expect(response.status).toBe(202);
      expect(m.detached.at(-1)?.env).toEqual({
        XDG_RUNTIME_DIR: "/run/user/1000",
      });

      const [flags] = startedUps(m);
      m.env = { ...m.detached.at(-1)?.env };
      const done = await up(m, ...(flags ?? []));
      expect(done.code).toBe(0);
      expect(done.err).not.toContain("skipped Orca");
      expect(m.units.get("user:orca-serve.service")).toEqual({
        active: true,
        enabled: true,
      });
    } finally {
      await spoke.stop();
    }
  });

  test("a second apply while devbox up runs starts nothing", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const fields = { agents: "claude", apps: "none", tools: "none" };
      const first = await apply(base, fields);
      const second = await apply(base, fields);
      expect([first.status, second.status]).toEqual([202, 409]);
      expect(startedUps(m)).toHaveLength(1);
    } finally {
      await spoke.stop();
    }
  });

  test("an unknown id, a shell word, pick or a missing list is refused with 400, and nothing runs", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const before = m.calls.length;

      const refused = await Promise.all(
        (
          [
            { agents: "claude", apps: "herdr,vim", tools: "none" },
            { agents: "claude;rm -rf ~", apps: "none", tools: "none" },
            { agents: "claude", apps: "none", tools: "$(id)" },
            { agents: "claude", apps: "none", tools: "node --global" },
            { agents: "pick", apps: "none", tools: "none" },
            { agents: "claude", apps: "none" },
            { agents: "claude", apps: "none", tools: "none", skills: "pick" },
            { agents: "claude", apps: "none", tools: "none", skills: "vim" },
          ] satisfies Fields[]
        ).map(async (fields) => {
          const response = await apply(base, fields);
          readJson(ErrorSchema, await response.text());

          return response.status;
        })
      );

      expect(refused).toEqual([400, 400, 400, 400, 400, 400, 400, 400]);

      expect(m.calls.slice(before)).toEqual([]);
      expect(spoke.err()).not.toContain("rm -rf");
    } finally {
      await spoke.stop();
    }
  });

  test("an apply without t3 takes T3 Code off the machine, and the spoke then reports it gone", async () => {
    const m = await setUp();
    const { spoke, base } = await running(m);

    try {
      const response = await apply(base, {
        agents: "none",
        apps: "herdr",
        tools: "none",
      });

      expect(response.status).toBe(202);

      const [flags] = startedUps(m);
      expect(flags?.slice(-6)).toEqual([
        "--agents",
        "none",
        "--apps",
        "herdr",
        "--tools",
        "none",
      ]);

      const done = await up(m, ...(flags ?? []));
      expect(done.code).toBe(0);
      expect(done.err).toContain("removed T3 Code");
      expect(m.units.get("user:t3code.service")?.active).toBe(false);
      expect(existsSync(path.join(m.home, ".local/lib/node_modules/t3"))).toBe(
        false
      );
      expect(done.err).toContain("edge-7 is set up without T3 Code");
      expect(await chosenOf(base)).toEqual({
        agents: [],
        apps: ["herdr"],
        tools: [],
        skills: [],
        skillRefs: [],
      });
    } finally {
      await spoke.stop();
    }
  });

  test("on a machine set up with the legacy --rex, dropping Rex from the hub takes it off the machine", async () => {
    const m = await setUp("--apps", "t3,rex");

    const record = readJson(
      Schema.Struct({ up: Schema.Array(Schema.String) }),
      readFileSync(machineFile(m), "utf-8")
    );

    writeFileSync(
      machineFile(m),
      JSON.stringify({
        ...JSON.parse(readFileSync(machineFile(m), "utf-8")),
        up: [...record.up, "--rex"],
      })
    );
    rmSync(appsFile(m));
    const { spoke, base } = await running(m);

    try {
      const before = await chosenOf(base);
      expect(before?.apps).toEqual(["t3", "rex"]);

      const response = await apply(base, {
        agents: "none",
        apps: "t3",
        tools: "none",
      });

      expect(response.status).toBe(202);

      const [flags] = startedUps(m);
      expect(flags).toContain("--rex");

      const calls = m.calls.length;
      const done = await up(m, ...(flags ?? []));
      expect(done.code).toBe(0);
      expect(savedApps(m)).toEqual(["t3"]);
      expect(
        m.calls
          .slice(calls)
          .some((argv) => argv[0]?.split("/").at(-1) === "rex")
      ).toBe(false);
      expect(done.err).toContain("stopped Rex Server and its start at boot");
      expect(m.rex.server).toBeNull();
      expect(existsSync(path.join(m.home, ".local/bin/rex"))).toBe(false);
    } finally {
      await spoke.stop();
    }
  });
});

const chosenAppsOn = async (m: FakeMachine) => {
  const { spoke, base } = await running(m);

  try {
    const chosen = await chosenOf(base);

    return chosen?.apps;
  } finally {
    await spoke.stop();
  }
};

describe("the apps a spoke reports as chosen", () => {
  test("on a machine that had T3 Code before it was a choice, they name it, as the next devbox up keeps it", async () => {
    const m = await setUp();
    const listed = JSON.stringify({ apps: ["herdr"] });
    writeFileSync(appsFile(m), listed);
    writeFileSync(
      path.join(m.home, ".config/devbox/installed-apps.json"),
      listed
    );
    const { spoke, base } = await running(m);

    try {
      const chosen = await chosenOf(base);
      expect(chosen?.apps).toEqual(["t3", "herdr"]);
    } finally {
      await spoke.stop();
    }
  });

  test("on a new machine they name no app, and on one set up with T3 Code they name it", async () => {
    const fresh = makeMachine({ userBus: true });
    expect(await chosenAppsOn(fresh)).toEqual([]);
    expect(await chosenAppsOn(await setUp("--apps", "none"))).toEqual([]);
    expect(await chosenAppsOn(await setUp("--apps", "t3"))).toEqual(["t3"]);
  });

  test("on a machine that got T3 Code as the default and saved no apps, they name it, as the next devbox up keeps it", async () => {
    const m = await setUp("--apps", "t3");
    rmSync(appsFile(m));
    expect(await chosenAppsOn(m)).toEqual(["t3"]);

    const recorded = readJson(
      Schema.Struct({ up: Schema.Array(Schema.String) }),
      readFileSync(machineFile(m), "utf-8")
    ).up;

    const replayed = await devbox(
      { HOME: m.home, PATH: "/usr/bin:/bin" },
      ["up", ...recorded],
      { machine: m }
    );

    expect(replayed.code).toBe(0);
    expect(savedApps(m)).toEqual(["t3"]);
    expect(await chosenAppsOn(m)).toEqual(["t3"]);
  });
});

const chosenSkillsOn = async (m: FakeMachine) => {
  const { spoke, base } = await running(m);

  try {
    const chosen = await chosenOf(base);

    return chosen?.skills;
  } finally {
    await spoke.stop();
  }
};

describe("the skills a spoke reports as chosen", () => {
  test("the old ids devbox up saved, in the order named, and none on a machine that chose none", async () => {
    expect(
      await chosenSkillsOn(await setUp("--skills", "emil,tstack"))
    ).toEqual(["emil", "tstack"]);
    expect(await chosenSkillsOn(await setUp())).toEqual([]);
  });

  test("old ids only when the refs are exactly a set of them, so a hub that reads only ids leaves the rest alone", async () => {
    const notIds = await Promise.all(
      [
        "acme/skills",
        "mattpocock/skills@grilling,emilkowalski/skills@emil-design-eng",
        "mattpocock/skills",
      ].map(
        async (skills) => await chosenSkillsOn(await setUp("--skills", skills))
      )
    );

    expect(notIds).toEqual([null, null, null]);

    expect(
      await chosenSkillsOn(
        await setUp(
          "--skills",
          "emilkowalski/skills@review-animations,emilkowalski/skills@emil-design-eng"
        )
      )
    ).toEqual(["emil"]);
  });

  test("every one on a machine an older devbox gave the whole list and that saved none, as its next devbox up keeps them", async () => {
    const m = await setUp();
    writeFileSync(path.join(m.home, ".devbox-skills"), "");

    expect(await chosenSkillsOn(m)).toEqual(OLD_SKILL_IDS.map(({ id }) => id));
    expect(OLD_SKILL_IDS).toHaveLength(11);
  });
});

describe("a hub reading what an older spoke chose", () => {
  test("keeps its agents, apps and tools, and reads its skills as not said, not as none", () => {
    expect(
      Schema.decodeUnknownSync(Chosen)({
        agents: ["claude"],
        apps: ["t3"],
        tools: ["node"],
      })
    ).toEqual({
      agents: ["claude"],
      apps: ["t3"],
      tools: ["node"],
      skills: null,
    });
  });
});
