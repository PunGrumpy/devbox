import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import { machineCounts } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { parseRoute } from "@/lib/route";

import { DEVICES, EARLIER, MACHINES, mixesOf, namesOf } from "./support/kinds";
import { machine } from "./support/machine";
import { elementsOf, textOf } from "./support/markup";

const draw = (address: string, machines: readonly Machine[]) =>
  renderToStaticMarkup(
    <HubPage
      projects={{ phase: "ready", projects: [] }}
      route={parseRoute(address)}
      snapshot={
        {
          cloudflare: null,
          enroll: false,
          generatedAt: "1970-01-01T00:00:00Z",
          history: {
            latency: {},
            sampleSeconds: 60,
            startedAt: EARLIER,
            states: {},
            vitals: {},
          },
          key: "pub-key-123",
          latest: { t3: null, t3os: null },
          looping: {},
          machines: [...machines],
          tailscale: true,
        } satisfies Snapshot
      }
      status="signed-in"
    />
  );

const homeSays = (machines: readonly Machine[]) => {
  const figure = elementsOf(draw("#/", machines), "main li")
    .map(({ text }) =>
      /(?<!\d)(?<online>\d+) of (?<all>\d+) online/u.exec(text)
    )
    .find((found) => found !== null);

  return {
    all: Number(figure?.groups?.all ?? 0),
    online: Number(figure?.groups?.online ?? 0),
  };
};

const tabsSay = (html: string) =>
  elementsOf(html, "main a[data-tab]").map(({ text }) => text);

describe("how many machines there are", () => {
  test.each(
    mixesOf(DEVICES).map((devices) => [namesOf(devices), devices] as const)
  )(
    "is the same on Home and Machines beside these devices, which keep their rows: %s",
    (_name, devices) => {
      const mixes = mixesOf(MACHINES).filter(
        (own) => own.length + devices.length > 0
      );

      const said = mixes.map((own) => {
        const machines = [...own, ...devices];
        const page = draw("#/machines", machines);

        return {
          home: homeSays(machines),
          rows: elementsOf(page, "main tbody tr").length,
          tabs: tabsSay(page),
        };
      });

      expect(said).toEqual(
        mixes.map((own) => {
          const all = own.length;
          const online = own.filter(({ state }) => state === "online").length;
          const offline = all - online;

          return {
            home: { all, online },
            rows: all + devices.length,
            tabs: [
              `All ${all}`,
              `Online ${online}`,
              `Offline ${offline}`,
              `Needs a look ${offline}`,
            ],
          };
        })
      );
    }
  );

  test("leaves out what is known from Tailscale alone, and says how many that is", () => {
    const machines = [...MACHINES, ...DEVICES];

    expect(machineCounts(machines)).toEqual({
      all: 4,
      offline: 2,
      online: 2,
      others: 2,
    });
    expect(textOf(draw("#/machines", machines))).toContain(
      "2 devices here are on your tailnet without devbox, so they do not count as machines."
    );
    expect(textOf(draw("#/machines", [machine("trusted")]))).not.toContain(
      "without devbox"
    );
  });

  test("a device without devbox is not among the machines that need a look", () => {
    const page = draw("#/machines?state=look", [
      machine("asleep", { state: "offline" }),
      ...DEVICES,
    ]);

    expect(
      elementsOf(page, "main tbody tr").map(({ attributes }) =>
        attributes.get("id")
      )
    ).toEqual(["machine-asleep"]);
  });
});
