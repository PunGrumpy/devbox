import { describe, expect, test } from "bun:test";

import { WANTS_KEY } from "@devbox/machine/project.ts";
import type { Project, Release } from "@devbox/machine/project.ts";
import { Option } from "effect";

import { enroll, take } from "../src/hub/enroll.ts";
import type { Kv } from "../src/hub/enroll.ts";
import { nextKept } from "../src/hub/fold.ts";
import { HISTORY_LIMIT } from "../src/hub/history.ts";
import { projectTroublesOf } from "../src/hub/project-troubles.ts";
import { dropSent, forget, keepHost, served, tick } from "../src/hub/sample.ts";
import { readIn, serialize } from "../src/hub/saved.ts";
import { sentence } from "../src/hub/watch.ts";
import { PROJECT } from "./support/devboxd.ts";
import { reporting, snapshotAt } from "./support/hubs.ts";
import { memoryKv } from "./support/kv.ts";

const T0 = Date.parse("2026-12-20T00:00:00.000Z");
const MINUTE = 60_000;

const isoAt = (minute: number) => new Date(T0 + minute * MINUTE).toISOString();

const releaseOf = (id: string, outcome: string) =>
  ({
    id,
    outcome,
    of: null,
    askedAt: isoAt(0),
    askedBy: "octocat",
    back: null,
    endedAt: outcome === "deploying" ? null : isoAt(0),
    step: null,
    why: outcome === "failed" ? "<b>words</b> of a machine" : null,
  }) satisfies Release;

const LIVE_4 = releaseOf("4", "deployed");

interface Told {
  readonly backup?: Project["backup"];
  readonly name?: string;
  readonly data?: Project["data"];
  readonly down?: string | null;
  readonly live?: string | null;
  readonly releases?: readonly Release[];
  readonly since?: string;
}

const projectOf = ({
  backup = null,
  data = PROJECT.data,
  down,
  live = "4",
  name = "web",
  releases = [LIVE_4],
  since = isoAt(-5),
}: Told = {}) =>
  ({
    ...PROJECT,
    name,
    backup,
    data,
    releases,
    deployment: { live, kept: null, next: null },
    watch: {
      since,
      up: down === undefined,
      why: down ?? null,
      days: [],
    },
  }) satisfies Project;

const UP = projectOf();
const SILENT = "nothing answered on port 3000";
const DOWN = projectOf({ down: SILENT });

const STEADY: readonly (readonly Project[])[] = Array.from(
  { length: 6 },
  () => [UP]
);

const FAILED_5 = projectOf({ releases: [releaseOf("5", "failed"), LIVE_4] });

const SAVED = projectOf({
  backup: { running: false, last: { last: "ok", at: isoAt(2) } },
});

const UNSAVED = projectOf({
  backup: {
    running: false,
    last: { last: "failed", at: isoAt(1), workedAt: null },
  },
});

const HOST = {
  root: true,
  disks: [],
  swap: null,
  processes: [],
  services: [],
  ports: [],
  updates: null,
};

const OFFLINE = null;

type Heard = readonly Project[] | typeof OFFLINE;

const workerWith = (...names: readonly string[]) => {
  const kv = memoryKv();

  for (const name of names) {
    take(kv, enroll(kv, name, T0).code, T0);
  }

  return kv;
};

const heardAt = (kv: Kv, minute: number, projects: Heard, name = "edge-7") => {
  const now = T0 + minute * MINUTE;

  if (projects !== OFFLINE) {
    keepHost(kv, name, { ...HOST, projects }, now);
  }

  return tick(
    kv,
    projects === OFFLINE ? [] : [reporting(now, name)],
    now
  ).flatMap((n) => (n.kind === "project" ? [sentence(n)] : []));
};

const said = (heard: readonly Heard[], kv = workerWith("edge-7")) =>
  heard.flatMap((projects, minute) =>
    heardAt(kv, minute, projects).map((text) => [minute, text] as const)
  );

const STOPPED = "web on edge-7 stopped answering: nothing answers on port 3000";
const AGAIN = "web on edge-7 answers again";

