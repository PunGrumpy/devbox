import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import { attention } from "@/lib/attention";
import { snapshotSchema } from "@/lib/machines";
import type { Host, Machine } from "@/lib/machines";
import { parseRoute } from "@/lib/route";
import { t3osOf } from "@/lib/t3os";

import { machine } from "./support/machine";
import { elementsOf, textOf } from "./support/markup";

const AT = "2026-12-02T10:00:00Z";
const NOW = Date.parse(AT);

const OS = { id: "ubuntu", name: "Ubuntu", t3os: "0.0.5", version: "26.04" };

const UNDER = { id: "ubuntu", name: "Ubuntu", version: "26.04" };

const hostWith = (os: Host["os"]) =>
  ({
    os,
    disks: [],
    ops: [],
    ports: [],
    processes: [],
    receivedAt: AT,
    root: true,
    services: [],
    swap: null,
    updates: null,
  }) satisfies Host;

const failed = (check: string, status = "FAIL", detail = "") => ({
  check,
  detail,
  status,
});

const found = (...checks: readonly ReturnType<typeof failed>[]) => ({
  checkedAt: "2026-12-02T09:20:00Z",
  failed: [...checks],
});

const TWO_FAILED = found(
  failed("sandbox.firewall", "FAIL", "no rules are loaded"),
  failed("limits.swap", "WARN")
);

interface Latest {
  readonly t3: string | null;
  readonly t3os?: string;
}

const NEWEST: Latest = { t3: null, t3os: "0.0.8" };

const snapshotOf = (machines: readonly object[], latest = NEWEST) =>
  snapshotSchema.parse({
    latest,
    machines,
    generatedAt: AT,
    history: { sampleSeconds: 60, startedAt: AT, states: {} },
    key: null,
    tailscale: true,
  });

const drawn = (address: string, over: Partial<Machine>, latest = NEWEST) =>
  renderToStaticMarkup(
    <HubPage
      route={parseRoute(address)}
      snapshot={snapshotOf([machine("edge-7", over)], latest)}
      status="signed-in"
    />
  );

const sectionOf = (html: string) => {
  const heading = html.indexOf(">t3os</h2>");

  return heading === -1
    ? null
    : html.slice(
        html.lastIndexOf("<section", heading),
        html.indexOf("</section>", heading)
      );
};

const saidOn = (over: Partial<Machine>, latest = NEWEST) => {
  const section = sectionOf(drawn("#/machines/edge-7", over, latest));

  return section === null ? null : textOf(section);
};

const readOf = (over: Partial<Machine>, latest: string | null = "0.0.8") =>
  t3osOf(machine("edge-7", over), latest, NOW);

const itemsWith = (over: Partial<Machine>) =>
  attention(snapshotOf([machine("edge-7", over)]), NOW);

describe("a machine's Overview", () => {
  test("says that a newer t3os is out, how to get it, and what t3os doctor found, in words", () => {
    const html = drawn("#/machines/edge-7", { doctor: TWO_FAILED, os: OS });
    const section = sectionOf(html) ?? "";

    expect(textOf(section)).toStartWith(
      "t3os0.0.5, newest 0.0.8t3os 0.0.8 is out. To get it, tell an agent on the machine: Run t3os update and follow it."
    );
    expect(textOf(section)).toContain("2 checks of t3os doctor did not pass");
    expect(elementsOf(section, "li").map(({ text }) => text)).toEqual([
      "Firewallno rules are loadedFailed",
      "SwapWarning",
    ]);
    expect(
      elementsOf(section, "a").map(({ attributes }) => attributes.get("href"))
    ).toEqual(["https://github.com/pingdotgg/t3os/releases/tag/v0.0.8"]);
    expect(
      elementsOf(section, "button").map(({ attributes }) =>
        attributes.get("aria-label")
      )
    ).toEqual(["Copy Run t3os update and follow it."]);
  });

  test("says that it runs the newest and that nothing is wrong", () => {
    const said = saidOn({ doctor: found(), os: { ...OS, t3os: "0.0.8" } });

    expect(said).toStartWith("t3os0.0.8, the newest");
    expect(said).toContain("t3os doctor found nothing wrong");
    expect(said).not.toContain("is out");
  });

  test("has nothing of t3os on a machine without it", () => {
    expect(saidOn({ host: hostWith(UNDER), os: UNDER })).toBeNull();
    expect(saidOn({})).toBeNull();
  });

  test("still says the version from a hub too old to know the newest", () => {
    expect(saidOn({ os: OS }, { t3: null })).toStartWith("t3os0.0.5");
    expect(saidOn({ os: OS }, { t3: null })).not.toContain("newest 0");
    expect(snapshotOf([], { t3: "0.0.30" }).latest).toEqual({
      t3: "0.0.30",
      t3os: null,
    });
  });
});

