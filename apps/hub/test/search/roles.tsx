import { Hub } from "@/components/hub";
import type { Role } from "@/lib/roles";
import { hrefOf, MACHINE_TABS } from "@/lib/route";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { alone, inWindow, openWindow } from "./browser";
import type { Requested } from "./browser";
import { askedFor } from "./line";
import { askOf, createModelHub, mayAsk } from "./model-hub";
import { buttons, fields, nameOf, write } from "./reach";

const NEED_NO_ROLE = new Set(["/api/auth/sign-in/social", "/api/logout"]);

const NOW = "2026-12-02T09:59:00Z";

type RolesStep =
  | { readonly do: "go"; readonly to: string }
  | { readonly do: "press"; readonly nth: number }
  | { readonly do: "role"; readonly role: Role };

const PLACES = [
  "#/",
  "#/look",
  "#/activity",
  "#/agents",
  "#/machines",
  "#/projects",
  "#/projects/new",
  "#/projects/edge-7/shop",
  "#/projects/edge-7/shop/change",
  "#/projects/edge-7/shop/data",
  "#/projects/edge-7/shop/logs",
  "#/projects/edge-7/shop/releases",
  "#/projects/edge-7/shop/settings",
  "#/databases",
  "#/databases/new",
  "#/databases/edge-7/shop-db",
  "#/databases/edge-7/shop-db/backups",
  "#/backups",
  "#/domains",
  "#/releases",
  "#/topology",
  "#/new",
  "#/integrations",
  "#/integrations/cloudflare",
  "#/integrations/slack",
  "#/settings/profile",
  "#/settings/general",
  "#/settings/people",
  "#/settings/agents",
  "#/settings/notices",
  ...MACHINE_TABS.map((tab) =>
    hrefOf({ kind: "machine", name: "edge-7", tab })
  ),
] as const;

const FACTS = {
  apps: [{ id: "rex", judged: true, running: true, version: "1.0.0" }],
  chosen: { agents: ["claude"], apps: ["t3"], skillRefs: [], tools: ["go"] },
  devbox: "1.0.0",
  host: {
    services: ["devbox.service", "caddy.service"].map((unit) => ({
      active: "failed",
      description: "",
      restarts: 3,
      since: NOW,
      sub: "failed",
      unit,
    })),
    updates: {
      checkedAt: NOW,
      pending: 4,
      rebootRequired: true,
      security: 1,
    },
  },
  installed: { agents: [], tools: [] },
  rex: {
    dnsName: null,
    sessions: [
      {
        id: "s-1",
        label: "work",
        programs: [
          { app: "claude", block: "b1", name: "docs", status: "blocked" },
        ],
      },
    ],
    startedAt: NOW,
    version: "1.0.0",
  },
  runs: [
    {
      endedAt: NOW,
      id: "run-1",
      startedAt: NOW,
      status: "failed",
      tail: ["It said no."],
      what: "update",
    },
  ],
  t3: {
    environmentId: "env-1",
    label: "edge-7",
    latencyMs: 1,
    link: null,
    url: null,
    version: "0.9.0",
  },
};

const SECOND = 1000;

const createPage = async () => {
  const hub = createModelHub(FACTS);
  let role: Role = "owner";
  let wrong: string | null = null;

  const page = await openWindow(async (requested: Requested) => {
    const asked = askedFor(requested);
    const said = `${asked.method} ${asked.path}`;

    if (
      askOf(asked) === null &&
      asked.method !== "GET" &&
      !NEED_NO_ROLE.has(asked.path)
    ) {
      wrong ??= `no role is known for ${said}`;
    } else if (!mayAsk(role, asked)) {
      wrong ??= `a ${role} was led to ${said}, which the hub refuses`;
    }

    return await Promise.resolve(hub.answer(asked));
  });

  hub.setRole(role);
  await page.show(<Hub />);

  const press = async (nth: number) => {
    const all = buttons();
    const one = all[nth % Math.max(all.length, 1)];

    if (one === undefined) {
      return "nothing";
    }

    const name = nameOf(one);

    await page.settle(() => {
      for (const each of fields()) {
        if (each.value === "") {
          write(each, "made-up");
        }
      }
    });
    await page.settle(() => {
      one.click();
    });

    return name;
  };

  return {
    act: async (step: RolesStep) => {
      if (step.do === "go") {
        await page.settle(() => {
          window.location.hash = step.to;
        });

        return null;
      }

      if (step.do === "role") {
        ({ role } = step);
        hub.setRole(step.role);
        await page.advance(61 * SECOND);

        return null;
      }

      const name = await press(step.nth);

      return wrong === null ? null : `“${name}”: ${wrong}`;
    },
    close: async () => {
      await page.close();
      page.leave();
      window.location.hash = "";
    },
  };
};

/**
 * Every button of every page, pressed by people of each role, on a machine that has something wrong
 * with all of it. None sends what the hub refuses to that role.
 */
export const roles: Search<RolesStep> = {
  broken: async (steps) =>
    await alone(async () => {
      await inWindow();

      const page = await createPage();

      try {
        return await firstBroken(steps, page.act);
      } finally {
        await page.close();
      }
    }),
  steps: (random: Random) => [
    { do: "role", role: random.pick(["viewer", "member", "member", "owner"]) },
    { do: "go", to: random.pick(PLACES) },
    ...Array.from(
      { length: 2 + random.int(9) },
      () => ({ do: "press", nth: random.int(200) }) as const
    ),
  ],
};