const RELEASE_5 =
  "Release 5 of web on edge-7 failed, and visitors stay on release 4";

const CASES: [string, Heard[], (readonly [number, string])[]][] = [
  [
    "a backup that fails is said once, and once more when one works",
    [[SAVED], [UNSAVED], [UNSAVED], [SAVED], [SAVED]],
    [
      [1, "The last backup of web on edge-7 failed"],
      [3, "Backups of web on edge-7 work again"],
    ],
  ],
  [
    "a project whose backups are taken away says nothing of them working",
    [[UNSAVED], [UP], [SAVED]],
    [[0, "The last backup of web on edge-7 failed"]],
  ],
  [
    "a project that stops answering is said once, and once more when it answers again",
    [[UP], [DOWN], [DOWN], ...STEADY, [UP]],
    [
      [1, STOPPED],
      [8, AGAIN],
    ],
  ],
  [
    "one whose machine's clock is hours ahead is said to answer again as soon as any other",
    [
      [DOWN],
      ...Array.from({ length: 7 }, () => [projectOf({ since: isoAt(600) })]),
    ],
    [
      [0, STOPPED],
      [6, AGAIN],
    ],
  ],
  [
    "one that comes and goes is said once, and once more when it has answered for 5 minutes",
    [
      [DOWN],
      [projectOf({ since: isoAt(1) })],
      [projectOf({ down: SILENT, since: isoAt(2) })],
      [projectOf({ since: isoAt(3) })],
      [projectOf({ since: isoAt(3) })],
      [projectOf({ since: isoAt(3) })],
      [projectOf({ since: isoAt(3) })],
      [projectOf({ since: isoAt(3) })],
      [projectOf({ since: isoAt(3) })],
      [projectOf({ since: isoAt(3) })],
    ],
    [
      [0, STOPPED],
      [8, AGAIN],
    ],
  ],
  [
    "one that is down when the hub first hears of it is said, so its recovery makes sense",
    [[DOWN], ...STEADY],
    [
      [0, STOPPED],
      [6, AGAIN],
    ],
  ],
  [
    "a release that failed is said once, with the one visitors stay on",
    [[UP], [FAILED_5], [FAILED_5]],
    [[1, RELEASE_5]],
  ],
  [
    "one that fails with none live says so",
    [
      [projectOf({ live: null, releases: [releaseOf("1", "deploying")] })],
      [projectOf({ live: null, releases: [releaseOf("1", "failed")] })],
    ],
    [[1, "Release 1 of web on edge-7 failed, and no release is live"]],
  ],
  [
    "one that failed before the hub first saw the project is no news, and the next one is",
    [
      [FAILED_5],
      [
        projectOf({
          releases: [
            releaseOf("6", "failed"),
            releaseOf("5", "failed"),
            LIVE_4,
          ],
        }),
      ],
    ],
    [[1, "Release 6 of web on edge-7 failed, and visitors stay on release 4"]],
  ],
  [
    "one that failed and was followed by one that went live since is no news",
    [
      [UP],
      [
        projectOf({
          live: "6",
          releases: [
            releaseOf("6", "deployed"),
            releaseOf("5", "failed"),
            LIVE_4,
          ],
        }),
      ],
    ],
    [],
  ],
  [
    "a machine that goes offline keeps what was said of its projects",
    [[UP], [DOWN], OFFLINE, OFFLINE, OFFLINE, [DOWN], ...STEADY],
    [
      [1, STOPPED],
      [11, AGAIN],
    ],
  ],
  [
    "a project that is removed while it is down is not said to answer again",
    [[DOWN], [], [UP]],
    [[0, STOPPED]],
  ],
  [
    "a project whose name no machine could hold is never mentioned",
    [[projectOf({ name: "<b>web</b>", down: SILENT })]],
    [],
  ],
];

