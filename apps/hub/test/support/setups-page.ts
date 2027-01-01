import { afterEach } from "bun:test";

import { z } from "zod";

import { setupAddPart } from "@/components/setup-add-part";
import { setupsPart } from "@/components/setups-part";
import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";
import { requestSetups } from "@/lib/setups";
import { requestLists, withFolders } from "@/lib/setups-lists";
import { setupsStore } from "@/lib/setups-store";
import { signingInStore } from "@/lib/signing-in";
import { refreshAfterChange } from "@/lib/store";

import type {
  SetupAsked,
  SetupEdit,
  SetupWait,
} from "../../../../packages/machine/src/setup";
import type { CopyLists } from "../../dev/setup-waits";
import { setupsRoute } from "../../dev/setups";
import { putShelf, rowsOf, shelfIn } from "../../dev/shelves";
import { button } from "./buttons";
import type { Asked } from "./live-page";
import { livePage, snapshotOf } from "./live-page";
import { reporting, skillsSent } from "./skills-sent";
import { settle, step } from "./step";
import { typeIn } from "./type-in";

const SETUPS = "/api/setups";
const COOKIE = { cookie: "devbox-data=empty" };
const RUN = "20261202-101500-0a1b";

const NativeRequest = Request;

await setupsPart.ask();

await setupAddPart.ask();

export interface Reply {
  readonly body: string;
  readonly status: number;
}

type Said = Readonly<
  Record<string, boolean | number | string | readonly string[] | null>
>;

const reply = (status: number, body: Said) =>
  ({ body: JSON.stringify(body), status }) satisfies Reply;

/** Says `error` with `status`, as the hub does. */
export const refused = (status: number, error: string) =>
  reply(status, { error });

const copySchema = z.object({
  accounts: z.array(
    z.object({ driver: z.string(), id: z.string(), name: z.string() })
  ),
  agents: z.array(z.string()),
  apps: z.array(z.string()),
  restart: z.boolean(),
  skills: z.array(z.string()),
  tools: z.array(z.string()),
});

const signInSchema = z.object({
  account: z.string(),
  act: z.string(),
  code: z.string().optional(),
});

const giveSchema = z.object({
  machines: z.array(z.string()),
  restart: z.boolean(),
  things: z.array(z.object({ id: z.string(), kind: z.string() })),
});

const madeSchema = z.object({ id: z.string() });

const sentIn = (body: string) =>
  body === "" ? null : z.unknown().parse(JSON.parse(body));

/** How a copy to a machine stands: it ended well, it goes on, or it did not end well with these lines. */
export type CopyEnd = "done" | "going" | readonly string[];

const logOf = (end: CopyEnd) => {
  const isGoing = end === "going";
  const isDone = end === "done";
  const ended = isDone ? "ok" : "failed";

  return {
    code: isGoing ? null : Number(!isDone),
    endedAt: isGoing ? null : "2026-12-02T10:16:00Z",
    from: 0,
    lines: isGoing || isDone ? ["Installing Go"] : end,
    live: null,
    more: false,
    next: 100,
    status: isGoing ? "running" : ended,
  };
};

const LINK = "https://claude.ai/oauth/authorize?code=true&state=made-up";

const signInAnswer = (act: string) => {
  if (act === "code") {
    return reply(200, { at: "signed-in" });
  }

  return act === "stop"
    ? reply(409, { error: "Nobody was signed in there.", why: "stopped" })
    : reply(202, {
        at: "waiting",
        driver: "claudeAgent",
        link: LINK,
        secondsLeft: 900,
      });
};

type AskedAt = Asked & { readonly path: string };

type Instead = (asked: AskedAt) => Promise<Reply | null> | Reply | null;

const answersNone: Instead = () => null;

const nobody = async () => {
  await Promise.resolve();
};

const named = (name: string) =>
  [
    ...document.querySelectorAll<HTMLElement>("a, button, [role^=menuitem]"),
  ].find(
    (each) =>
      (each.getAttribute("aria-label") ?? each.textContent).trim() === name
  );

const press = async (name: string) => {
  const target = named(name);

  if (target === undefined) {
    throw new Error(`nothing to press says ${name}`);
  }

  await step(() => {
    target.focus();
    target.click();
  });
  await settle();
};

