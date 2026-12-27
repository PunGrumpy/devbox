import { z } from "zod";

import { ServerWay } from "@/components/server-way";
import { daemonHubOf } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { holderOf } from "@/lib/provision";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { machine } from "../support/live-page";
import { alone, inWindow, openWindow } from "./browser";
import type { Requested } from "./browser";
import { buttons, nameOf, pressable, writable, write } from "./reach";

const SECOND = 1000;
const CODE_MS = 600 * SECOND;
const NAMES = ["edge-7", "edge-8"] as const;
const REFUSAL = "The hub could not make a code.";

const BUTTONS = {
  again: "Add another",
  change: "Change the name",
  make: "Make the command",
  remake: "Make a new command",
} as const;

type Now = "daemon" | "gone" | "offline" | "spoke";

type ServerStep =
  | { readonly do: "answer"; readonly at: number; readonly works: boolean }
  | { readonly do: "joins"; readonly at: number }
  | { readonly do: "list" }
  | {
      readonly do: "machine";
      readonly name: string;
      readonly now: Now;
    }
  | { readonly do: "press"; readonly on: keyof typeof BUTTONS }
  | { readonly do: "type"; readonly name: string }
  | { readonly do: "wait"; readonly ms: number };

const step = (random: Random) =>
  random.pick<() => ServerStep>([
    () => ({ at: random.int(2), do: "answer", works: random.chance(0.8) }),
    () => ({ at: random.int(2), do: "joins" }),
    () => ({ do: "list" }),
    () => ({ do: "list" }),
    () => ({
      do: "machine",
      name: random.pick(NAMES),
      now: random.pick(["daemon", "gone", "offline", "spoke"]),
    }),
    () => ({
      do: "press",
      on: random.pick(["again", "change", "make", "remake"]),
    }),
    () => ({
      do: "type",
      name: random.pick([...NAMES, "", " edge-7 ", "a b"]),
    }),
    () => ({ do: "wait", ms: random.pick([SECOND, CODE_MS]) }),
  ])();

const plan = (random: Random) =>
  [
    { do: "type", name: random.pick(NAMES) },
    { do: "press", on: "make" },
    { at: 0, do: "answer", works: random.chance(0.8) },
    { at: 0, do: "joins" },
    { do: "list" },
    { do: "press", on: "again" },
  ] satisfies readonly ServerStep[];

const steps = (random: Random) =>
  Array.from({ length: 1 + random.int(3) }, () =>
    plan(random).flatMap((each) =>
      random.chance(0.4) ? [step(random), each] : [each]
    )
  ).flat();

interface Ask {
  readonly answer: (works: boolean) => string | null;
  readonly name: string;
}

interface Code {
  readonly code: string;
  readonly expiresAt: number;
  readonly held: ReturnType<typeof holderOf>;
  readonly name: string;
}

const HOSTED = {
  disks: [],
  os: { id: "ubuntu", name: "Made Up Linux", version: "24.04" },
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T10:00:00Z",
  root: true,
  services: [],
  swap: { total: 0, used: 0 },
  updates: null,
} satisfies Machine["host"];

const reporting = (name: string, now: Exclude<Now, "gone">) => {
  if (now === "spoke") {
    return machine(name);
  }

  return machine(name, {
    host: HOSTED,
    state: now === "offline" ? "offline" : "online",
  });
};

const askSchema = z.object({ name: z.string() });

const createPage = async () => {
  let fleet: readonly Machine[] = [machine("edge-1")];
  let listed = fleet;
  let asks: readonly Ask[] = [];
  let codes: readonly { code: string; name: string }[] = [];
  let made = 0;

  const page = await openWindow(async ({ body }: Requested) => {
    const { name } = askSchema.parse(JSON.parse(body));

    const { promise, resolve } = Promise.withResolvers<{
      body: string;
      status: number;
    }>();

    asks = [
      ...asks,
      {
        answer: (works) => {
          if (!works) {
            resolve({ body: JSON.stringify({ error: REFUSAL }), status: 503 });

            return null;
          }

          made += 1;
          const code = `made-up-code-${made}`;
          const expiresAt = new Date(Date.now() + CODE_MS).toISOString();

          codes = [...codes, { code, name }];
          resolve({
            body: JSON.stringify({ code, expiresAt, name }),
            status: 201,
          });

          return code;
        },
        name,
      },
    ];

    return await promise;
  });

  const hub = daemonHubOf(true, "k".repeat(43));

  const draw = async () => {
    if (hub !== null) {
      await page.show(<ServerWay hub={hub} machines={listed} />);
    }
  };

  const put = (name: string, now: Now) => {
    const others = fleet.filter((each) => each.name !== name);

    fleet = now === "gone" ? others : [...others, reporting(name, now)];
  };

  await draw();

  return {
    page,
    put,
    asks: () => asks,
    holder: (name: string) => holderOf(listed, name),
    joins: (at: number) => {
      const used = codes[at];

      if (used !== undefined) {
        codes = codes.toSpliced(at, 1);
        put(used.name, "daemon");
      }
    },
    list: async () => {
      listed = fleet;
      await draw();
    },
    take: (at: number) => {
      const ask = asks[at];

      asks = asks.toSpliced(at, 1);

      return ask;
    },
  };
};