describe("what the page says of t3os", () => {
  test("never calls a version newer than the machine's unless it is", () => {
    const versions = ["0.0.5", "0.0.8", "0.0.10", "0.1.0", "1.0.0"];

    for (const [at, t3os] of versions.entries()) {
      for (const [newestAt, newest] of versions.entries()) {
        const read = readOf({ os: { ...OS, t3os } }, newest);

        expect([t3os, newest, read?.newer]).toEqual([
          t3os,
          newest,
          newestAt > at ? newest : null,
        ]);
      }
    }

    expect(readOf({ os: OS }, null)).toMatchObject({
      newer: null,
      standing: "0.0.5",
    });
  });

  test("leaves out the doctor's word on the version only where it says the same itself", () => {
    const doctor = found(failed("manifest.version", "WARN"));

    expect(readOf({ doctor, os: OS })).toMatchObject({
      checks: [],
      said: "t3os doctor found nothing else wrong 40m ago.",
    });
    expect(readOf({ doctor, os: OS }, null)?.checks).toMatchObject([
      { label: "Version of t3os", state: "Warning" },
    ]);
  });

  test("says what several checks have in common once, and names each of them", () => {
    const same = "the user's systemd did not answer";
    const names = ["a", "b", "c", "d"];

    for (let mask = 0; mask < 2 ** names.length; mask += 1) {
      const doctor = found(
        ...names.map((name, at) => ({
          ...failed(name),
          detail: Math.floor(mask / 2 ** at) % 2 === 1 ? same : `only ${name}`,
        }))
      );

      const checks = readOf({ doctor, os: OS })?.checks ?? [];

      const details = checks.flatMap(({ detail }) =>
        detail === "" ? [] : [detail]
      );

      expect(checks.map(({ label }) => label)).toEqual(names);
      expect(details).toEqual([...new Set(details)]);
      expect(details.includes(same)).toBe(mask > 0);
    }
  });

  test("shows six checks and counts the rest, and names one it does not know as the doctor does", () => {
    for (let count = 0; count <= 20; count += 1) {
      const doctor = found(
        ...Array.from({ length: count }, (_, at) => failed(`new.part-${at}`))
      );

      const read = readOf({ doctor, os: OS });

      expect((read?.checks.length ?? 0) + (read?.more ?? 0)).toBe(count);
      expect(read?.checks.length).toBeLessThanOrEqual(6);
    }

    expect(
      readOf({ doctor: found(failed("new.part", "ODD")), os: OS })?.checks
    ).toMatchObject([{ label: "new.part", state: "ODD" }]);
  });

  test("never takes a missing or an unreadable result for one that found nothing", () => {
    const [unreadable] = snapshotOf([
      {
        ...machine("edge-7"),
        doctor: { checkedAt: AT, failed: [{ check: "limits.swap" }] },
        os: OS,
      },
    ]).machines;

    expect(unreadable?.doctor).toBeUndefined();
    expect(readOf({ os: OS })?.said).toContain("no result of t3os doctor yet");
    expect(readOf({ os: OS, state: "offline" })?.said).toContain(
      "while the machine is online"
    );
  });

  test("takes devboxd's word over the user's, and the user's where an older devboxd says no t3os", () => {
    const versions = [
      { host: hostWith(OS), os: { ...OS, t3os: "0.0.4" } },
      { host: hostWith(UNDER), os: OS },
      { host: hostWith(undefined), os: OS },
      { host: hostWith(OS) },
      { os: OS },
    ].map((over) => readOf(over)?.standing);

    expect(versions).toEqual(versions.map(() => "0.0.5, newest 0.0.8"));
  });

  test("is not in Needs a look, whatever the doctor found", () => {
    expect(itemsWith({ doctor: TWO_FAILED, os: OS })).toEqual(itemsWith({}));
  });
});

describe("the list of machines", () => {
  test("says t3os in the Platform column, and beside the name where that column has no room", () => {
    const html = drawn("#/machines", { os: OS });

    expect(
      elementsOf(
        html,
        'tbody th span[class~="@min-[75rem]:hidden"] > span'
      ).map(({ text }) => text)
    ).toEqual(["t3os"]);
    expect(elementsOf(html, "tbody td").map(({ text }) => text)).toContain(
      "t3os"
    );
    expect(textOf(drawn("#/machines", { os: UNDER }))).not.toContain("t3os");
  });
});
