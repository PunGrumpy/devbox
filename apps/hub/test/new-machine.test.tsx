import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  setSystemTime,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { renderToStaticMarkup } from "react-dom/server";

import { helpPart } from "@/components/help-part";
import type { NewMachineProps } from "@/components/new-machine";
import { dockerInstall, dockerOn } from "@/lib/docker";
import type { Machine } from "@/lib/machines";
import {
  OPS,
  opsSaid,
  provisionReducer,
  SERVER_START,
  START,
} from "@/lib/provision";
import { hrefOf, parseRoute } from "@/lib/route";
import { getHubState } from "@/lib/store";
import { HUB_KEY_COMMAND } from "@/lib/worker-secrets";

import { createDrawing } from "./support/drawing";
import { machine } from "./support/machine";
import { settle, settledStep } from "./support/step";
import { typeIn } from "./support/type-in";

const KEY = "k".repeat(43);
const CODE = "made-up-code";

const APT =
  "sudo apt-get update && sudo apt-get install -y docker.io docker-buildx git";

const DOCKER_PAGES = "https://docs.docker.com/engine/install/";

let answer = { body: "{}", status: 503 };
let asked: string[] = [];
let ready: Promise<unknown> = Promise.resolve();

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          asked.push(
            `${new URL(request.url).pathname} ${await request.text()}`.trim()
          );
          await ready;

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

const { NewMachine } = await import("@/components/new-machine");

// WARNING: a busy machine reads a late file slower than a test waits.
await helpPart.ask();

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
    osVersion = "24.04",
    ops = OPS.map(({ op }) => op),
    services = [SSH, DOCKER],
  }: {
    osId?: string;
    osVersion?: string | null;
    ops?: NonNullable<Machine["host"]>["ops"];
    services?: NonNullable<Machine["host"]>["services"];
  } = {}
) =>
  machine(name, {
    host: {
      disks: [],
      os: { id: osId, name: "Made Up Linux", version: osVersion },
      ports: [],
      root: true,
      processes: [],
      receivedAt: "2026-12-02T10:00:00Z",
      swap: { total: 0, used: 0 },
      updates: null,
      ops,
      services,
    },
  });

const { draw, leave } = createDrawing();

const show = async (
  machines: readonly Machine[] = [],
  { box, enroll = true, hubKey = KEY, way }: Partial<NewMachineProps> = {}
) => {
  await draw(
    <NewMachine
      enroll={enroll}
      hubKey={hubKey}
      machines={machines}
      {...(box === undefined ? {} : { box })}
      {...(way === undefined ? {} : { way })}
    />
  );
};

beforeEach(() => {
  answer = { body: "{}", status: 503 };
  asked = [];
  ready = Promise.resolve();
});

