import { describe, expect, test } from "bun:test";

import { actions } from "./search/actions.ts";
import { auth } from "./search/auth.ts";
import { backupSetup } from "./search/backup-setup.ts";
import { backup } from "./search/backup.ts";
import { cloudflareLogin } from "./search/cloudflare-login.ts";
import { cloudflare } from "./search/cloudflare.ts";
import { connections } from "./search/connections.ts";
import { daemon } from "./search/daemon.ts";
import { databases, restores } from "./search/databases.ts";
import { disks } from "./search/disks.ts";
import { dotfiles } from "./search/dotfiles.ts";
import { fields } from "./search/fields.ts";
import { history } from "./search/history.ts";
import { hub } from "./search/hub.ts";
import { joining } from "./search/joining.ts";
import { kept } from "./search/kept.ts";
import { migrate } from "./search/migrate.ts";
import { people } from "./search/people.ts";
import { places } from "./search/places.ts";
import { projects } from "./search/projects.ts";
import { proxy } from "./search/proxy.ts";
import { record } from "./search/record.ts";
import { redaction } from "./search/redaction.ts";
import { repo } from "./search/repo.ts";
import { runs } from "./search/runs.ts";
import { foundBy, seeded, seedsFrom } from "./search/search.ts";
import type { Search } from "./search/search.ts";
import { settingUp } from "./search/setting-up.ts";
import { setupWaits } from "./search/setup-waits.ts";
import { signed } from "./search/signed.ts";
import { skillFolders } from "./search/skill-folders.ts";
import { skillLists } from "./search/skill-lists.ts";
import { storage } from "./search/storage.ts";
import { tools } from "./search/tools.ts";
import { up } from "./search/up.ts";
import { visitors } from "./search/visitors.ts";
import { worker } from "./search/worker.ts";
import { workspace } from "./search/workspace.ts";

const countsTo: Search<number> = {
  steps: (random) => Array.from({ length: 30 }, () => random.int(10)),
  broken: async (steps) =>
    await Promise.resolve(
      steps.filter((step) => step === 7).length >= 2 ? "two sevens" : null
    ),
};

describe("a search", () => {
  test("gives a seed the same steps each time, and another seed others", () => {
    expect(countsTo.steps(seeded(3))).toEqual(countsTo.steps(seeded(3)));
    expect(countsTo.steps(seeded(3))).not.toEqual(countsTo.steps(seeded(4)));
  });

  test("picks each of what it is given, a null too", () => {
    const { pick } = seeded(1);
    const picked = Array.from({ length: 50 }, () => pick(["a", null, "b"]));

    expect(new Set(picked)).toEqual(new Set(["a", null, "b"]));
  });

  test("leaves out every step the break does not need", async () => {
    const found = await foundBy(countsTo, seedsFrom(20));

    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found.map(({ steps }) => steps.join(" ")))).toEqual(
      new Set(["7 7"])
    );
  });
});