type Page = Awaited<ReturnType<typeof createPage>>;

interface Told {
  readonly awaited: Code | null;
  readonly here: string | null;
  readonly typed: string;
  readonly wanted: Ask | null;
}

const NOTHING: Told = { awaited: null, here: null, typed: "", wanted: null };

const heard = (told: Told, holder: Page["holder"]) => {
  const { awaited } = told;

  if (awaited === null) {
    return told;
  }

  const now = holder(awaited.name);

  if (now === null) {
    return { ...told, awaited: { ...awaited, held: null } };
  }

  return awaited.held === null || (awaited.held === "spoke" && now === "daemon")
    ? { ...told, awaited: null, here: awaited.name }
    : told;
};

const pressed = async (told: Told, page: Page, on: keyof typeof BUTTONS) => {
  const found = pressable(BUTTONS[on]);

  if (found === null) {
    return told;
  }

  const before = page.asks().length;

  await page.page.settle(() => {
    found.click();
  });

  if (on === "again") {
    return NOTHING;
  }

  if (on === "change") {
    return { ...told, awaited: null, wanted: null };
  }

  const asks = page.asks();

  return asks.length === before
    ? told
    : { ...told, awaited: null, wanted: asks.at(-1) ?? null };
};

const answered = async (told: Told, page: Page, at: number, works: boolean) => {
  const ask = page.take(at);
  const code = ask?.answer(works) ?? null;

  await page.page.settle();

  if (ask === undefined || ask !== told.wanted) {
    return told;
  }

  const awaited: Code | null =
    code === null
      ? null
      : {
          code,
          expiresAt: Date.now() + CODE_MS,
          held: page.holder(ask.name),
          name: ask.name,
        };

  return { ...told, awaited, wanted: null };
};

const typedIn = async (told: Told, page: Page, name: string) => {
  const field = writable("Name");

  if (field === null) {
    return told;
  }

  await page.page.settle(() => {
    write(field, name);
  });

  return { ...told, typed: name };
};

const play = async (told: Told, page: Page, each: ServerStep) => {
  switch (each.do) {
    case "answer": {
      return await answered(told, page, each.at, each.works);
    }

    case "joins": {
      page.joins(each.at);

      return told;
    }

    case "list": {
      await page.list();

      return heard(told, page.holder);
    }

    case "machine": {
      page.put(each.name, each.now);

      return told;
    }

    case "press": {
      return await pressed(told, page, each.on);
    }

    case "type": {
      return await typedIn(told, page, each.name);
    }

    case "wait": {
      await page.page.advance(each.ms);

      return told;
    }

    default: {
      return each satisfies never;
    }
  }
};

const commandOf = () => document.querySelector("pre")?.textContent ?? "";

const wrongCommand = ({ awaited }: Told) => {
  const command = commandOf();

  if (awaited === null || awaited.expiresAt <= Date.now()) {
    return command === "" ? null : "a command shows whose code no longer works";
  }

  return command.includes(`DEVBOX_JOIN=${awaited.code} `) &&
    command.includes(`--name ${awaited.name} `)
    ? null
    : "the command of the code the hub just made does not show";
};

const wrongName = ({ here, typed }: Told) => {
  const field = writable("Name");
  const text = document.body.textContent;

  const isKept =
    field === null ? text.includes(typed.trim()) : field.value === typed;

  return here !== null || isKept ? null : "the name somebody typed is gone";
};

const wrongPage = (told: Told) => {
  const { awaited, here, wanted } = told;
  const text = document.body.textContent;
  const names = buttons().map(nameOf);

  if (names.includes(BUTTONS.again) !== (here !== null)) {
    return here === null
      ? "the page says a server connected, and none did since the code was made"
      : "a server connected, and the page still waits for it";
  }

  if (here !== null) {
    return text.includes(`${here} is connected`)
      ? null
      : "the page names another server than the one that connected";
  }

  const isBusy = document.querySelector("[aria-busy=true]") !== null;

  if (isBusy !== (wanted !== null)) {
    return "the page says it makes a command, and it does not, or the other way round";
  }

  const isWaiting = text.includes(`Waiting for ${awaited?.name} to connect`);

  return (awaited?.held === null) === isWaiting
    ? null
    : "the page waits for a server when there is none to wait for, or does not say it waits";
};

/**
 * Adding a server someone has, on the page's own form, while names change, codes come late, fail or
 * run out, and machines join, stop and come back under the same names between two readings.
 */
export const server = {
  broken: async (played) =>
    await alone(async () => {
      await inWindow();

      const page = await createPage();
      let told = NOTHING;

      try {
        return await firstBroken(played, async (each) => {
          told = await play(told, page, each);

          return wrongPage(told) ?? wrongCommand(told) ?? wrongName(told);
        });
      } finally {
        await page.page.close();
        page.page.leave();
      }
    }),
  steps,
} satisfies Search<ServerStep>;