const asSent = ({ chosen, ...machine }: Machine) => ({
  ...machine,
  chosen:
    chosen === null
      ? null
      : { ...chosen, skillRefs: chosen.skills, skills: null },
});

/**
 * The page of setups in a window, before the fake hub's own keeping of them, with machines that take
 * copies and sign-ins. `instead` answers in the place of all of these, `make` keeps a setup before
 * the page opens, and `saves` is what the page asked the hub to keep, in order. `gives` is what it asked
 * the hub to give, and `copies` is what the hub sent to a machine by that. `elsewhere` is a
 * change of another owner, which the page hears of with `hears`. `meanwhile` runs once, before the
 * hub answers what the page asks it to keep next or anything it asks along with that, `justAfter` once the hub kept that and before the
 * page hears of it, and `hasNow` is what the machines report by then. `waits` puts what the hub keeps
 * for the machines of a setup.
 */
export const setupsPage = (width = 1440, height = 900) => {
  let at = "";
  let machines: readonly Machine[] = [];
  let role: Role = "owner";
  let instead = answersNone;
  let meanwhile = nobody;
  let justAfter = nobody;
  let changed: Promise<unknown> = Promise.resolve();
  let asked: AskedAt[] = [];
  let copied: (CopyLists & { readonly to: string })[] = [];
  const ends = new Map<string, CopyEnd>();

  const listed = async () => {
    const shown = machines.map(reporting);

    const lists = await requestLists(shown, async (path) => {
      await Promise.resolve();

      return Response.json(
        skillsSent(machines, decodeURIComponent(path.split("/").at(-2) ?? ""))
      );
    });

    return withFolders(shown, lists.ok ? lists.value : null);
  };

  const askSetups = async (method: string, path: string, body = "") => {
    const has = await listed();

    const response = await setupsRoute(
      new NativeRequest(`https://hub.example.com${path}`, {
        body: body === "" ? undefined : body,
        headers: COOKIE,
        method,
      }),
      path
        .slice(SETUPS.length)
        .split("/")
        .filter((part) => part !== ""),
      has.map(({ name }) => name),
      {
        copy: async (to, lists) => {
          await Promise.resolve();
          copied.push({ ...lists, to });

          return { run: RUN };
        },
        machines: () => has,
      }
    );

    return { body: await response.text(), status: response.status };
  };

  const answered = async (path: string, { body, method }: Asked) => {
    if (path.startsWith(SETUPS)) {
      if (method === "GET") {
        return await askSetups(method, path, body);
      }

      const [before, after] = [meanwhile, justAfter];

      meanwhile = nobody;
      justAfter = nobody;
      changed = Promise.all([changed, before()]);
      await changed;

      const answer = await askSetups(method, path, body);

      await after();

      return answer;
    }

    if (path === "/api/machines") {
      const snapshot = snapshotOf(machines.map(reporting), [], role);

      return {
        body: JSON.stringify({
          ...snapshot,
          machines: snapshot.machines.map(asSent),
        }),
        status: 200,
      } satisfies Reply;
    }

    if (path === "/api/dotfiles") {
      return reply(200, { devbox: null, sets: [] });
    }

    const { act, name } =
      /^\/api\/machines\/(?<name>[^/]+)\/(?<act>[^/]+)$/u.exec(path)?.groups ??
      {};

    if (act === "skills") {
      const sent = skillsSent(machines, decodeURIComponent(name ?? ""));

      return sent === null
        ? refused(404, "No machine has that name.")
        : { body: JSON.stringify(sent), status: 200 };
    }

    if (act === "log") {
      return reply(200, logOf(ends.get(name ?? "") ?? "done"));
    }

    return act === "sign-in"
      ? signInAnswer(signInSchema.parse(JSON.parse(body)).act)
      : null;
  };

  const { leave, show } = livePage(width, height, async (path, ask) => {
    asked.push({ ...ask, path });

    return (await instead({ ...ask, path })) ?? (await answered(path, ask));
  });

  const open = async (
    address: string,
    { as = role, has = machines }: { as?: Role; has?: readonly Machine[] } = {}
  ) => {
    at = address;
    machines = has;
    role = as;
    await step(() => {
      void refreshAfterChange();
    });
    await settle();
    await show(address, has.map(reporting), [], "signed-in", as);
    await settle();
  };

  const follow = async () => {
    await open(location.hash);
  };

  const hears = async () => {
    await step(() => {
      void setupsStore.refresh();
    });
    await open(at);
  };

  afterEach(async () => {
    await step(() => {
      signingInStore.takeBack();
    });
    await settle();
    await leave();
    putShelf("empty", { machines: new Map(), sets: [] });
    asked = [];
    copied = [];
    ends.clear();
    instead = answersNone;
    meanwhile = nobody;
    justAfter = nobody;
    machines = [];
    role = "owner";
  });

  return {
    ends,
    follow,
    hears,
    open,
    press,
    copies: () =>
      copied.map(({ to, ...lists }) => ({ ...copySchema.parse(lists), to })),
    elsewhere: async (id: string, edit: SetupEdit) => {
      const { status } = await askSetups(
        "PUT",
        `${SETUPS}/${id}`,
        JSON.stringify(edit)
      );

      return status === 200;
    },
    find: named,
    gives: () =>
      asked.flatMap(({ body, path }) =>
        path.startsWith(SETUPS) && path.endsWith("/give")
          ? [giveSchema.parse(JSON.parse(body))]
          : []
      ),
    has: (next: readonly Machine[]) => {
      machines = next;
    },
    hasNow: async (next: readonly Machine[]) => {
      machines = next;
      await refreshAfterChange();
    },
    instead: (answers: Instead) => {
      instead = answers;
    },
    justAfter: (run: () => Promise<void>) => {
      justAfter = run;
    },
    kept: async () => {
      const answer = await requestSetups(async () => {
        const { body, status } = await askSetups("GET", SETUPS);

        return new Response(body, { status });
      });

      return answer.ok ? answer.value.setups : [];
    },
    meanwhile: (run: () => Promise<void>) => {
      meanwhile = run;
    },
    listsAsked: () =>
      asked.filter(({ path }) => path.endsWith("/skills")).length,
    make: async (setup: SetupAsked) => {
      const { body, status } = await askSetups(
        "POST",
        SETUPS,
        JSON.stringify(setup)
      );

      if (status !== 201) {
        throw new Error(`${status}: ${body}`);
      }

      return madeSchema.parse(JSON.parse(body)).id;
    },
    said: () => document.querySelector("main")?.textContent ?? "",
    saves: () =>
      asked.flatMap(({ body, method, path }) =>
        path.startsWith(SETUPS) && method !== "GET" && !path.endsWith("/give")
          ? [{ method, path, sent: sentIn(body) }]
          : []
      ),
    waits: (id: string, ...waits: readonly SetupWait[]) => {
      const shelf = shelfIn("empty");

      putShelf("empty", {
        ...shelf,
        sets: shelf.sets.map((each) =>
          each.id === id
            ? {
                ...each,
                setup: {
                  ...rowsOf(each),
                  waits: waits.map((wait) => ({ ...wait, run: null })),
                },
              }
            : each
        ),
      });
    },
    signIns: () =>
      asked.flatMap(({ body, path }) =>
        path.endsWith("/sign-in")
          ? [
              {
                ...signInSchema.parse(JSON.parse(body)),
                on: path.split("/").at(-2),
              },
            ]
          : []
      ),
    title: () =>
      [...document.querySelectorAll("main h1")].at(-1)?.textContent ?? null,
    tick: async (name: string) => {
      const box = [...document.querySelectorAll("label")]
        .find(
          (label) =>
            label.querySelector("[type=checkbox]") !== null &&
            label.textContent.startsWith(name)
        )
        ?.querySelector("input");

      if (box === null || box === undefined) {
        throw new Error(`nothing to tick says ${name}`);
      }

      await step(() => {
        box.click();
      });
      await settle();
    },
    submit: async (name: string) => {
      await step(() => {
        button(name)?.form?.requestSubmit();
      });
      await settle();
    },
    type: async (label: string, text: string) => {
      const field = [...document.querySelectorAll("input")].find(
        (each) =>
          each.getAttribute("aria-label") === label ||
          [...(each.labels ?? [])].some(
            ({ textContent }) => textContent === label
          )
      );

      if (field === undefined) {
        throw new Error(`no field called ${label}`);
      }

      await step(() => {
        typeIn(field, text);
      });
      await settle();
    },
  };
};
