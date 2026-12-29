import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { exactTime } from "@/lib/activity";
import { attention, saidOf } from "@/lib/attention";
import {
  lacksRoot,
  MAKE_SHORTER,
  neverRead,
  STALE_AFTER_MS,
  staleNote,
  TOO_LONG,
} from "@/lib/host";
import { snapshotSchema } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { unknownOn } from "@/lib/topology-words";
import { machineUsage } from "@/lib/usage";

import { createDrawing } from "./support/drawing";
import { allowing, machine } from "./support/machine";
import { NO_LATENCY } from "./support/usage";

const NOW = Date.parse("2026-12-09T12:00:00.000Z");
const SINCE = "2026-12-09T09:01:00.000Z";
const LAST_READ = "2026-12-09T09:00:00.000Z";

const allowed = allowing("edge-7", "journal");

const PASSED_OVER =
  allowed.host === undefined
    ? allowed
    : {
        ...allowed,
        host: { ...allowed.host, receivedAt: LAST_READ },
        hostPassedOver: SINCE,
      };

const NEVER_READ = machine("edge-7", { hostPassedOver: SINCE });

const snapshotOf = (...machines: readonly Machine[]) =>
  ({
    cloudflare: null,
    enroll: true,
    generatedAt: new Date(NOW).toISOString(),
    history: {
      latency: {},
      sampleSeconds: 60,
      startedAt: SINCE,
      states: {},
      vitals: {},
    },
    key: null,
    latest: { t3: null, t3os: null },
    looping: {},
    machines: [...machines],
    tailscale: true,
  }) satisfies Snapshot;

const raised = (shown: Machine) =>
  attention(snapshotOf(shown), NOW).map((item) => {
    const { detail, sentence } = saidOf(item);

    return { detail, sentence, at: item.at, severity: item.severity };
  });

const { NoDaemon, StaleNote } = await import("@/components/host");
const { MachineOverview } = await import("@/components/overview");
const { draw, leave } = createDrawing();

beforeAll(() => {
  GlobalRegistrator.register({ url: "https://hub.example.com/" });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(async () => {
  await leave();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const text = () => document.body.textContent ?? "";

const overview = async (shown: Machine) => {
  await draw(
    <MachineOverview
      cloudflare={null}
      enroll
      items={attention(snapshotOf(shown), NOW)}
      latency={NO_LATENCY}
      latestT3os={null}
      machine={shown}
      month={null}
      now={NOW}
      outages={[]}
      sampled={false}
      usage={machineUsage(snapshotOf(shown), shown.name)}
    />
  );
};

describe("a machine whose report is longer than the hub reads", () => {
  test("is read from what the hub sends, and nothing is said where the hub says nothing", () => {
    const [passedOver, plain] = snapshotSchema.parse(
      structuredClone(snapshotOf(PASSED_OVER, allowed))
    ).machines;

    expect(passedOver?.hostPassedOver).toBe(SINCE);
    expect(plain?.hostPassedOver).toBeUndefined();
    expect(raised(allowed)).toEqual([]);
  });

  test("needs a look: why, what is old, what goes on and what to do, since the hub passed over the first", () => {
    expect(raised(PASSED_OVER)).toEqual([
      {
        at: SINCE,
        detail:
          "Its services, processes, projects and databases here are the last the hub read. What runs there goes on. To make the report shorter, remove projects or databases that nobody needs.",
        sentence: "Its report is longer than the 256 KiB the hub reads.",
        severity: "warning",
      },
    ]);
  });

  test("needs a look when the hub never read one, and does not claim to show an older one", () => {
    const [item, ...others] = raised(NEVER_READ);

    expect(others).toEqual([]);
    expect(item?.detail).toStartWith(
      "The hub has read nothing yet of its services, processes, projects or databases."
    );
  });

  test("raises only that it is offline once it is", () => {
    expect(
      attention(snapshotOf({ ...PASSED_OVER, state: "offline" }), NOW).map(
        ({ kind }) => kind
      )
    ).toEqual(["offline"]);
    expect(staleNote({ ...PASSED_OVER, state: "offline" }, NOW)).toStartWith(
      "Offline. "
    );
  });

  test("says over each tab how old what follows is, and why, at once and not only when it is stale", async () => {
    await draw(<StaleNote machine={PASSED_OVER} now={NOW} />);

    expect(text()).toBe(
      `Each report from the daemon on edge-7 is now ${TOO_LONG}. What follows is what it sent 3h ago, at ${exactTime(LAST_READ)}. What runs there goes on. ${MAKE_SHORTER}`
    );

    const soon = Date.parse(LAST_READ) + STALE_AFTER_MS / 2;
    expect(staleNote(PASSED_OVER, soon)).toContain(TOO_LONG);
    expect(staleNote(allowed, Date.parse("2026-12-02T12:01:00Z"))).toBeNull();
  });

  test("says it once on its Overview", async () => {
    await overview(PASSED_OVER);

    expect(text().split(TOO_LONG)).toHaveLength(2);
    expect(text()).toContain("Needs a look");
  });

  test("is not told to install the daemon it runs when the hub never read a report", async () => {
    await draw(<NoDaemon machine={NEVER_READ} />);
    expect(text()).toBe(neverRead("edge-7"));
    await leave();

    expect(lacksRoot(machine("edge-7"))).toBe(true);
    expect(lacksRoot(NEVER_READ)).toBe(false);
    expect(unknownOn(NEVER_READ)).toEqual({
      canInstall: false,
      why: neverRead("edge-7"),
    });
  });
});