describe("whatever happens in between", () => {
  test("no machine is sent a tool it would refuse, none is shown as had that is not, and only devbox's come off", async () => {
    expect(await foundBy(tools, [1, 2, 5, 6, 24, 37])).toEqual([]);
  });

  test("a machine takes a request once, and only one signed for it, by a hub it trusts, in time", async () => {
    expect(await foundBy(signed, seedsFrom(150))).toEqual([]);
  });

  test("a machine does one run a hub asked for at a time, says how each ended, and records no flag of a hub it left", async () => {
    expect(await foundBy(runs, [1, 7, 98])).toEqual([]);
  });

  test("devboxd does what daemon.json allows, logs it first, and trusts no key that left", async () => {
    expect(await foundBy(daemon, [14, 34, 601, 909])).toEqual([]);
  });

  test("a machine joins its hub or lets go of it whole, whatever stopped the last enroll or uninstall", async () => {
    expect(await foundBy(joining, [2, 10, 17, 21, 36])).toEqual([]);
  });

  test("the next devbox up leaves a machine as that run alone does, and the one after changes nothing", async () => {
    expect(await foundBy(up, seedsFrom(2))).toEqual([]);
  });

  test.each([4, 16, 26, 109, 184, 204, 891, 521_904, 950_047])(
    "so it does after a new --data or --base-dir, as in seed %i",
    async (seed) => {
      expect(await foundBy(up, [seed])).toEqual([]);
    }
  );

  test("no value a hub sends becomes another word, an option or a second command", async () => {
    expect(await foundBy(fields, seedsFrom(20))).toEqual([]);
  });

  test("no secret devboxd knows and no one-time link reaches a hub from a log or a journal", async () => {
    expect(await foundBy(redaction, seedsFrom(4))).toEqual([]);
  });

  test("one backup runs at a time, none is stuck behind a dead one, and a restore stays in its folder", async () => {
    expect(await foundBy(backup, seedsFrom(10))).toEqual([]);
  });

  test("a hub's backup settings are whole on a machine or change nothing, no password is ever lost, and what was turned off stays off", async () => {
    expect(await foundBy(backupSetup, seedsFrom(12))).toEqual([]);
  });

  test("no machine is public without its WAF rule, the hub lists all it made at Cloudflare until that is gone, and a publish that stopped half way is finished or undone by the next ask", async () => {
    expect(
      await foundBy(
        cloudflare,
        [
          24, 27, 28, 40, 46, 49, 55, 59, 74, 81, 88, 110, 137, 153, 266, 376,
          588, 732, 1214, 3054,
        ]
      )
    ).toEqual([]);
  });

  test("the hub keeps the Cloudflare login its owner saved last or none, and renews it once", async () => {
    expect(await foundBy(cloudflareLogin, seedsFrom(70))).toEqual([]);
  });

  test("a session, an agent's token and a join token each open their own part of the hub, and nothing else opens any", async () => {
    expect(await foundBy(auth, [2, 5, 6, 16, 85, 237])).toEqual([]);
  });

  test("the hub on Cloudflare keeps each check once, and says each change that held once", async () => {
    expect(await foundBy(history, [8, 14, 22, 31, 56, 63])).toEqual([]);
  });

  test("the hub on a computer keeps each check at its minute, however long it slept or was stopped", async () => {
    expect(await foundBy(hub, [19, 24, 42, 5_000_756])).toEqual([]);
  });

  test("a code joins one machine once, and what the hub says and asks of a name is of its machine alone", async () => {
    expect(await foundBy(worker, seedsFrom(4))).toEqual([]);
  });

  test("a page's answer is its own press's, each press gets one, and none says that what ran did not", async () => {
    expect(await foundBy(actions, [1, 4, 138])).toEqual([]);
  });

  test("the workspace's agent, devboxd and the hub hear from each other in time, each request gets its one answer, and a broken rule closes the socket", async () => {
    expect(
      await foundBy(workspace, [10, 25, 36, 37, 58, 101, 311, 344, 714])
    ).toEqual([]);
  });

  test("a project serves its last healthy version, each deploy and removal ends, and nothing it made stays behind, wherever devboxd is killed", async () => {
    expect(await foundBy(projects, [145, 572, 765, 5680])).toEqual([]);
  });

  test("an image devboxd was killed after it pulled goes, also when its tag moved before devboxd was back", async () => {
    expect(
      await projects.broken([
        {
          do: "goes wrong",
          how: { do: "dies at", word: "pull", after: true, goesOn: false },
        },
        {
          do: "settle",
          name: "web",
          source: "image",
          domain: 0,
          data: false,
        },
        { do: "push", behaviour: "well" },
      ])
    ).toBeNull();
  });

  test.each([26, 68, 71])(
    "a database keeps its rows and its login, and leaves no image of a version it does not run: seed %i",
    async (seed) => {
      expect(await foundBy(databases, [seed])).toEqual([]);
    }
  );

  test("an update of a database ends in time when the clock goes back a day meanwhile", async () => {
    expect(
      await databases.broken([
        { do: "push", behaviour: "never-ready" },
        { do: "update", database: "main" },
        { do: "wait", ms: 30_000 },
        {
          do: "goes wrong",
          how: { do: "clock is set", ms: -24 * 60 * 60_000 },
        },
      ])
    ).toBeNull();
  });

  test("a restore brings back a whole backup or says why not, and leaves the database it came from alone", async () => {
    expect(await foundBy(restores, [29, 77, 239, 265])).toEqual([]);
  });

  test("the files of a restore devboxd was killed in go, also when the repository is down by then", async () => {
    expect(
      await restores.broken([
        { do: "write", database: "main", project: "web" },
        { do: "dump", database: "main" },
        { do: "wait", ms: 30_000 },
        {
          do: "goes wrong",
          how: { do: "dies at", word: "restore", after: true, goesOn: false },
        },
        { do: "restore", from: "main", database: "copy" },
        { do: "repository is down", down: true },
        { do: "wait", ms: 70_000 },
      ])
    ).toBeNull();
  });

  test("a client reads what T3 Code wrote as it writes it, and whichever side goes, the other is told", async () => {
    expect(await foundBy(proxy, [1, 3, 4, 128])).toEqual([]);
  });

  test("one process installs at a time, the machine says so, and what was last chosen is what stays", async () => {
    expect(await foundBy(settingUp, seedsFrom(3))).toEqual([]);
  });

  test("a machine from an older devbox keeps the agents and tools it has, and gets none that nobody asked for", async () => {
    expect(
      await foundBy(kept, [5, 7, 25, 61, 62, 98, 114, 143, 151, 698])
    ).toEqual([]);
  });

  test.each([22, 33, 44, 56, 75, 88, 94, 108, 309])(
    "a migrate that stops anywhere loses no thread and no line of a transcript, and the next one finishes it or names the talk that parted: seed %i",
    async (seed) => {
      expect(await foundBy(migrate, [seed])).toEqual([]);
    }
  );

  test("a place is what its owner saved last, in whatever order its tests end", async () => {
    expect(await foundBy(places, [43, 259, 260, 430])).toEqual([]);
  });

  test("somebody is in only as an owner last said, by hand, by the list, by an answer or by an invite", async () => {
    expect(await foundBy(people, [2, 19, 29, 186, 286, 110_384])).toEqual([]);
  });

  test("the record holds each change the hub said it wrote down, and no other", async () => {
    expect(await foundBy(record, [5, 8, 9, 10, 313])).toEqual([]);
  });

  test("a disk that fills is said once at each line and once when it is back, however it is mounted", async () => {
    expect(await foundBy(disks, [31, 42, 86, 238, 308, 476, 574])).toEqual([]);
  });

  test("what a repo says holds no part of a value from its example env file", async () => {
    expect(await foundBy(repo, seedsFrom(40))).toEqual([]);
  });

  test("a request the hub on Cloudflare cannot write whole leaves what it stored as it was", async () => {
    expect(await foundBy(storage, [6, 18, 138, 261, 386])).toEqual([]);
  });

  test("devboxd remembers a connection for 24 hours and no longer, and no closed one in the place of an open one", async () => {
    expect(await foundBy(connections, seedsFrom(30))).toEqual([]);
  });

  test("an answer holds no address of a visitor, and every other", async () => {
    expect(await foundBy(visitors, seedsFrom(40))).toEqual([]);
  });

  test("dotfiles stay in home, and no text a person wrote there is lost", async () => {
    expect(await foundBy(dotfiles, seedsFrom(20))).toEqual([]);
  });

  test("a chosen skill is in the folder after devbox up, and no skill a person made is written over", async () => {
    expect(
      await foundBy(
        skillFolders,
        [
          2, 3, 8, 10, 20, 21, 42, 49, 51, 117, 130, 218, 239, 244, 324, 7348,
          9192,
        ]
      )
    ).toEqual([]);
  });

  test("the hub holds exactly the skills of a machine, or says that it does not know", async () => {
    expect(await foundBy(skillLists, [1, 2, 21, 40])).toEqual([]);
  });

  test("a machine gets what an owner pressed for, once, and nothing else later", async () => {
    expect(await foundBy(setupWaits, [1, 2, 22, 367])).toEqual([]);
  });
});
