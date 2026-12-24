import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { exactTime } from "@/lib/activity";
import { daemonHubOf } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";

const NOW = Date.parse("2026-12-09T12:00:00.000Z");

const service = (unit: string, active = "active", sub = "running") => ({
  description: "",
  restarts: 0,
  since: "2026-12-01T00:00:00.000Z",
  active,
  sub,
  unit,
});

const ESCAPED = String.raw`systemd-fsck@dev-disk-by\x2duuid-1234.service`;

const HOST: Host = {
  disks: [],
  ops: ["restart-unit", "journal", "updates", "reboot"],
  ports: [],
  processes: [],
  receivedAt: new Date(NOW - 30_000).toISOString(),
  root: true,
  services: [
    service("ssh.service"),
    service("nginx.service", "failed", "failed"),
    service(ESCAPED, "active", "exited"),
  ],
  swap: null,
  updates: {
    checkedAt: "2026-12-09T11:00:00.000Z",
    pending: 4,
    rebootRequired: false,
    security: 2,
  },
};

const machine = (over: Partial<Machine> = {}, host: Partial<Host> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    host: { ...HOST, ...host },
    installed: null,
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

let root: Root | null = null;

const sent: string[] = [];

const ACCEPTED = { body: {}, status: 202 };

interface Answer {
  readonly body: unknown;
  readonly status: number;
}

let answer: Answer = ACCEPTED;

let held = Promise.resolve(true);

const hold = () => {
  const { promise, resolve } = Promise.withResolvers<boolean>();

  held = promise;

  return () => {
    resolve(true);
  };
};

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const url = new URL(request.url);

          sent.push(`${request.method} ${url.pathname}${url.search}`);

          await held;

          return new window.Response(JSON.stringify(answer.body), {
            headers: { "content-type": "application/json" },
            status: answer.status,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { StaleNote, Updates } = await import("@/components/host");
const { Journal } = await import("@/components/journal");
const { Services } = await import("@/components/services");

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  sent.length = 0;
  answer = ACCEPTED;
  held = Promise.resolve(true);
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const mount = async (page: ReactNode) => {
  const box = document.createElement("div");

  document.body.append(box);
  root = createRoot(box);

  await step(() => {
    root?.render(page);
  });
};

const text = () => document.body.textContent ?? "";

const labelled = (label: string) =>
  [...document.querySelectorAll("button, a")].filter(
    (each) =>
      each.getAttribute("aria-label") === label ||
      (each.getAttribute("aria-label") === null &&
        each.textContent?.trim() === label)
  );

const openRow = async (unit: string) => {
  const name = unit.replace(/\.service$/u, "");

  const row = [...document.querySelectorAll("th button[aria-expanded]")].find(
    (each) => each.querySelector(".text-fg")?.textContent === name
  );

  expect(row).toBeInstanceOf(HTMLButtonElement);
  await step(() => {
    if (row instanceof HTMLButtonElement) {
      row.click();
    }
  });
};

const services = async (m: Machine, open: readonly string[] = []) => {
  await mount(<Services host={m.host ?? HOST} machine={m} now={NOW} />);

  for (const unit of open) {
    // oxlint-disable-next-line no-await-in-loop -- a person opens one row after another
    await openRow(unit);
  }
};

const KEY = "k".repeat(43);

const updates = async (m: Machine, hub: DaemonHub | null = null) => {
  await mount(
    <Updates host={m.host ?? HOST} hub={hub} machine={m} now={NOW} />
  );
};

const logs = async (m: Machine, unit?: string) => {
  await mount(<Journal host={m.host ?? HOST} machine={m} unit={unit} />);
};

const UNTRUSTED = machine({ spoke: "untrusted" });
const OFFLINE = machine({ spoke: null, state: "offline" });
const NOTHING_ALLOWED = machine({}, { ops: [] });

describe("the Services tab", () => {
  test("offers Restart and Logs on a row where the machine allows them and trusts this hub", async () => {
    await services(machine(), ["nginx.service"]);

    expect(labelled("Restart nginx.service")).toHaveLength(1);
    expect(labelled("Logs of nginx.service")).toHaveLength(1);
    expect(text()).not.toContain("so the hub");
  });

  test("offers neither on a machine that allows neither, and says so", async () => {
    await services(NOTHING_ALLOWED, ["nginx.service"]);

    expect(labelled("Restart nginx.service")).toHaveLength(0);
    expect(labelled("Logs of nginx.service")).toHaveLength(0);
    expect(text()).toContain(
      "edge-7 does not allow restart-unit or journal, so the hub cannot ask for it."
    );
  });

  test("offers neither on a machine that does not trust this hub, though it allows both, and says why", async () => {
    await services(UNTRUSTED, ["nginx.service"]);

    expect(labelled("Restart nginx.service")).toHaveLength(0);
    expect(labelled("Logs of nginx.service")).toHaveLength(0);
    expect(text()).toContain("edge-7 does not trust this hub's key");
  });

  test("offers neither on an offline machine, and says it is offline", async () => {
    await services(OFFLINE, ["nginx.service"]);

    expect(labelled("Restart nginx.service")).toHaveLength(0);
    expect(text()).toContain("edge-7 is offline");
  });
});

describe("the Updates tab", () => {
  test("says each thing the machine told once, and holds the exact time it looked", async () => {
    await updates(machine());

    expect(text()).toBe(
      "Updates: 4 updates waiting2 for security, no reboot needed · Checked 1h agoInstall security updates"
    );
    expect(document.querySelector("time")?.title).toBe(
      exactTime("2026-12-09T11:00:00.000Z")
    );
  });

  test("offers Install security updates where the machine allows it", async () => {
    await updates(machine());

    expect(labelled("Install security updates")).toHaveLength(1);
  });

  test.each([
    [machine({}, { ops: ["journal"] }), "edge-7 does not allow updates"],
    [UNTRUSTED, "edge-7 does not trust this hub's key"],
    [OFFLINE, "edge-7 is offline"],
  ] as const)(
    "offers nothing, and says why, where the hub would refuse it",
    async (m, why) => {
      await updates(m);

      expect(labelled("Install security updates")).toHaveLength(0);
      expect(text()).toContain(why);
    }
  );
});

describe("the Logs tab", () => {
  test("lets the person pick a service where the machine allows journal", async () => {
    await logs(machine());

    expect(text()).toContain("Pick a service");
    expect(text().match(/to read its journal/gu)).toHaveLength(1);
    expect(text()).toContain("press Logs on a row of the Services tab");
    expect(
      document.querySelector("h2")?.parentElement?.textContent
    ).not.toContain("to read its journal");
    expect(text()).not.toContain("so the hub");
  });

  test("says the machine is offline, not that root refuses, on an offline machine", async () => {
    await logs(OFFLINE);

    expect(text()).toContain("edge-7 is offline");
    expect(text()).not.toContain("does not allow");
  });

  test("says the machine does not trust this hub, or does not allow journal, whichever is so", async () => {
    await logs(UNTRUSTED);

    expect(text()).toContain("edge-7 does not trust this hub's key");

    await step(() => {
      root?.unmount();
    });
    await logs(machine({}, { ops: ["updates"] }));

    expect(text()).toContain("edge-7 does not allow journal");
    expect(text()).not.toContain("Pick a service");
  });
});

describe("a host the hub received long ago", () => {
  test("is said over a machine that is still online, and its actions stay", async () => {
    const stale = machine(
      {},
      { receivedAt: new Date(NOW - 20 * 60_000).toISOString() }
    );

    await mount(<StaleNote machine={stale} now={NOW} />);

    expect(text()).toContain(
      "The daemon on edge-7 has sent nothing new for 20m"
    );

    await step(() => {
      root?.unmount();
    });
    await updates(stale);

    expect(labelled("Install security updates")).toHaveLength(1);
  });

  test("is not said over one the hub received within the last reports", async () => {
    await mount(<StaleNote machine={machine()} now={NOW} />);

    expect(text()).toBe("");
  });
});

const commands = () =>
  [...document.querySelectorAll("code")].map(
    ({ textContent }) => textContent ?? ""
  );

describe("what root runs to let this hub ask", () => {
  test("is the whole devboxd enroll, on a hub on Cloudflare at the page's address", async () => {
    const hub = daemonHubOf(true, KEY);

    expect(hub).toEqual({ key: KEY, url: "https://hub.example.com" });
    expect(daemonHubOf(false, KEY)).toBeNull();
    expect(daemonHubOf(true, null)).toBeNull();

    await updates(machine({}, { ops: ["journal"] }), hub);

    expect(commands()).toEqual([
      `sudo devboxd enroll --hub https://hub.example.com --trust=${KEY} --name edge-7 --ops journal,updates`,
    ]);
    expect(text()).toContain("add any other --trust, --etc or --state");
  });

  test("trusts this hub's key on a machine that does not, and keeps the ops it allows", async () => {
    await updates(UNTRUSTED, {
      key: KEY,
      url: "https://hub.example.com",
    });

    expect(commands()).toEqual([
      `sudo devboxd enroll --hub https://hub.example.com --trust=${KEY} --name edge-7 --ops restart-unit,journal,updates,reboot`,
    ]);
  });

  test("is no command, only which flag to add, where the page does not know the hub", async () => {
    await updates(machine({}, { ops: ["journal"] }));

    expect(commands()).toEqual([]);
    expect(text()).toContain(
      "Root on edge-7 allows it by running devboxd enroll again with the flags it gave before and --ops journal,updates."
    );
  });

  test("is nothing on an offline machine, which root fixes by bringing it back", async () => {
    await updates(OFFLINE, { key: KEY, url: "https://hub.example.com" });

    expect(commands()).toEqual([]);
    expect(text()).not.toContain("devboxd enroll");
  });
});

const press = async (button: Element | undefined) => {
  await step(() => {
    if (button instanceof HTMLElement) {
      button.click();
    }
  });
};

const confirmOf = (label: string) =>
  [...document.querySelectorAll('[role="dialog"] button')].find(
    (each) => each.textContent === label
  );

const settle = async () => {
  await step(() => {});
  await step(() => {});
};

describe("a unit whose name the hub refuses", () => {
  test("still shows in Services, with no Logs, beside rows that have it", async () => {
    await services(machine(), ["ssh.service", ESCAPED]);

    expect(text()).toContain(ESCAPED.replace(/\.service$/u, ""));
    expect(labelled(`Logs of ${ESCAPED}`)).toHaveLength(0);
    expect(labelled("Logs of ssh.service")).toHaveLength(1);
  });

  test("is not read from the address, and the Logs tab says why", async () => {
    await logs(machine(), ESCAPED);
    await settle();

    expect(sent).toEqual([]);
    expect(text()).toContain(`and ${ESCAPED} is not one.`);
  });
});

describe("the Logs tab's journal", () => {
  const JOURNAL = "GET /api/machines/edge-7/journal";

  test("reads a unit the machine does not list, since the hub checks the name, and says when it has no journal", async () => {
    answer = {
      body: { cut: false, lines: [], unit: "devbox-updates.service" },
      status: 200,
    };
    await logs(machine(), "devbox-updates.service");
    await settle();

    expect(sent).toEqual([`${JOURNAL}?lines=200&unit=devbox-updates.service`]);
    expect(text()).toContain(
      "edge-7 has no journal for devbox-updates.service."
    );
  });

  test("reads the same unit again at Read again", async () => {
    answer = {
      body: { cut: false, lines: ["a line"], unit: "ssh.service" },
      status: 200,
    };
    await logs(machine(), "ssh.service");
    await settle();

    expect(sent).toHaveLength(1);

    const [again] = labelled("Read again");

    await press(again);
    await settle();

    expect(sent).toEqual([
      `${JOURNAL}?lines=200&unit=ssh.service`,
      `${JOURNAL}?lines=200&unit=ssh.service`,
    ]);
  });
});

const journalOf = (unit: string, line: string) =>
  ({ body: { cut: false, lines: [line], unit }, status: 200 }) satisfies Answer;

describe("a journal read again", () => {
  test("keeps the lines on the page and focus on the button until the new lines come", async () => {
    answer = journalOf("ssh.service", "an old line");
    await logs(machine(), "ssh.service");
    await settle();

    const [again] = labelled("Read again");

    if (again instanceof HTMLElement) {
      again.focus();
    }

    const release = hold();

    answer = journalOf("ssh.service", "a new line");
    await press(again);

    expect(text()).toContain("an old line");
    expect(again?.getAttribute("aria-busy")).toBe("true");
    expect(again?.hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(again ?? null);

    await press(again);
    release();
    await settle();

    expect(text()).toContain("a new line");
    expect(text()).not.toContain("an old line");
    expect(sent).toHaveLength(2);
  });

  test("never stands under another unit's name while that one is read", async () => {
    answer = journalOf("ssh.service", "a line of ssh");
    await logs(machine(), "ssh.service");
    await settle();
    hold();
    await step(() => {
      root?.render(
        <Journal host={HOST} machine={machine()} unit="nginx.service" />
      );
    });

    expect(text()).toContain("Reading the journal of nginx.service…");
    expect(text()).not.toContain("a line of ssh");
  });
});

describe("Install security updates, once it started", () => {
  test("links to the Logs of the unit the updates run in", async () => {
    await updates(machine());

    const [install] = labelled("Install security updates");

    await press(install);
    await press(confirmOf("Install security updates"));
    await settle();

    expect(sent).toEqual(["POST /api/machines/edge-7/updates"]);

    const link = [...document.querySelectorAll("a")].find(({ textContent }) =>
      textContent?.includes("devbox-updates.service")
    );

    expect(link?.getAttribute("href")).toBe(
      "#/machines/edge-7/logs?unit=devbox-updates.service"
    );
  });
});

describe("Install security updates, before it starts", () => {
  test("is offered where the machine did not say what waits, and asks so", async () => {
    await updates(machine({}, { updates: null }));

    const [install] = labelled("Install security updates");

    expect(text()).toContain("could not tell what its package manager");

    await press(install);

    expect(text()).toContain("Its daemon did not say what waits.");
  });

  test("asks with how many security updates wait", async () => {
    await updates(machine());
    await press(labelled("Install security updates")[0]);

    expect(text()).toContain(
      "Install the 2 security updates waiting on edge-7?"
    );
  });
});

describe("an op confirmed twice before the page draws again", () => {
  test("sends one request for Install security updates", async () => {
    await updates(machine());

    const [install] = labelled("Install security updates");

    await press(install);

    const confirm = confirmOf("Install security updates");

    expect(confirm).toBeInstanceOf(HTMLButtonElement);

    await step(() => {
      if (confirm instanceof HTMLButtonElement) {
        confirm.click();
        confirm.click();
      }
    });
    await settle();

    expect(sent).toEqual(["POST /api/machines/edge-7/updates"]);
  });

  test("sends one request for a restart", async () => {
    answer = { body: { restarted: "nginx.service" }, status: 200 };
    await services(machine(), ["nginx.service"]);

    const [restart] = labelled("Restart nginx.service");

    await press(restart);

    const confirm = confirmOf("Restart");

    expect(confirm).toBeInstanceOf(HTMLButtonElement);

    await step(() => {
      if (confirm instanceof HTMLButtonElement) {
        confirm.click();
        confirm.click();
      }
    });
    await settle();

    expect(sent).toEqual(["POST /api/machines/edge-7/restart-unit"]);
  });
});

const REFUSED = "edge-7 runs that unit as a one-off job.";

const restartSsh = async () => {
  await press(labelled("Restart ssh.service")[0]);
  await press(confirmOf("Restart"));
  await settle();
};

const said = () =>
  [...document.querySelectorAll("p")].filter(
    ({ textContent }) => textContent === REFUSED
  );

const rowAbove = (element: Element | undefined) =>
  element?.closest("tr")?.previousElementSibling?.querySelector("th .text-fg")
    ?.textContent;

describe("a restart's answer", () => {
  test("stands once, under the row that was asked, and stays there when the row closes", async () => {
    answer = { body: { error: REFUSED }, status: 409 };
    await services(machine(), ["nginx.service", "ssh.service"]);
    await restartSsh();

    expect(said()).toHaveLength(1);
    expect(rowAbove(said()[0])).toBe("ssh");

    await openRow("ssh.service");

    expect(said()).toHaveLength(1);
    expect(rowAbove(said()[0])).toBe("ssh");

    await press(labelled("Close")[0]);

    expect(said()).toHaveLength(0);
  });

  test("stands above the table once the filter leaves its row out", async () => {
    answer = { body: { error: REFUSED }, status: 409 };
    await services(machine(), ["ssh.service"]);
    await restartSsh();
    await press(
      [...document.querySelectorAll("[role=radio]")].find(({ textContent }) =>
        textContent?.startsWith("Problems")
      )
    );

    expect(said()).toHaveLength(1);
    expect(said()[0]?.closest("table")).toBeNull();
  });
});
