import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

import { dockerCommand, dockerOn } from "@/lib/docker";
import type { Machine } from "@/lib/machines";
import type { NewMachineWay } from "@/lib/new-machine";
import {
  OPS,
  opsSaid,
  provisionReducer,
  SERVER_START,
  START,
} from "@/lib/provision";
import { hrefOf, parseRoute } from "@/lib/route";

import { machine } from "./support/live-page";
import { settledStep } from "./support/step";

const KEY = "k".repeat(43);
const CODE = "made-up-code";

let answer = { body: "{}", status: 503 };
let asked: string[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          asked.push(
            `${new URL(request.url).pathname} ${await request.text()}`.trim()
          );

          return new window.Response(answer.body, {
            headers: { "content-type": "application/json" },
            status: answer.status,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/#/new",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { NewMachine } = await import("@/components/new-machine");

const MINUTES_10 = 600_000;

const codeFor = (name: string) => ({
  body: JSON.stringify({
    code: CODE,
    expiresAt: new Date(Date.now() + MINUTES_10).toISOString(),
    name,
  }),
  status: 201,
});

const service = (unit: string, description = unit) => ({
  description,
  unit,
  active: "active",
  restarts: 0,
  since: null,
  sub: "running",
});

const DOCKER = service("docker.service");
const SSH = service("ssh.service");

const server = (
  name: string,
  {
    osId = "ubuntu",
    services = [SSH, DOCKER],
  }: {
    osId?: string;
    services?: NonNullable<Machine["host"]>["services"];
  } = {}
) =>
  machine(name, {
    host: {
      disks: [],
      ops: OPS.map(({ op }) => op),
      os: { id: osId, name: "Made Up Linux", version: "1" },
      ports: [],
      root: true,
      processes: [],
      receivedAt: "2026-12-02T10:00:00Z",
      swap: { total: 0, used: 0 },
      updates: null,
      services,
    },
  });

let root: Root | null = null;

const show = async (
  machines: readonly Machine[] = [],
  { enroll = true, way }: { enroll?: boolean; way?: NewMachineWay } = {}
) => {
  if (root === null) {
    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);
  }

  const shown = root;

  await settledStep(() => {
    shown.render(
      <NewMachine
        enroll={enroll}
        hubKey={KEY}
        machines={machines}
        {...(way === undefined ? {} : { way })}
      />
    );
  });
};

beforeEach(() => {
  answer = { body: "{}", status: 503 };
  asked = [];
});

afterEach(async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
  jest.useRealTimers();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const text = () => document.body.textContent ?? "";

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

const nameField = () => {
  const found = document.querySelector<HTMLInputElement>("form input");

  if (found === null) {
    throw new Error("no name field");
  }

  return found;
};

const type = async (typed: string) => {
  await settledStep(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(nameField(), typed);
    nameField().dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const submit = async () => {
  await settledStep(() => {
    document.querySelector("form")?.requestSubmit();
  });
};

const command = () => document.querySelector("pre")?.textContent ?? "";

const OPS_BUT_REBOOT = OPS.flatMap(({ op }) => (op === "reboot" ? [] : [op]));

const JOIN = `curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=${CODE} sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=${KEY} --name edge-7 --ops ${OPS_BUT_REBOOT.join(",")}`;

describe("a server someone has", () => {
  test("is the way that opens, and asks for one thing", async () => {
    await show();

    expect(
      document.querySelector('[role="radio"][aria-checked="true"]')?.textContent
    ).toStartWith("A server I have");
    expect(document.querySelectorAll("form input")).toHaveLength(1);
    expect(text()).toContain(
      "It needs Linux with systemd, sudo, git and Docker."
    );
    expect(text()).toContain(
      "That includes running code it chooses, in Docker."
    );
  });

  test("gets the whole daemon.sh command, with the code in the environment alone", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();

    expect(asked).toEqual(['/api/enroll {"name":"edge-7"}']);
    expect(command()).toBe(JOIN);
    expect(text()).toContain("Waiting for edge-7 to report. Keep this open.");
    expect(text()).toMatch(/works for (?:10:00|9:5\d) more/u);

    await submit();

    expect(await navigator.clipboard.readText()).toBe(JOIN);
    expect(asked).toHaveLength(1);
    expect(location.href).not.toContain(CODE);
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });

  test("asks for no code without a name, or with one a command cannot hold", async () => {
    await show();
    await submit();

    expect(document.activeElement).toBe(nameField());
    expect(nameField().getAttribute("aria-invalid")).toBe("true");

    await type("edge 7; reboot");
    await submit();

    expect(asked).toEqual([]);
    expect(text()).toContain("A name is letters, digits");
  });

  test("takes the longest name", async () => {
    const longest = `e${"-7".repeat(31)}`;

    answer = codeFor(longest);
    await show();
    await type(longest);
    await submit();

    expect(command()).toContain(` --name ${longest} --ops `);
  });

  test("a change of what the hub may do is in the command and the line over it, with the same code", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();
    await settledStep(() => {
      button("ChangeDone")?.click();
    });
    await settledStep(() => {
      [...document.querySelectorAll("button")]
        .find(({ textContent }) => textContent?.startsWith("Reboot"))
        ?.click();
    });

    expect(command()).toBe(`${JOIN},reboot`);
    expect(text()).toContain("reboot it");
    expect(asked).toHaveLength(1);
  });

  test("an expired command goes, says so, and one press makes another", async () => {
    jest.useFakeTimers();
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();
    jest.setSystemTime(Date.now() + MINUTES_10);
    await settledStep(() => {
      jest.advanceTimersByTime(1000);
    });

    expect(command()).toBe("");
    expect(text()).toContain("This command expired.");

    answer = codeFor("edge-7");
    await submit();

    expect(command()).toBe(JOIN);
    expect(asked).toHaveLength(2);
  });

  test("once it reports, leads to a project on it, and takes the code away", async () => {
    answer = codeFor("edge-7");
    await show([machine("core-4")]);
    await type("edge-7");
    await submit();
    await show([machine("core-4"), server("edge-7")]);

    expect(text()).toContain("edge-7 reported");
    expect(text()).not.toContain(CODE);
    expect(text()).not.toContain("Docker");
    expect(
      document.querySelector('a[href="#/projects/new?machine=edge-7"]')
        ?.textContent
    ).toBe("New project");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "A server I have"
    );

    await settledStep(() => {
      button("Add another")?.click();
    });

    expect(document.activeElement).toBe(nameField());
    expect(nameField().value).toBe("");
  });

  test.each([
    ["ubuntu", "sudo apt-get install -y docker.io docker-buildx"],
    ["debian", "sudo apt-get install -y docker.io docker-buildx"],
    ["fedora", ""],
  ])(
    "without Docker on %s says so, with the command where it is known",
    async (osId, install) => {
      answer = codeFor("edge-7");
      await show();
      await type("edge-7");
      await submit();
      await show([server("edge-7", { osId, services: [SSH] })]);

      expect(text()).toContain("edge-7 runs no Docker service");
      expect(command()).toBe(install);
    }
  );

  test("says what a new code does to a name the hub has, and waits for the new server alone", async () => {
    const old = machine("edge-7", { spoke: "trusted" });

    answer = codeFor("edge-7");
    await show([old]);
    await type("Edge-7");

    expect(text()).toContain(
      "edge-7 is on this hub already. Once the command runs, what holds that name now loses its token and stops reporting."
    );

    await submit();
    await show([{ ...old }]);

    expect(text()).not.toContain("edge-7 reported");
  });

  test("says why when the hub makes no code", async () => {
    await show();
    await type("edge-7");
    await submit();

    expect(document.querySelector("form [role=alert]")?.textContent).toBe(
      "The hub answered with status 503."
    );
    expect(command()).toBe("");
  });

  test("keeps its code while another way is looked at", async () => {
    answer = codeFor("edge-7");
    await show([], { way: "server" });
    await type("edge-7");
    await submit();
    await show([], { way: "provider" });
    await show([], { way: "server" });

    expect(command()).toBe(JOIN);
  });
});

describe("the ways of a hub", () => {
  test("on a machine start with the one that needs no code, and say why the server's is not there", async () => {
    await show([], { enroll: false });

    expect(document.querySelector('[role="radio"]')?.textContent).toStartWith(
      "A machine I code on"
    );
    expect(text()).toContain("install.sh");

    await show([], { enroll: false, way: "server" });

    expect(text()).toContain("only a hub on Cloudflare makes those");
  });

  test("have an address each, and an old one for a hosted box still leads here", () => {
    for (const way of ["server", "code", "provider"] as const) {
      expect(parseRoute(hrefOf({ kind: "provision", way }))).toEqual({
        kind: "provision",
        way,
      });
    }

    expect(parseRoute("#/new")).toEqual({ kind: "provision" });
    expect(parseRoute("#/new/elsewhere")).toEqual({ kind: "provision" });
    expect(parseRoute("#/integrations/upstash")).toEqual({
      kind: "provision",
      way: "provider",
    });
  });

  test("a provider's has the hosted boxes beside the blueprint", async () => {
    await show([], { way: "provider" });

    expect(text()).toContain("Upstash Box");
    await settledStep(() => {
      [...document.querySelectorAll<HTMLElement>('[role="radio"]')]
        .find(({ textContent }) => textContent === "instabox")
        ?.click();
    });

    expect(text()).toContain("scripts/instabox-setup.sh");
  });
});

describe("a new project's address", () => {
  test("holds the machine it starts on, whatever its name", () => {
    const route = {
      kind: "project-form",
      machine: "edge 7&x=1",
      of: null,
    } as const;

    expect(parseRoute(hrefOf(route))).toEqual(route);
    expect(parseRoute("#/projects/new")).toEqual({
      kind: "project-form",
      of: null,
    });
  });
});

describe("whether a machine has Docker", () => {
  const stopped = { ...DOCKER, active: "inactive", sub: "dead" };

  test("is what its services tell, and unknown where they cannot", () => {
    expect(dockerOn(server("edge-7"))).toBe("there");
    expect(dockerOn(server("edge-7", { services: [SSH] }))).toBe("missing");
    expect(dockerOn(server("edge-7", { services: [] }))).toBe("unknown");
    expect(dockerOn(machine("edge-7"))).toBe("unknown");
    expect(
      dockerOn(
        server("edge-7", {
          services: Array.from({ length: 200 }, (_, n) =>
            service(`made-up-${n}.service`)
          ),
        })
      )
    ).toBe("unknown");
    expect(dockerOn(server("edge-7", { services: [stopped] }))).not.toBe(
      "there"
    );
  });

  test("gives an apt command for Ubuntu and Debian alone", () => {
    expect(dockerCommand(server("edge-7", { osId: "arch" }))).toBeNull();
    expect(dockerCommand(machine("edge-7"))).toBeNull();
  });
});

describe("what a hub may do on a server", () => {
  test("starts with all but a reboot, and with nothing at a provider", () => {
    expect(SERVER_START.draft.ops).toEqual(OPS_BUT_REBOOT);
    expect(START.draft.ops).toEqual([]);
  });

  test("is said for what is ticked, and warns of code only where it runs some", () => {
    expect(opsSaid([])).toBe(
      "The hub reads this server, and changes nothing on it."
    );
    expect(opsSaid(["journal"])).not.toContain("Docker");
    expect(opsSaid(["project"])).toContain("Docker");
  });
});

describe("a name another machine holds", () => {
  const minted = { code: CODE, expiresAt: "2026-12-02T10:10:00Z", name: "e" };

  const watching = provisionReducer(
    provisionReducer(START, { ask: 1, type: "minting" }),
    { ask: 1, minted: { ...minted, held: "spoke" }, type: "minted" }
  );

  test("arrives when devboxd reports in place of its spoke, and not before", () => {
    const still = provisionReducer(watching, {
      machines: [machine("e")],
      type: "listed",
    });

    expect(still.phase.kind).toBe("minted");
    expect(
      provisionReducer(still, { machines: [server("e")], type: "listed" }).phase
    ).toEqual({ kind: "arrived", name: "e" });
  });
});

test("none of it asks for a password", () => {
  for (const way of ["server", "provider"] as const) {
    expect(
      renderToStaticMarkup(
        <NewMachine enroll hubKey={KEY} machines={[]} way={way} />
      )
    ).not.toContain('type="password"');
  }
});