describe("what the hub says about a machine's projects", () => {
  test.each(CASES)("%s", (_name, heard, expected) => {
    expect(said(heard)).toEqual(expected);
  });

  test.each([
    ["/healthz answered 503", ": its health path answers 503"],
    [
      "the container exited with code 137",
      ": its container exited with code 137",
    ],
    ["the container went away", ": its container is gone"],
    ["docker does not answer", ": Docker does not answer there"],
    ["<b>words</b> of a machine", ""],
    ["/healthz answered 500 @everyone", ""],
    [null, ""],
  ])("why it is down, %p, goes out in the hub's own words", (why, words) => {
    expect(said([[projectOf({ down: why })]])).toEqual([
      [0, `web on edge-7 stopped answering${words}`],
    ]);
  });

  test("two machines with a project of one name are told apart", () => {
    const kv = workerWith("edge-7", "edge-8");

    expect([heardAt(kv, 0, [DOWN]), heardAt(kv, 1, [DOWN], "edge-8")]).toEqual([
      [STOPPED],
      ["web on edge-8 stopped answering: nothing answers on port 3000"],
    ]);
  });

  test("a hub that starts again, even days later, says the recovery and not the rest again", () => {
    const at = T0 + MINUTE;
    const [machine] = snapshotAt(at).machines;

    if (machine === undefined) {
      throw new Error("no machine");
    }

    const heard = (minute: number, project: Project) => ({
      generatedAt: isoAt(minute),
      tailscale: true,
      machines: [{ ...machine, host: { disks: [], projects: [project] } }],
    });

    const { kept } = nextKept(
      {},
      heard(0, { ...FAILED_5, watch: DOWN.watch }),
      {}
    );

    const back = 3 * 24 * 60;

    const resumed = Option.getOrThrow(
      readIn(serialize(kept, isoAt(0)), T0 + back * MINUTE, HISTORY_LIMIT)
    );

    const first = nextKept(resumed, heard(back, FAILED_5), {});

    const steady = readIn(
      serialize(first.kept, isoAt(back)),
      T0 + (back + 5) * MINUTE,
      HISTORY_LIMIT
    );

    const later = nextKept(
      Option.getOrThrow(steady),
      heard(back + 5, FAILED_5),
      {}
    );

    expect(
      [first, later].map(({ notices }) =>
        notices.flatMap((n) => (n.kind === "project" ? [sentence(n)] : []))
      )
    ).toEqual([[], [AGAIN]]);
  });

  test("a hub whose last version saved nothing of backups keeps all it saved", () => {
    const { kept } = nextKept(
      {},
      {
        ...snapshotAt(T0),
        machines: snapshotAt(T0).machines.map((machine) => ({
          ...machine,
          host: { disks: [], projects: [DOWN] },
        })),
      },
      {}
    );

    const text = serialize(kept, isoAt(0));
    const older = text.replaceAll(',"backup":null', "");

    expect(older).not.toBe(text);
    expect(readIn(older, T0, HISTORY_LIMIT)).toEqual(
      readIn(text, T0, HISTORY_LIMIT)
    );
    expect(Option.isSome(readIn(older, T0, HISTORY_LIMIT))).toBe(true);
  });

  test("backups that stop are said once, two days after the last that worked, and once they work", () => {
    const kv = workerWith("edge-7");
    const from = 2 * 24 * 60;

    const heard = Array.from({ length: 90 }, (_, minute) =>
      heardAt(kv, from + minute, [SAVED]).map((text) => [minute, text] as const)
    ).flat();

    expect(heard).toEqual([
      [62, "No backup of web on edge-7 has worked for 2 days"],
    ]);
    expect(troublesIn(kv, from + 89)).toEqual({
      "edge-7": [{ project: "web", trouble: "stale", workedAt: isoAt(2) }],
    });

    const worked = projectOf({
      backup: {
        running: false,
        last: { last: "ok", at: isoAt(from + 90) },
      },
    });

    expect(heardAt(kv, from + 90, [worked])).toEqual([
      "Backups of web on edge-7 work again",
    ]);
  });

  test("a project that keeps no folder has no backups to miss", () => {
    const kv = workerWith("edge-7");

    const bare = projectOf({
      backup: { running: false, last: { last: "never" } },
      data: [],
    });

    const heard = Array.from({ length: 65 }, (_, minute) =>
      heardAt(kv, minute === 0 ? 0 : 3 * 24 * 60 + minute, [bare])
    ).flat();

    expect(heard).toEqual([]);
  });

  test("a hub on a machine, which is sent no inventory, has nothing to say", () => {
    const { kept, notices } = nextKept({}, snapshotAt(T0), {});

    expect(notices).toEqual([]);
    expect(projectTroublesOf(kept.projects)).toEqual({});
  });
});