afterEach(async () => {
  await leave();
  jest.useRealTimers();
  setSystemTime();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const text = () => document.body.textContent ?? "";

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

const main = () =>
  [...document.querySelectorAll<HTMLElement>("button, a")].flatMap(
    ({ className, textContent }) =>
      className.split(" ").includes("bg-fg") ? [textContent] : []
  );

const links = (href: string) =>
  [...document.querySelectorAll(`a[href="${href}"]`)].map(
    ({ textContent }) => textContent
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
    typeIn(nameField(), typed);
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
      "It needs Linux with systemd, sudo, curl, git and Docker."
    );
    expect(text()).toContain(
      "That includes running code it chooses, in Docker."
    );
  });

  test("gets the whole daemon.sh command, with the code in the environment alone", async () => {
    setSystemTime(new Date("2026-12-02T10:00:00Z"));
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();

    expect(asked).toEqual(['/api/enroll {"name":"edge-7"}']);
    expect(command()).toBe(JOIN);
    expect(text()).toContain("Waiting for edge-7 to connect. Keep this open.");
    expect(text()).toContain("works for 10:00 more");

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
    expect(text()).toContain("install security updates and reboot.");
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

  test("once it connects, leads to a project on it, and takes the code away", async () => {
    answer = codeFor("edge-7");
    await show([machine("core-4")]);
    await type("edge-7");
    await submit();
    await show([machine("core-4"), server("edge-7")]);

    expect(text()).toContain("edge-7 is connected");
    expect(text()).not.toContain(CODE);
    expect(text()).not.toContain("no Docker");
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

  test("the made name is plain text, with focus on the copy button, until Change asks for another", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await settledStep(() => {
      nameField().focus();
    });
    await submit();

    expect(document.querySelector("form input")).toBeNull();
    expect(document.activeElement).toBe(
      document.querySelector("form button[type=submit]")
    );
    expect(document.activeElement?.textContent).toStartWith("Copy command");

    await settledStep(() => {
      document
        .querySelector<HTMLElement>('[aria-label="Change the name"]')
        ?.click();
    });

    expect(command()).toBe("");
    expect(document.activeElement).toBe(nameField());
    expect(nameField().value).toBe("edge-7");
  });

  test("without Docker has its command as the main action, and a project once Docker runs", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();
    await show([server("edge-7", { services: [SSH] })]);

    expect(text()).toContain("edge-7 runs no Docker service");
    expect(text()).toContain("This page notices when Docker runs");
    expect(main()).toEqual(["Copy command"]);

    await settledStep(() => {
      button("Copy command")?.focus();
      button("Copy command")?.click();
    });

    expect(await navigator.clipboard.readText()).toBe(APT);

    await show([server("edge-7")]);

    expect(text()).not.toContain("no Docker");
    expect(text()).not.toContain("This page notices");
    expect(main()).toEqual(["New project"]);
    expect(document.activeElement?.textContent).toBe("New project");
  });

  test("without Docker on a system with no command for it leads to Docker's own page", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();
    await show([
      server("edge-7", { osId: "debian", osVersion: "12", services: [SSH] }),
    ]);

    expect(command()).toBe("");
    expect(main()).toEqual(["Install Docker"]);
    expect(
      document.querySelector(
        'a[href="https://docs.docker.com/engine/install/debian/"]'
      )
    ).not.toBeNull();
  });

  test("says what a new code does to a name the hub has, once the machine that holds it is off", async () => {
    await show([machine("edge-7", { state: "offline" })]);
    await type("Edge-7");

    expect(text()).toContain(
      "edge-7 is on this hub already. Once the command runs, what holds that name now is disconnected."
    );
  });

  test("says where to look when the server has not come after three minutes, and not before", async () => {
    jest.useFakeTimers();
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();

    expect(text()).toContain("Waiting for edge-7 to connect.");

    await settledStep(() => {
      jest.advanceTimersByTime(179_000);
    });
    expect(text()).not.toContain("journalctl");

    await settledStep(() => {
      jest.advanceTimersByTime(2000);
    });
    jest.useRealTimers();
    await settle();

    expect(text()).toContain("sudo journalctl -u devboxd");
  });

  test("a name that is connected says so, and leads to a project there", async () => {
    await show([server("edge-7")]);
    await type("Edge-7");

    expect(text()).toContain("edge-7 is connected to this hub. New project.");
    expect(text()).toContain("a new command for edge-7 disconnects it");
    expect(links("#/projects/new?machine=edge-7")).toEqual(["New project"]);
  });

  test("a server that came while its name was being changed is found all the same", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();
    await settledStep(() => {
      document
        .querySelector<HTMLElement>('[aria-label="Change the name"]')
        ?.click();
    });
    await show([server("edge-7")]);

    expect(text()).toContain("edge-7 is connected to this hub.");
    expect(links("#/projects/new?machine=edge-7")).toEqual(["New project"]);
  });

  test("does not take what holds the name now for the new server", async () => {
    const old = machine("edge-7");

    answer = codeFor("Edge-7");
    await show([old]);
    await type("Edge-7");
    await submit();
    await show([{ ...old }]);

    expect(text()).toContain(
      "Edge-7 is connected already, so this page cannot tell the new server from it until the old one stops."
    );
    expect(command()).toContain(" --name Edge-7 ");
  });

  test("does not take what came back under the name while the code was made for the new server", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const old = server("edge-7");

    answer = codeFor("edge-7");
    ready = promise;
    await show();
    await type("edge-7");
    await submit();
    await show([old]);
    await settledStep(() => {
      resolve(undefined);
    });
    await show([{ ...old }]);

    expect(text()).toContain("edge-7 is connected already");
    expect(command()).toBe(JOIN);
  });

  test("finds the new server when what held the name stopped while the code was made", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();

    answer = codeFor("edge-7");
    ready = promise;
    await show([server("edge-7")]);
    await type("edge-7");
    await submit();
    await show();
    await settledStep(() => {
      resolve(undefined);
    });
    await show([server("edge-7")]);

    expect(links("#/projects/new?machine=edge-7")).toEqual(["New project"]);
    expect(command()).toBe("");
  });

  test("a server that takes no projects leads to its own page, and says nothing of Docker", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();
    await show([server("edge-7", { ops: ["journal"], services: [SSH] })]);

    expect(main()).toEqual(["Open the machine"]);
    expect(links("#/machines/edge-7")).toEqual(["Open the machine"]);
    expect(text()).not.toContain("Docker");
  });

  test("says so when it cannot tell whether Docker runs", async () => {
    answer = codeFor("edge-7");
    await show();
    await type("edge-7");
    await submit();
    await show([server("edge-7", { services: [] })]);

    expect(text()).toContain(
      "A project needs git and Docker there. This page cannot tell whether Docker runs."
    );
    expect(main()).toEqual(["New project"]);
  });

  test("a session that ended signs the page out", async () => {
    answer = { body: "{}", status: 401 };
    await show();
    await type("edge-7");
    await submit();

    expect(getHubState().status).toBe("signed-out");
  });

  test("says why when the hub makes no code", async () => {
    await show();
    await type("edge-7");
    await submit();

    expect(document.querySelector("form [role=alert]")?.textContent).toBe(
      "The hub did not give an answer this page can read. Try again."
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

  test.each(["server", "code", "provider"] as const)(
    "without a key says which command makes one, in the way called %s",
    async (way) => {
      await show([], { hubKey: null, way });

      expect(command()).toBe(HUB_KEY_COMMAND);
      expect(text()).toContain("npx wrangler login");
    }
  );

  test("on a hub too old to say its key asks for a newer devbox there", async () => {
    await show([], { enroll: false, hubKey: null, way: "code" });

    expect(text()).toContain("Update devbox on the hub machine");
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
    expect(parseRoute("#/new/server/instabox")).toEqual({
      kind: "provision",
      way: "server",
    });

    for (const box of ["upstash", "instabox"] as const) {
      const route = { box, kind: "provision", way: "provider" } as const;

      expect(parseRoute(`#/integrations/${box}`)).toEqual(route);
      expect(parseRoute(hrefOf(route))).toEqual(route);
    }
  });

  test("a provider's has the hosted boxes beside the blueprint", async () => {
    await show([], { way: "provider" });

    expect(text()).toContain("Upstash Box");
    await settledStep(() => {
      [...document.querySelectorAll<HTMLElement>('[role="radio"]')]
        .find(({ textContent }) => textContent === "instabox")
        ?.click();
    });

    expect(location.hash).toBe("#/new/provider/instabox");
    location.hash = "#/new";

    await show([], { box: "instabox", way: "provider" });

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

  test.each([
    ["ubuntu", "24.04", { command: APT }],
    ["debian", "13", { command: APT }],
    ["debian", "12", { page: `${DOCKER_PAGES}debian/` }],
    ["debian", null, { page: `${DOCKER_PAGES}debian/` }],
    ["fedora", "42", { page: DOCKER_PAGES }],
  ])(
    "is put right on %s %s by what its own packages have",
    (osId, osVersion, install) => {
      expect(dockerInstall(server("edge-7", { osId, osVersion }))).toEqual(
        install
      );
    }
  );

  test("is put right by Docker's page where the system is not known", () => {
    expect(dockerInstall(machine("edge-7"))).toEqual({ page: DOCKER_PAGES });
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

  test("names what it may remove and write, for what is ticked alone", () => {
    expect(opsSaid(OPS_BUT_REBOOT)).toBe(
      "On this server the hub may run projects and databases, restart a service, read the journal and install security updates. That includes running code it chooses, in Docker. It may also remove projects and databases and set a project's secrets."
    );
    expect(opsSaid(["project", "remove-project"])).toEndWith(
      "It may also remove projects."
    );
    expect(opsSaid(["project", "project-secret"])).toEndWith(
      "It may also set a project's secrets."
    );
    expect(opsSaid(["project"])).not.toContain("also");
    expect(opsSaid(["remove-database"])).toBe(
      "On this server the hub may remove databases."
    );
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

  test("never arrives while the devboxd that held it goes on, and does once that has stopped", () => {
    const own = provisionReducer(
      provisionReducer(START, { ask: 1, type: "minting" }),
      { ask: 1, minted: { ...minted, held: "daemon" }, type: "minted" }
    );

    const list = (state: typeof own, machines: readonly Machine[]) =>
      provisionReducer(state, { machines, type: "listed" });

    const still = list(own, [server("e")]);

    expect(still.phase.kind).toBe("minted");
    expect(list(list(still, []), [server("e")]).phase.kind).toBe("arrived");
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