const troublesIn = (kv: Kv, minute: number) =>
  served(kv, [reporting(T0 + minute * MINUTE)], T0 + minute * MINUTE + 1000)
    .projectTroubles;

const BOTH = projectOf({
  down: SILENT,
  releases: [releaseOf("5", "failed"), LIVE_4],
});

const LOCKED_1 = {
  ...releaseOf("1", "failed"),
  step: "build",
  why: `git could not read it: denied. ${WANTS_KEY}, if it is not there yet`,
} satisfies Release;

const privateWith = (...releases: readonly Release[]) => ({
  ...projectOf({ live: null, releases }),
  deployKey: "ssh-ed25519 made-up",
});

describe("the project troubles the page reads", () => {
  test("are what is wrong with each project, by machine, one failed before the hub saw it too", () => {
    const kv = workerWith("edge-7");
    heardAt(kv, 0, [BOTH, projectOf({ name: "api" })]);

    expect(troublesIn(kv, 0)).toEqual({
      "edge-7": [
        {
          project: "web",
          trouble: "down",
          since: isoAt(-5),
          why: "nothing answers on port 3000",
        },
        { project: "web", trouble: "failed", release: "5", live: "4" },
      ],
    });
  });

  test("leave out a private repo that waits for its key, and say nothing of it, until it fails for more", () => {
    const kv = workerWith("edge-7");

    heardAt(kv, 0, []);

    expect(heardAt(kv, 1, [privateWith(LOCKED_1)])).toEqual([]);
    expect(troublesIn(kv, 1)).toEqual({});
    expect(
      heardAt(kv, 2, [privateWith(releaseOf("2", "failed"), LOCKED_1)])
    ).toHaveLength(1);
  });

  test("name a project whose last backup failed", () => {
    const kv = workerWith("edge-7");
    heardAt(kv, 0, [UNSAVED]);

    expect(troublesIn(kv, 0)).toEqual({
      "edge-7": [
        { project: "web", trouble: "backup", at: isoAt(1), workedAt: null },
      ],
    });
  });

  test("end once the project answers and a release goes live", () => {
    const kv = workerWith("edge-7");
    heardAt(kv, 0, [BOTH]);
    heardAt(kv, 1, [
      projectOf({
        live: "6",
        releases: [releaseOf("6", "deployed"), releaseOf("5", "failed")],
      }),
    ]);

    expect(troublesIn(kv, 1)).toEqual({});
  });

  test("leave out a project as soon as it answers, before that is said", () => {
    const kv = workerWith("edge-7");
    heardAt(kv, 0, [DOWN]);

    expect(heardAt(kv, 1, [projectOf({ since: isoAt(1) })])).toEqual([]);
    expect(troublesIn(kv, 1)).toEqual({});
  });

  test("hold a time and never the machine's words in place of one", () => {
    const kv = workerWith("edge-7");
    heardAt(kv, 0, [
      projectOf({
        down: SILENT,
        since: "Sat, 19 Dec 2026 23:55:00 GMT (<b>hi</b>)",
      }),
    ]);

    expect(troublesIn(kv, 0)["edge-7"]?.[0]).toMatchObject({
      since: isoAt(-5),
    });
  });

  test("leave with a machine the hub forgets, and with an inventory it no longer sends", () => {
    const forgotten = workerWith("edge-7");
    heardAt(forgotten, 0, [BOTH]);
    forget(forgotten, "EDGE-7");

    const rejoined = workerWith("edge-7");
    heardAt(rejoined, 0, [BOTH]);
    dropSent(rejoined, "edge-7");
    tick(rejoined, [reporting(T0 + MINUTE)], T0 + MINUTE);

    expect(troublesIn(forgotten, 0)).toEqual({});
    expect(troublesIn(rejoined, 1)).toEqual({});
  });
});
